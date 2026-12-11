import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pendingGroups, projectBids} from "../site/v2/lib/bids.js";
import {playersFromExport} from "../site/v2/lib/league.js";
import {
    calendarDates,
    comingUp,
    contractTopic,
    pageContractTopic,
    homePhase,
    leagueAlerts,
    lineupProblems,
    myAlerts,
    recentMoves
} from "../site/v2/ui/home-model.js";
import {freeAgencyEnd, nextBidRun} from "../site/v2/ui/calendar.js";
import {pageTopics, readChat, tradeOffers} from "../site/v2/ui/home-feeds.js";
import {cutDownAt} from "../site/v2/lib/violations.js";


const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const at = (text) => new Date(text).getTime() / 1000;

const links = {lineup: "L", add: "A", drop: "D", ir: "I", trades: "T", contracts: "C"};
const player = (playerId, fullName, extra = {}) => ({playerId, fullName, salary: 0, capPenalty: 0, years: 0, status: "ROSTER", team: "KC", ...extra});
const team = (franchiseId, teamName, extra = {}) => ({franchiseId, teamName, capTotal: 250, numPlayers: 26, unchargedPenalty: 0, lineup: [], irPlayers: [], signedPlayers: [], ...extra});
const leagueOf = (franchises, players = [], extra = {}) => ({
    week: "6", weeks: WEEKS, started: true, seasonOver: false, tankingOver: false, injuryReportKnown: true, pendingAdds: [],
    franchises: new Map(franchises.map((f) => [f.franchiseId, f])),
    players: new Map(players.map((p) => [p.playerId, p])),
    ...extra
});
// this league's season (MFL's `league` export): playoffs from week 15, the championship in week 17
const WEEKS = {playoffsStart: 15, championship: 17};
const now = at("2026-10-17T12:00:00-05:00");
const titles = (alerts) => alerts.map((alert) => alert.title);

test("pending bids: each group's costliest claim, and an active player if any claim has no drop", () => {
    const groups = pendingGroups({blindBidWaiverRequest: [
        {round: "1", addsDrops: "13753_5_16619,13308_1_16152", comments: "x"},
        {round: "2", addsDrops: "14000_3_"}
    ]});
    assert.deepEqual(groups[0].claims[0], {add: "13753", bid: 5, drop: "16619"});
    assert.equal(groups[1].claims[0].drop, null);
    const players = new Map([
        ["16619", player("16619", "A B", {salary: 4, years: 2, capPenalty: 4})],
        ["16152", player("16152", "C D", {salary: 10, years: 1, capPenalty: 4})]
    ]);
    // group 1: +5 − (4 − 4) = +5 beats +1 − (10 − 4) = −5; group 2: +3, no drop
    assert.deepEqual(projectBids(team("0001", "Me", {capTotal: 290, numPlayers: 30}), groups, players),
        {bids: 3, cap: 298, roster: 31, overCap: false, overRoster: true});
    // a single pending group from MFL comes back as a bare object
    assert.equal(pendingGroups({blindBidWaiverRequest: {round: "1", addsDrops: "1_1_2"}}).length, 1);
    assert.deepEqual(pendingGroups(null), []);
});

test("dropping an IR player frees no active spot", () => {
    const groups = pendingGroups({blindBidWaiverRequest: {round: "1", addsDrops: "1_1_9"}});
    const players = new Map([["9", player("9", "On IR", {status: "INJURED_RESERVE"})]]);
    assert.equal(projectBids(team("0001", "Me", {numPlayers: 30}), groups, players).overRoster, true);
});

