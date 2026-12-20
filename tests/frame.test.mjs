import {test} from "node:test";
import assert from "node:assert/strict";
import {REBUILT, basicHref, leavesPage, locate, ownHref, pageOf, rebuiltFor, sections, teamLinks, viewHash} from "../site/v2/ui/nav.js";
import {readFileSync} from "node:fs";
import {contextLine, draftDays, draftPicked} from "../site/v2/ui/context.js";

const base = "https://www44.myfantasyleague.com/2026";
const all = sections({base, leagueId: "48571", franchiseId: "0001"});
const at = (href, franchiseId = "0001", list = all) => {
    const found = locate(list, pageOf(new URL(href)), franchiseId);
    return found && [found.section.name, found.view && found.view.name];
};

test("each MFL page lands in its section and view", () => {
    assert.deepEqual(at(`${base}/home/48571`), ["Home", null]);
    assert.deepEqual(at(`${base}/home/48571#1`), ["League", "Standings"]);
    assert.deepEqual(at(`${base}/home/48571#3`), ["Rosters", "Players"]);
    assert.deepEqual(at(`${base}/lineup?L=48571`), ["Lineup", null]);
    assert.deepEqual(at(`${base}/add_drop?L=48571`), ["Moves", "Add"]);
    assert.deepEqual(at(`${base}/options?L=48571&O=255&ROUND=1`), ["Moves", "Add"]);
    assert.deepEqual(at(`${base}/options?L=48571&O=257`), ["Moves", "Drop"]);
    assert.deepEqual(at(`${base}/options?L=48571&O=05`), ["Moves", "Trades"]);
    assert.deepEqual(at(`${base}/trade_offer`), ["Moves", "Trades"]);
    assert.deepEqual(at(`${base}/options?L=48571&O=18`), ["Moves", "IR"]);
    assert.deepEqual(at(`${base}/ajax_ls?L=48571`), ["League", "Scores"]);
    assert.deepEqual(at(`${base}/options?L=48571&O=101`), ["League", "Power"]);
    assert.deepEqual(at(`${base}/options?L=48571&O=17`), ["Rosters", "Draft"]);
});

test("the views are the redesign's, Winners only once v2 draws it", () => {
    const names = (name, list = all) => list.find((s) => s.name === name).views.map((v) => v.name);
    assert.deepEqual(names("Moves"), ["Add", "Drop", "Trades", "IR"]);
    assert.deepEqual(names("League"), ["Scores", "Standings", "Power"]);
    assert.deepEqual(names("Rosters"), ["My team", "Teams", "Players", "Draft"]);
    const built = sections({base, leagueId: "48571", franchiseId: "0001", rebuilt: ["League/Winners"]});
    assert.deepEqual(names("League", built), ["Scores", "Standings", "Power", "Winners"]);
});

test("rosters: your own team is My team, any other is Teams", () => {
    assert.deepEqual(at(`${base}/options?L=48571&O=07&F=0001`), ["Rosters", "My team"]);
    assert.deepEqual(at(`${base}/options?L=48571&O=07&F=0002`), ["Rosters", "Teams"]);
    assert.deepEqual(at(`${base}/options?L=48571&O=07`), ["Rosters", "Teams"]);
});

test("logged out, the views that need a login are v2's pages saying so, and Rosters opens on Teams", () => {
    const guest = sections({base, leagueId: "48571", franchiseId: null, rebuilt: REBUILT});
    const home = `${base}/home/48571`;
    const view = (section, name) => guest.find((s) => s.name === section).views.find((v) => v.name === name);
    const lineup = guest.find((s) => s.name === "Lineup");
    assert.deepEqual([lineup.href, lineup.after, lineup.login], [`${home}#lineup`, `${base}/lineup?L=48571`, "set your lineup"]);
    assert.deepEqual([view("Moves", "Add").href, view("Moves", "Add").after], [`${home}#moves-add`, `${base}/add_drop?L=48571`]);
    assert.deepEqual([view("Rosters", "My team").href, view("Rosters", "My team").after], [`${home}#rosters-my-team`, `${home}#rosters-my-team`]);
    assert.equal(guest.find((s) => s.name === "Rosters").href, `${home}#rosters-teams`);
    assert.equal(view("Rosters", "Teams").login, undefined);
    const found = locate(guest, pageOf(new URL(`${home}#moves-trades`)), null);
    assert.deepEqual([found.section.name, found.view.name], ["Moves", "Trades"]);
});