test("my alerts: invalid bids block, otherwise the deadline", () => {
    const me = team("0001", "Me", {capTotal: 297});
    const league = leagueOf([me]);
    const run = at("2026-10-21T23:00:00-05:00");
    const over = myAlerts({league, franchiseId: "0001", phase: "season", links, now, bidRun: run,
        groups: pendingGroups({blindBidWaiverRequest: {round: "1", addsDrops: "1_5_"}})});
    assert.deepEqual(over.map((a) => [a.title, a.detail, a.tone]), [["Current bids invalid", "If all high bids win: cap used $297 → $302 · Add", "red"]]);
    const fine = myAlerts({league, franchiseId: "0001", phase: "season", links, now, bidRun: run,
        groups: pendingGroups({blindBidWaiverRequest: [{round: "1", addsDrops: "1_1_"}, {round: "2", addsDrops: "2_1_"}]})});
    assert.deepEqual(fine.map((a) => [a.title, a.detail]), [["2 blind bids pending", "They process Wed Oct 21, 11:00 p.m. CT · Add"]]);
    // the first run close by is the pending bids' alert, not one of its own
    const first = {what: "First blind bids", when: "Wed Oct 21, 11:00 p.m. CT", soon: true, kind: "bids"};
    const withBids = myAlerts({league, franchiseId: "0001", phase: "season", links, now, bidRun: run, coming: [first],
        groups: pendingGroups({blindBidWaiverRequest: {round: "1", addsDrops: "1_1_"}})});
    assert.deepEqual(withBids.map((a) => a.title), ["1 blind bid pending"]);
    assert.deepEqual(myAlerts({league, franchiseId: "0001", phase: "season", links, now, coming: [first]}).map((a) => a.title), ["First blind bids"]);
    // invalid bids don't say when, so the first run keeps its own
    const invalid = myAlerts({league, franchiseId: "0001", phase: "season", links, now, bidRun: run, coming: [first],
        groups: pendingGroups({blindBidWaiverRequest: {round: "1", addsDrops: "1_5_"}})});
    assert.deepEqual(invalid.map((a) => a.title), ["Current bids invalid", "First blind bids"]);
});

test("my alerts: the team's own violations, with where to fix them", () => {
    const back = player("5", "Kenneth Walker", {status: "INJURED_RESERVE", injuryStatus: "Questionable"});
    const me = team("0001", "Me", {capTotal: 302, numPlayers: 30, irPlayers: [back]});
    const other = team("0002", "Them", {numPlayers: 22});
    const alerts = myAlerts({league: leagueOf([me, other]), franchiseId: "0001", phase: "season", links, now});
    assert.deepEqual(alerts.map((a) => [a.title, a.detail, a.href]), [
        ["Over the salary cap: $302 of $300", "The commissioner will reverse the move that did it", null],
        ["Walker must come off IR", "That makes 31 active, so it needs a drop · IR", "I"]
    ]);
    assert.deepEqual(leagueAlerts(leagueOf([me, other]), "0001").map((a) => [a.franchise.teamName, a.text, a.figure, a.tone]), [
        ["Them", "Under the roster minimum: 22 active of 23", "22", "orange"]
    ]);
    // logged out (or the commissioner), every team is in League alerts
    assert.equal(leagueAlerts(leagueOf([me, other]), null).length, 3);
});

test("my alerts: over the cap only by unsigned rookies (4.6) is a to-do, not a reversed move", () => {
    const me = team("0001", "Me", {capTotal: 305, unsignedRookieSalary: 10});
    const them = team("0002", "Them", {capTotal: 305, unsignedRookieSalary: 3});
    const league = leagueOf([me, them], [], {started: false});
    const cutDown = at("2026-08-30T12:00:00-05:00");
    const alerts = myAlerts({league, franchiseId: "0001", phase: "before-cut", links, now: at("2026-07-17T12:00:00-05:00"), cutDown});
    assert.deepEqual(alerts.map((a) => [a.title, a.detail, a.href, a.tone]),
        [["Over the cap once your rookies’ lengths are set: $305 of $300", "Get under by Sun Aug 30 · Drop", "D", "orange"]]);
    // past the cut-down date, its day is gone
    const late = myAlerts({league, franchiseId: "0001", phase: "preseason", links, now: at("2026-09-01T12:00:00-05:00"), cutDown});
    assert.equal(late[0].detail, "Past the cut-down date: get under ASAP · Drop");
    assert.deepEqual(leagueAlerts(league, null).map((a) => [a.franchise.teamName, a.text, a.tone]), [
        ["Me", "Over the cap once rookies’ lengths are set: $305 of $300", "orange"],
        ["Them", "Over the salary cap: $305 of $300", "red"]
    ]);
});

test("lineup problems: out, IR, suspended, bye and no team; a started game is left alone", () => {
    const kickoffs = new Map([["KC", at("2026-10-18T12:00:00-05:00")], ["BAL", at("2026-10-15T19:15:00-05:00")]]);
    const starters = [
        player("1", "Out Guy", {injuryStatus: "Out"}),
        player("2", "Hurt Guy", {injuryStatus: "IR-R"}),
        player("3", "Bye Guy", {team: "DET"}),
        player("4", "Cut Guy", {team: "FA"}),
        player("5", "Played Thursday", {team: "BAL", injuryStatus: "Out"}),
        player("6", "Fine Guy", {injuryStatus: "Questionable"})
    ];
    const problems = lineupProblems({starters, kickoffs, now});
    assert.deepEqual(problems.map((p) => `${p.player.fullName} ${p.why}`), ["Out Guy is out", "Hurt Guy is on IR", "Bye Guy is on a bye", "Cut Guy has no NFL team"]);
    const me = team("0001", "Me");
    const alerts = myAlerts({league: leagueOf([me]), franchiseId: "0001", phase: "season", links, now, lineup: {problems: problems.slice(2, 3), starters: 9, required: 10}});
    assert.deepEqual(alerts.map((a) => [a.title, a.detail]), [
        ["Bye Guy is on a bye and in your lineup", "Lineup"],
        ["Your lineup is 1 starter short", "Lineup"]
    ]);
});

test("my alerts: a free agent add's contract length, as read from the board", () => {
    const me = team("0001", "Me");
    const waller = player("7", "Darren Waller");
    const added = at("2026-10-17T11:30:00-05:00");
    const league = leagueOf([me], [waller], {pendingAdds: [{playerId: "7", name: "Waller, Darren", franchiseId: "0001", type: "FREE_AGENT", added}]});
    const base = {league, franchiseId: "0001", phase: "season", links, now};
    assert.deepEqual(titles(myAlerts(base)), ["Post a contract length for Waller"]);
    assert.equal(myAlerts(base)[0].detail, "Free agent add, due 12:30 p.m. CT, or it’s 1 year · Message board");
    assert.deepEqual(titles(myAlerts({...base, readings: new Map([["7", {state: "read", years: 2}]])})), ["Waller: 2 years"]);
    // past the hour it's the job's
    assert.deepEqual(myAlerts({...base, now: added + 3601}), []);
});

test("my alerts: trade offers and dates within three days", () => {
    const alerts = myAlerts({league: leagueOf([team("0001", "Me")]), franchiseId: "0001", phase: "season", links, now,
        trades: [{from: "The Obliterators", summary: "Herbert for Hurts", expires: at("2026-10-23T12:00:00-05:00")}],
        coming: [{what: "Trade deadline", when: "Wed Nov 25 · Week 12 kickoff", soon: false}, {what: "Final cut-down", when: "Sun Oct 18", soon: true, kind: "cut"},
            {what: "Draft", when: "Sun Oct 18, 6:00 p.m. CT", soon: true, kind: "draft"}, {what: "Contract year ends", when: "Mon Oct 19, 3:00 p.m. CT", soon: true, kind: "rollover"}]});
    assert.deepEqual(alerts.map((a) => [a.title, a.detail]), [
        ["Trade offer from The Obliterators", "Herbert for Hurts · expires Fri Oct 23 · Trades"],
        ["Final cut-down", "Sun Oct 18 · Drop"],
        ["Draft", "Sun Oct 18, 6:00 p.m. CT"],
        ["Contract year ends", "Mon Oct 19, 3:00 p.m. CT · Cut by then for the penalty to clear before next season · Drop"]
    ]);
    assert.equal(alerts[1].href, links.drop);
});