test("logged in, Lineup and Moves are MFL's pages", () => {
    const member = sections({base, leagueId: "48571", franchiseId: "0001", rebuilt: REBUILT});
    const lineup = member.find((s) => s.name === "Lineup");
    assert.deepEqual([lineup.href, lineup.login], [`${base}/lineup?L=48571`, undefined]);
    assert.equal(member.find((s) => s.name === "Moves").href, `${base}/add_drop?L=48571`);
});

test("Rules, over League Rules or League Settings, lives under Home", () => {
    assert.deepEqual(at(`${base}/options?L=48571&O=26`), ["Home", null]);
    assert.deepEqual(at(`${base}/options?L=48571&O=09`), ["Home", null]);
});

test("pages left to the site menu belong to no section", () => {
    assert.equal(at(`${base}/options?L=48571&O=156`), null);
    // Fantasy Schedule and Future Draft Picks show more than Scores and Draft
    assert.equal(at(`${base}/options?L=48571&O=15`), null);
    assert.equal(at(`${base}/options?L=48571&O=100`), null);
    assert.equal(at(`${base}/home/48571#4`), null);
});

test("a section opens on its first view, and My team is your own roster", () => {
    assert.equal(all.find((s) => s.name === "Moves").href, `${base}/add_drop?L=48571`);
    assert.equal(all.find((s) => s.name === "Rosters").href, `${base}/options?L=48571&O=07&F=0001`);
});

test("a rebuilt view lives on the home page under its own #", () => {
    assert.equal(viewHash("League", "Standings"), "#league-standings");
    assert.equal(viewHash("Rosters", "My team"), "#rosters-my-team");
    const built = sections({base, leagueId: "48571", franchiseId: "0001", rebuilt: ["League/Standings", "Home"]});
    const league = built.find((s) => s.name === "League");
    assert.equal(league.views[1].href, `${base}/home/48571#league-standings`);
    assert.equal(built[0].href, `${base}/home/48571#home-page`);
    assert.deepEqual(at(`${base}/home/48571#league-standings`, "0001", built), ["League", "Standings"]);
    assert.deepEqual(at(`${base}/home/48571#home-page`, "0001", built), ["Home", null]);
    // the MFL page it replaces still belongs to the view
    assert.deepEqual(at(`${base}/standings?L=48571`, "0001", built), ["League", "Standings"]);
    // a # v2 doesn't know is the home page's Main tab
    assert.deepEqual(at(`${base}/home/48571#top`, "0001", built), ["Home", null]);
    assert.deepEqual(at(`${base}/home/48571#top`), ["Home", null]);
});

const at2026 = (text) => new Date(text);
const week1 = at2026("2026-09-10T19:20:00-05:00");
const seasonEnd = at2026("2027-01-04T02:00:00-06:00");

test("the context line: the week in season, the phase outside it", () => {
    const line = (now, extra = {}) => contextLine({now: at2026(now), week: 6, week1, seasonEnd, drafted: true, ...extra});
    assert.equal(line("2026-10-17T12:00:00-05:00"), "Week 6");
    assert.equal(line("2026-09-01T12:00:00-05:00"), "Before week 1");
    assert.equal(line("2026-05-01T12:00:00-05:00", {drafted: false}), "Before the draft");
    assert.equal(line("2026-08-29T21:00:00-05:00", {drafted: false, draftDays: ["2026-08-29"]}), "Draft day");
    assert.equal(line("2027-01-10T12:00:00-06:00"), "Season over");
    // MFL hasn't published the schedule yet
    assert.equal(contextLine({now: at2026("2027-03-20T12:00:00-05:00"), week: 17, week1: null, seasonEnd: null, drafted: false}), "Before the draft");
    // nor when MFL's page still shows last season's week
    assert.equal(contextLine({now: at2026("2027-03-20T12:00:00-05:00"), week: 17, week1: null, seasonEnd: null, drafted: false, started: true}), "Before the draft");
    // the kickoff couldn't be read: MFL's page says whether the season has begun
    assert.equal(line("2026-10-17T12:00:00-05:00", {week1: null, week1Known: false, started: true}), "Week 6");
    assert.equal(line("2026-09-01T12:00:00-05:00", {week1: null, week1Known: false, started: false}), "Before week 1");
});

test("the draft is in once a pick names a player; draft day comes from the calendar", () => {
    assert.equal(draftPicked({draftUnit: {draftPick: [{pick: "01", player: ""}]}}), false);
    assert.equal(draftPicked({draftUnit: {draftPick: [{pick: "01", player: "17497"}, {pick: "02", player: ""}]}}), true);
    assert.equal(draftPicked(null), false);
    // 7 p.m. CT on Aug 29 is already Aug 30 in UTC
    assert.deepEqual(draftDays({event: [{title: "Rookie Draft", start_time: "1788048000"}, {title: "Final cut-down", start_time: "1788500000"}]}), ["2026-08-29"]);
    assert.deepEqual(draftDays(null), []);
});

test("draft day from the league's calendar export, as saved 17 Oct 2026", () => {
    const {calendar} = JSON.parse(readFileSync(new URL("./fixtures/calendar.json", import.meta.url), "utf8"));
    // "draft" on Sep 6, 2026; the trade deadline's start_time is a week number, not a time
    assert.deepEqual(draftDays(calendar), ["2026-09-06"]);
});

test("a link loads another page unless only its # differs", () => {
    const here = new URL(`${base}/home/48571#home-page`);
    assert.equal(leavesPage(`${base}/home/48571#league-standings`, here), false);
    assert.equal(leavesPage("#rosters-teams", here), false);
    assert.equal(leavesPage(`${base}/lineup?L=48571`, here), true);
    assert.equal(leavesPage(`${base}/options?L=48571&O=257`, new URL(`${base}/options?L=48571&O=255`)), true);
});