test("between the draft and the cut-down: the lengths form and the roster limits", () => {
    const signed = [player("1", "Auction Buy", {salary: 12}), player("2", "Another One", {salary: 3}), player("3", "New RFA", {salary: 0})];
    const me = team("0001", "Me", {numPlayers: 34, signedPlayers: signed});
    const cutDown = at("2026-09-07T22:00:00-05:00");
    const league = leagueOf([me], signed, {started: false});
    const before = (lengths) => myAlerts({league, franchiseId: "0001", phase: "before-cut", links, now: at("2026-09-01T12:00:00-05:00"), cutDown, lengths});
    const due = before({due: ["1", "2"], sent: false, unread: []});
    assert.deepEqual(due.map((a) => [a.title, a.detail, a.action || null]), [
        ["Set contract lengths for 2 players", "Due by Mon Sep 7", "lengths"],
        ["Get to 30 active by Mon Sep 7", "You have 34 · Drop", null]
    ]);
    assert.deepEqual(due[0].players, ["1", "2"]);
    // one left, after a post by hand the job can't read
    const unread = before({due: ["2"], sent: false, unread: [at("2026-08-31T20:00:00-05:00")]});
    assert.deepEqual([unread[0].title, unread[0].detail, unread[0].tone], ["Set a contract length for One", "Your post on Mon Aug 31 couldn’t be read; use the form", "red"]);
    // all sent with the form: set by the next morning
    assert.deepEqual(before({due: [], sent: true, unread: []})[0].title, "Contract lengths sent");
    // the board couldn't be read: where to post them
    assert.deepEqual(before(null)[0].title, "Post contract lengths for 2 players");
    // after the cut-down the limits hold (2.5): over 30 is a violation, fixed by dropping; lengths are late
    const after = myAlerts({league, franchiseId: "0001", phase: "preseason", links, now: at("2026-09-08T12:00:00-05:00"), cutDown, lengths: {due: ["1"], sent: false, unread: []}});
    assert.deepEqual(after.map((a) => [a.title, a.detail]), [
        ["Over the roster limit: 34 active of 30", "Drop"],
        ["Set a contract length for Buy", "Past the cut-down date: $5 a day until they’re in"]
    ]);
});

test("before the cut-down date, an add's length isn't due within the hour; after it, it is", () => {
    const me = team("0001", "Me");
    const waller = player("7", "Darren Waller");
    const added = at("2026-08-20T11:30:00-05:00");
    const league = leagueOf([me], [waller], {started: false, pendingAdds: [{playerId: "7", name: "Waller, Darren", franchiseId: "0001", type: "FREE_AGENT", added}]});
    for (const phase of ["before-draft", "before-cut"]) {
        assert.deepEqual(myAlerts({league, franchiseId: "0001", phase, links, now: added + 600}).filter((a) => /Waller/.test(a.title)), [], phase);
    }
    assert.equal(myAlerts({league, franchiseId: "0001", phase: "preseason", links, now: added + 600}).filter((a) => /Waller/.test(a.title)).length, 1);
});

test("the phase: before the draft, draft to cut-down, preseason, season, over", () => {
    const dates = {week1: 100, cutDown: 50};
    assert.equal(homePhase({...dates, now: 10, drafted: false}), "before-draft");
    assert.equal(homePhase({...dates, now: 10, drafted: true}), "before-cut");
    assert.equal(homePhase({...dates, now: 60, drafted: true}), "preseason");
    assert.equal(homePhase({...dates, now: 150, drafted: true}), "season");
    assert.equal(homePhase({...dates, now: 250, drafted: true, seasonOver: true}), "over");
    // without a cut-down date on the calendar, it's "before the cut-down" until week 1
    assert.equal(homePhase({week1: 100, now: 60, drafted: true}), "before-cut");
});