test("a link to MFL's page that a v2 view draws instead leads to the view", () => {
    const rebuilt = (franchiseId) => sections({base, leagueId: "48571", franchiseId, rebuilt: REBUILT});
    const home = `${base}/home/48571`;
    const own = (href, franchiseId = "0001") => ownHref(rebuilt(franchiseId), href, {
        origin: "https://www44.myfantasyleague.com", season: 2026, leagueId: "48571", franchiseId, teamHref: teamLinks(`${home}#rosters-teams`)
    });
    // the site menu's
    assert.equal(own(`${base}/ajax_ls?L=48571`), `${home}#league-scores`);
    assert.equal(own(`${base}/options?L=48571&O=22`), `${home}#league-scores`);
    assert.equal(own(`${base}/standings?L=48571`), `${home}#league-standings`);
    assert.equal(own(`${base}/options?L=48571&O=101`), `${home}#league-power`);
    assert.equal(own(`${base}/options?L=48571&O=07`), `${home}#rosters-teams`);
    assert.equal(own(`${base}/options?L=48571&O=17`), `${home}#rosters-draft`);
    assert.equal(own(`${base}/options?L=48571&O=07`, null), `${home}#rosters-teams`);
    assert.equal(own(`${base}/options?L=48571&O=07`, "0000"), `${home}#rosters-teams`);
    // a team's page
    assert.equal(own(`${base}/options?L=48571&O=01&F=0004`), `${home}#rosters-teams/0004`);
    assert.equal(own(`${base}/options?L=48571&O=07&F=0004`), `${home}#rosters-teams/0004`);
    // left as they are: MFL's pages v2 draws over or leaves, Home's pages, a page with more in its
    // address, another league or season
    for (const href of [
        `${base}/lineup?L=48571`, `${base}/options?L=48571&O=05`, `${base}/add_drop?L=48571`, `${base}/options?L=48571&O=03`,
        `${base}/options?L=48571&O=09`, `${base}/options?L=48571&O=15`, `${base}/options?L=48571&O=100`,
        `${base}/options?L=48571&O=01`, `${base}/options?L=48571&O=07&F=0000`, `${base}/options?L=48571&O=22&W=3`,
        `${base}/options?L=50965&O=101`, "https://www44.myfantasyleague.com/2025/options?L=48571&O=101", "javascript:chat_window('x')",
        `${base}/accounting_report?L=48571`
    ]) {
        assert.equal(own(href), null, href);
    }
    // Winners' Accounting link, which v2 draws for a member and leaves MFL's for the commissioner
    assert.equal(own(`${base}/accounting_report?L=48571`, "0000"), null);
    assert.equal(own(`${base}/accounting_report?L=48571`, null), null);
    // a member's Moves views are drawn on the home page: MFL's pages for them lead there
    const member = (href) => ownHref(sections({base, leagueId: "48571", franchiseId: "0001", rebuilt: rebuiltFor("0001")}), href, {
        origin: "https://www44.myfantasyleague.com", season: 2026, leagueId: "48571", franchiseId: "0001", teamHref: teamLinks(`${home}#rosters-teams`)
    });
    assert.equal(member(`${base}/add_drop?L=48571`), `${home}#moves-add`);
    assert.equal(member(`${base}/options?L=48571&O=257`), `${home}#moves-drop`);
    assert.equal(member(`${base}/accounting_report?L=48571`), null);
    // logged out, Lineup's page is v2's login page: MFL's own login screen stays MFL's
    assert.equal(own(`${base}/lineup?L=48571`, null), null);
    // the site menu's reports stay MFL's, so its Printer Friendly Page prints them; its screens that
    // write still lead to v2's
    const menu = (href, franchiseId = "0001") => ownHref(sections({base, leagueId: "48571", franchiseId, rebuilt: rebuiltFor(franchiseId)}), href, {
        origin: "https://www44.myfantasyleague.com", season: 2026, leagueId: "48571", franchiseId, teamHref: teamLinks(`${home}#rosters-teams`), menu: true
    });
    for (const franchiseId of ["0001", "0000", null]) {
        for (const href of [`${base}/ajax_ls?L=48571`, `${base}/options?L=48571&O=22`, `${base}/standings?L=48571`, `${base}/options?L=48571&O=101`,
            `${base}/options?L=48571&O=07`, `${base}/options?L=48571&O=17`, `${base}/options?L=48571&O=07&F=0004`]) {
            assert.equal(menu(href, franchiseId), null, `${href} as ${franchiseId}`);
        }
    }
    assert.equal(menu(`${base}/add_drop?L=48571`), `${home}#moves-add`);
    assert.equal(menu(`${base}/options?L=48571&O=257`), `${home}#moves-drop`);
    assert.equal(menu(`${base}/options?L=48571&O=05`), `${home}#moves-trades`);
    assert.equal(menu(`${base}/options?L=48571&O=18`), `${home}#moves-ir`);
});

test("a view that couldn't load offers MFL's page it replaces as Basic view, which the site's links would otherwise lead back from", () => {
    const options = {base, leagueId: "48571"};
    const expected = {
        "League/Scores": `${base}/ajax_ls?L=48571`,
        "League/Standings": `${base}/standings?L=48571`,
        "League/Power": `${base}/options?O=101&L=48571`,
        "Rosters/Teams": `${base}/options?O=07&L=48571`,
        "Rosters/Draft": `${base}/options?O=17&L=48571`
    };
    for (const [name, href] of Object.entries(expected)) {
        assert.equal(basicHref(name, options), href, name);
    }
    assert.equal(basicHref("Rosters/Team", {...options, team: "0003"}), `${base}/options?O=07&F=0003&L=48571`);
    // MFL has no page for these
    assert.equal(basicHref("League/Winners", options), null);
    assert.equal(basicHref("Rosters/Players", options), null);
    // each is one of v2's views by its address, so frame.js's rewriting must leave Basic view be
    const own = (href) => ownHref(sections({base, leagueId: "48571", franchiseId: "0001", rebuilt: REBUILT}), href,
        {origin: "https://www44.myfantasyleague.com", season: 2026, leagueId: "48571", franchiseId: "0001", teamHref: (id) => `#team-${id}`});
    for (const name of ["League/Standings", "League/Power", "Rosters/Teams", "Rosters/Draft"]) {
        assert.ok(own(basicHref(name, options)), `${name} leads to v2's view`);
    }
    const source = readFileSync(new URL("../site/v2/ui/frame.js", import.meta.url), "utf8");
    assert.match(source, /!link\.hasAttribute\("data-fuad-basic"\) && ownHref\(/);
});

test("a member's Lineup, Drop, IR and Trades' list are drawn on the home page; the commissioner's and a logged-out one stay MFL's", async () => {
    const {rebuiltFor} = await import("../site/v2/ui/nav.js");
    for (const name of ["Lineup", "Moves/Add", "Moves/Drop", "Moves/IR", "Moves/Trades"]) {
        assert.ok(rebuiltFor("0001").includes(name), name);
        assert.ok(!rebuiltFor("0000").includes(name), name);
        assert.ok(!rebuiltFor(null).includes(name), name);
    }
});

test("a player asked for is read from MFL's page's # or a home page view's, by its own screen only, then taken out, the view kept", async () => {
    const {askedPlayer, playerHref} = await import("../site/v2/ui/nav.js");
    assert.equal(playerHref("https://x/2026/home/50965#moves-drop", "14783"), "https://x/2026/home/50965#moves-drop/player-14783");
    assert.equal(playerHref("https://x/2026/options?L=50965&O=257", "14783"), "https://x/2026/options?L=50965&O=257#player-14783");
    const browser = (hash) => {
        const replaced = [];
        return {replaced, location: {pathname: "/2026/home/50965", search: "", hash},
            history: {state: {fuadKept: {}}, replaceState: (state, title, url) => replaced.push([state, url])}};
    };
    const home = browser("#moves-drop/player-14783");
    assert.equal(askedPlayer("moves-ir", home), null);
    assert.equal(askedPlayer("moves-drop", home), "14783");
    assert.deepEqual(home.replaced, [[{fuadKept: {}}, "/2026/home/50965#moves-drop"]]);
    const own = browser("#player-14783");
    assert.equal(askedPlayer("moves-drop", own), null);
    assert.equal(askedPlayer(null, own), "14783");
    assert.deepEqual(own.replaced, [[null, "/2026/home/50965"]]);
    const none = browser("#moves-drop");
    assert.equal(askedPlayer("moves-drop", none), null);
    assert.deepEqual(none.replaced, []);
});

test("a proposal on the home page is a page under Trades' list, its counter kept and its player read", async () => {
    const {askedProposal, proposalHref} = await import("../site/v2/ui/nav.js");
    assert.deepEqual(askedProposal("#moves-trades/0002"), {partner: "0002", counter: null, player: null});
    assert.deepEqual(askedProposal("#moves-trades/0002/counter-1003"), {partner: "0002", counter: "1003", player: null});
    assert.deepEqual(askedProposal("#moves-trades/0002/player-14783"), {partner: "0002", counter: null, player: "14783"});
    for (const hash of ["#moves-trades", "#moves-trades/2", "#moves-drop/0002", "#moves-trades/0002/x-1", "", null]) {
        assert.equal(askedProposal(hash), null, hash);
    }
    const home = "https://x/2026/home/50965#moves-trades";
    const mfl = "https://x/2026/options?L=50965&O=05";
    assert.equal(proposalHref(home, {franchiseId: "0001", partner: "0002"}), `${home}/0002`);
    assert.equal(proposalHref(home, {franchiseId: "0001", partner: "0002", then: "counter-1003"}), `${home}/0002/counter-1003`);
    assert.equal(proposalHref(mfl, {franchiseId: "0001", partner: "0002", then: "player-14783"}), `${mfl}&FRANCHISE=0001,0002#player-14783`);
});