test("coming up, from the league's calendar as saved 17 Oct 2026", () => {
    const {calendar} = fixture("calendar.json");
    const kickoffs = new Map([[1, at("2026-09-10T19:20:00-05:00")], [12, at("2026-11-25T19:00:00-06:00")], [15, at("2026-12-17T19:15:00-06:00")],
        [17, at("2026-12-31T19:15:00-06:00")]]);
    const dates = calendarDates(calendar, kickoffs);
    assert.equal(cutDownAt(calendar, 2026), 1788842700);
    // a renewed league's calendar may still hold last season's
    assert.equal(cutDownAt(calendar, 2027), null);
    // in season, every date left: the waiver lock repeats for 17 more weeks after Sun Sep 13, so
    // free agency closes Sun Jan 10, still at noon CT
    assert.deepEqual(comingUp({dates, kickoffs, weeks: WEEKS, now}).map((d) => [d.what, d.when, d.soon]), [
        ["Trade deadline", "Wed Nov 25 · Week 12 kickoff", false],
        ["Rookie/Franchise Player Salaries Calculated for Next Year", "Wed Nov 25 · Week 12 kickoff", false],
        ["Playoffs begin", "Thu Dec 17 · Week 15 kickoff", false],
        ["Championship week", "Thu Dec 31 · Week 17 kickoff", false],
        ["Trades reopen", "Wed Jan 6, 12:00 p.m. CT", false],
        ["Free agency closes", "Sun Jan 10, 12:00 p.m. CT", false],
        ["Contract Year Ends - Lengths Reduced by 1", "Thu Mar 11, 3:00 p.m. CT", false]
    ]);
    // 16 more weeks ends it on Sun Jan 3; a lock that happens one time only ends it then, unless a
    // bid run comes after it; a second lock gives no second date
    const lock = calendar.event.find((event) => event.type === "WAIVER_LOCK");
    const bids = calendar.event.find((event) => event.type === "WAIVER_BBID");
    const closes = (...events) => calendarDates({event: events}).filter((d) => d.what === "Free agency closes").map((d) => d.at);
    assert.deepEqual(closes({...lock, happens: "16"}, {...bids, happens: "16"}), [at("2027-01-03T12:00:00-06:00")]);
    assert.deepEqual(closes({...lock, happens: ""}), [at("2026-09-13T12:00:00-05:00")]);
    assert.deepEqual(closes({...lock, happens: "16"}, {...bids, happens: "17"}), [at("2027-01-06T23:00:00-06:00")]);
    assert.deepEqual(closes({...lock, happens: "16"}, {...lock, happens: ""}), [at("2027-01-03T12:00:00-06:00")]);
    // no bid run on its own, and no reopening before the deadline
    assert.deepEqual(closes(bids), []);
    const trade = calendar.event.find((event) => event.type === "TRADE");
    assert.deepEqual(calendarDates({event: [{...trade, end_time: String(at("2026-11-01T12:00:00-06:00"))}]}, kickoffs).map((d) => d.what), ["Trade deadline"]);
    // nor without the deadline's kickoff
    assert.deepEqual(calendarDates({event: [trade]}).map((d) => d.what), []);
    // before the draft: draft day, the cut-down, week 1 (the first blind bids follow the draft)
    assert.deepEqual(comingUp({dates, kickoffs, weeks: WEEKS, now: at("2026-08-01T12:00:00-05:00")}).slice(0, 3).map((d) => d.what), ["Draft", "Final Cut Down/Contract Length Deadline", "Week 1 kickoff"]);
    // after the draft: the cut-down, the first blind bids, week 1
    assert.deepEqual(comingUp({dates, kickoffs, weeks: WEEKS, now: at("2026-09-07T15:00:00-05:00")}).slice(0, 3).map((d) => d.what), ["Final Cut Down/Contract Length Deadline", "First blind bids", "Week 1 kickoff"]);
    // the week's waiver cycle: the next bid run, which opens the free agent window, and the lock
    // that closes it, in order among the season's dates; none of them a My alerts to-do
    const cycle = (when) => comingUp({dates, kickoffs, weeks: WEEKS, calendar, now: when}).filter((d) => !d.kind && /^(Blind|Free agent)/.test(d.what))
        .map((d) => [d.what, d.when, d.detail || "", d.soon]);
    assert.deepEqual(comingUp({dates, kickoffs, weeks: WEEKS, calendar, now}).slice(0, 3).map((d) => d.what), ["Free agent window closes", "Blind bids process", "Trade deadline"]);
    assert.deepEqual(cycle(now), [
        ["Free agent window closes", "Sun Oct 18, 12:00 p.m. CT", "then blind bids only", false],
        ["Blind bids process", "Wed Oct 21, 11:00 p.m. CT", "then the free agent window opens", false]
    ]);
    // before the first run, "First blind bids" stands for it
    assert.deepEqual(cycle(at("2026-09-08T12:00:00-05:00")), []);
    // the last week: the last run reopens the window, whose close is free agency's
    assert.deepEqual(cycle(at("2027-01-04T12:00:00-06:00")), [["Blind bids process", "Wed Jan 6, 11:00 p.m. CT", "then the free agent window opens", false]]);
    // after the last run, only "Free agency closes" is left
    assert.deepEqual(cycle(at("2027-01-07T12:00:00-06:00")), []);
    assert.deepEqual(comingUp({dates, kickoffs, weeks: WEEKS, calendar, now: at("2027-01-07T12:00:00-06:00")}).map((d) => d.what), ["Free agency closes", "Contract Year Ends - Lengths Reduced by 1"]);
    // logged out there's no calendar, but the season's own dates show
    assert.deepEqual(comingUp({dates: [], kickoffs, weeks: WEEKS, now}).map((d) => d.what), ["Trade deadline", "Playoffs begin", "Championship week"]);
    // two days ahead, the cut-down, the deadline, free agency closing and the rollover are to-dos for
    // My alerts; week 1, the playoffs, the championship and trades reopening stay in Coming up
    const soon = (what, at) => comingUp({dates, kickoffs, weeks: WEEKS, now: at - 2 * 86400}).find((d) => d.what === what).soon;
    assert.equal(soon("Final Cut Down/Contract Length Deadline", 1788842700), true);
    assert.equal(soon("Trade deadline", kickoffs.get(12)), true);
    assert.equal(soon("Free agency closes", at("2027-01-10T12:00:00-06:00")), true);
    assert.equal(soon("Week 1 kickoff", kickoffs.get(1)), false);
    assert.equal(soon("Playoffs begin", kickoffs.get(15)), false);
    assert.equal(soon("Championship week", kickoffs.get(17)), false);
    assert.equal(soon("Trades reopen", at("2027-01-06T12:00:00-06:00")), false);
    assert.equal(soon("Contract Year Ends - Lengths Reduced by 1", 1804798800), true);
    assert.equal(soon("Rookie/Franchise Player Salaries Calculated for Next Year", kickoffs.get(12)), false);
    // a title is read for its words: "cut" or "draft" inside another word doesn't count, and a
    // rollover that mentions cutting is still the rollover
    const kinds = (...titles) => calendarDates({event: titles.map((title) => ({type: "CUSTOM", title, start_time: "1800000000", happens: ""}))}).map((d) => d.kind);
    assert.deepEqual(kinds("Contracts executed", "Final Cut Down", "Contract year ends - last cut", "Rookie draft"), [null, "cut", "rollover", "draft"]);
    // the cut-down naming contract years is still the cut-down; only MFL's own trade event is the
    // deadline, so a commissioner's other deadline doesn't hide the season's
    assert.deepEqual(kinds("Final Cut Down/Contract Year Deadline", "Post contract years", "Keeper trade deadline"), ["cut", null, null]);
    const spring = calendarDates({event: [{type: "CUSTOM", title: "Keeper trade deadline", start_time: "1776000000", happens: ""}]});
    assert.deepEqual(comingUp({dates: spring, kickoffs, weeks: WEEKS, now}).filter((d) => d.kind === "trades").map((d) => d.what), ["Trade deadline"]);
    // one the commissioner calls just "Trade deadline", in any case, stands in for the season's
    const own = calendarDates({event: [{type: "CUSTOM", title: "TRADE DEADLINE", start_time: "1795000000", happens: ""}]});
    assert.deepEqual(comingUp({dates: own, kickoffs, weeks: WEEKS, now}).filter((d) => /trade/i.test(d.what)).map((d) => [d.what, d.at, d.kind]), [["TRADE DEADLINE", 1795000000, "trades"]]);
    assert.equal(comingUp({dates: [], kickoffs, weeks: WEEKS, now: kickoffs.get(12) - 2 * 86400})[0].soon, true);
});

test("the next blind bid run repeats weekly from the first", () => {
    const {calendar} = fixture("calendar.json");
    // the first run is Wed Sep 9, 11 p.m. CT; on Sat Oct 17 the next is Wed Oct 21
    assert.equal(nextBidRun(calendar, now), at("2026-10-21T23:00:00-05:00"));
    assert.equal(nextBidRun(calendar, 1789012800 - 10), 1789012800);
    assert.equal(nextBidRun(null, now), null);
    // still 11 p.m. CT once daylight time ends (Nov 1)
    assert.equal(nextBidRun(calendar, at("2026-11-26T12:00:00-06:00")), at("2026-12-02T23:00:00-06:00"));
    assert.equal(nextBidRun(calendar, at("2026-12-02T22:30:00-06:00")), at("2026-12-02T23:00:00-06:00"));
    // 17 more weeks after the first: the last run is Wed Jan 6, then none
    assert.equal(nextBidRun(calendar, at("2027-01-01T12:00:00-06:00")), at("2027-01-06T23:00:00-06:00"));
    assert.equal(nextBidRun(calendar, at("2027-01-07T12:00:00-06:00")), null);
    const once = {event: calendar.event.map((event) => (event.type === "WAIVER_BBID" ? {...event, happens: ""} : event))};
    assert.equal(nextBidRun(once, 1789012800 - 10), 1789012800);
    assert.equal(nextBidRun(once, 1789012800 + 10), null);
    // a one-off run listed first doesn't end the weekly one
    const both = {event: [{type: "WAIVER_BBID", start_time: "1788000000", happens: ""}, ...calendar.event]};
    assert.equal(nextBidRun(both, now), at("2026-10-21T23:00:00-05:00"));
    // free agency closes at the last waiver lock, Sun Jan 10 here
    assert.equal(freeAgencyEnd(calendar), at("2027-01-10T12:00:00-06:00"));
    assert.equal(freeAgencyEnd({event: calendar.event.filter((event) => event.type !== "WAIVER_LOCK")}), null);
});

test("recent moves: the latest 10 adds, bids, IR moves and trades, as saved 4 Oct 2026", () => {
    const players = playersFromExport(fixture("players-in-transactions.json").players);
    const franchises = new Map(["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008", "0009", "0010"].map((id) => [id, {teamName: `Team ${id.slice(2)}`}]));
    const moves = recentMoves(fixture("transactions.json").transactions, {players, franchises});
    assert.equal(moves.length, 10);
    assert.ok(moves.every((move, i) => i === 0 || moves[i - 1].at >= move.at));
    assert.ok(!moves.some((move) => /LOCK|LOAD/.test(move.kind)));
    const all = recentMoves(fixture("transactions.json").transactions, {players, franchises, limit: 200});
    const line = (kind) => all.find((move) => move.kind === kind);
    assert.match(`${line("Bid").team} ${line("Bid").what}`, /^Team \d\d won .+ \([A-Z]+ [A-Z]+\) for \$\d+/);
    assert.match(line("IR").what, /^moved .+ to IR$/);
    assert.match(line("Trade").what, /^traded .+ to Team 07 for .+ and 2028 4th \(Team 07\)$/);
    assert.match(all.find((move) => move.kind === "Add" && /dropped/.test(move.what)).what, /^added .+, dropped .+/);
    assert.equal(all.find((move) => move.kind === "Drop").what.startsWith("dropped "), true);
    // the line as parts: each player's name his own, the trade's other team its own, reading as `what`
    const trade = line("Trade");
    assert.equal(trade.parts.map((part) => part.text).join(""), trade.what);
    assert.ok(trade.parts.some((part) => part.team === "0007" && part.text === "Team 07"));
    const named = trade.parts.filter((part) => part.player);
    assert.ok(named.length >= 2 && named.every((part) => players.get(part.player).fullName === part.text));
    assert.ok(!trade.parts.some((part) => part.player && /2028/.test(part.text)));
});

test("the contracts topic for lengths, from the board's export or its page", () => {
    const board = fixture("message-board.json").messageBoard;
    assert.equal(contractTopic(board).subject, "Free Agent Contracts");
    assert.equal(pageContractTopic([{id: "1", title: "Standings"}, {id: "2", title: "Free Agent Contracts"}, {id: "3", title: "Rosters loaded, contract lengths due"}]).id, "2");
    assert.equal(pageContractTopic([{id: "1", title: "Standings"}]), null);
    assert.equal(pageContractTopic(null), null);
    assert.equal(contractTopic({}), null);
});

test("chat: oldest first, private messages only to or from the viewer, as saved 17 Oct 2026", () => {
    const xml = readFileSync(new URL("./fixtures/chat.xml", import.meta.url), "utf8");
    // the feed lists the newest first; ids start with the post's time
    assert.deepEqual(readChat(xml, {viewer: "0001"}).map((m) => [m.from, m.to, m.text, m.at]), [
        ["0005", "0001", "Private, you're next", 1788724751],
        ["0005", "0001", "Private reply & more", 1788725744],
        ["0001", "0000", "Private to the commissioner", 1791682615]
    ]);
    assert.deepEqual(readChat(xml, {viewer: "0005"}).map((m) => m.text), ["Private, you're next", "Private reply & more"]);
    assert.deepEqual(readChat(xml, {viewer: null}), []);
    assert.deepEqual(readChat('<messages><message id="1791682615a" franchise_id="0002" to="" message=":clear:"/></messages>', {viewer: "0001"}), []);
});

test("board topics from the board's own page, for guests: up to the newest ten, as saved 28 Oct 2026", () => {
    const html = readFileSync(new URL("./fixtures/pages/guest/mb-board_show.html", import.meta.url), "utf8");
    assert.deepEqual(pageTopics(html).map((t) => [t.id, t.title, t.when]), [
        ["6758929", "New League Site", "Oct 25"], ["6737097", "Free Agent Contracts", "Oct 22"], ["6749013", "Fuad bot", "Oct 4"],
        ["6744371", "Standings", "Oct 3"], ["6742184", "Conditional starters", "Oct 1"], ["6745531", "Bateman Pickup", "Sep 27"],
        ["6734927", "Tua pickup", "Sep 8"], ["6734096", "Rosters loaded, contract lengths due by EOD", "Sep 7"], ["6732561", "Rule Change Proposal", "Sep 6"]
    ]);
    assert.deepEqual(pageTopics('<table class="topiclist"><tr><th>Topic</th></tr></table>'), []);
    // a guest's icons have no title: nothing is unread; a member's say which are
    assert.ok(pageTopics(html).every((topic) => topic.unread === false));
    const member = readFileSync(new URL("./fixtures/pages/commish/mb-board_show.html", import.meta.url), "utf8");
    const oneRead = member.replace("title='Old/Unread'", "title='Old/Read'");
    assert.deepEqual(pageTopics(oneRead, {member: true}).map((t) => [t.id, t.unread]), [["6755292", false], ["6755289", true]]);
    // the topic's own icon decides, not another titled picture in its row
    assert.equal(pageTopics(oneRead.replace("<img border=0 src='https://www.myfantasyleague.com/mwf/topic_or.gif'", "<img src='sticky.gif' title='Unread too'/><img border=0 src='https://www.myfantasyleague.com/mwf/topic_or.gif'"), {member: true})[0].unread, false);
    // a member's icon MFL no longer titles read or unread: not "none unread", but not read
    assert.equal(pageTopics(member.replace(/title='Old\/Unread'/g, "title='Unread topic'"), {member: true}), null);
    assert.equal(pageTopics(html, {member: true}), null);
    assert.equal(pageTopics(oneRead, {limit: 1}).length, 1);
    assert.equal(pageTopics(readFileSync(new URL("./fixtures/pages/guest/lineup.html", import.meta.url), "utf8")), null);
});

test("trade offers waiting for the viewer, from pending trades", () => {
    const players = new Map([["1", {fullName: "Justin Herbert"}], ["2", {fullName: "Jalen Hurts"}]]);
    const teams = new Map([["0003", "The Obliterators"]]);
    const pending = {pendingTrade: [
        {trade_id: "9", offeringteam: "0003", offeredto: "0001", will_give_up: "1,FP_0003_2027_1,", will_receive: "2,", expires: "1792800000"},
        {trade_id: "10", offeringteam: "0001", offeredto: "0003", will_give_up: "2,", will_receive: "1,"}
    ]};
    assert.deepEqual(tradeOffers(pending, {franchiseId: "0001", players, teams}), [
        {from: "The Obliterators", summary: "Herbert, 2027 1st for Hurts", expires: 1792800000}
    ]);
    // none pending: MFL leaves the list out
    assert.deepEqual(tradeOffers({}, {franchiseId: "0001", players, teams}), []);
});

test("a group that could only lower cap used still counts as winning nothing", () => {
    // $295 used; group 1 adds $8 with no drop; group 2 would save $9, but may lose
    const players = new Map([["9", player("9", "Pricey Guy", {salary: 10, years: 0})]]);
    const groups = pendingGroups({blindBidWaiverRequest: [{round: "1", addsDrops: "1_8_"}, {round: "2", addsDrops: "2_1_9"}]});
    const projected = projectBids(team("0001", "Me", {capTotal: 295, numPlayers: 25}), groups, players);
    assert.equal(projected.cap, 303);
    assert.equal(projected.overCap, true);
});
