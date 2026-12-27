import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readCsv} from "../jobs/csv.mjs";
import {lineupFields, lineupSaved, mflTeam, readLineupForm, recalcFields, changeText, earlyChange, teamChange, weekFinder, weekStatuses} from "../jobs/backup-starters.mjs";
import {fits, lineupAt, lineupRules, weekLineup} from "../site/v2/lib/backups.js";
import {mflForm, mflHomePage} from "../jobs/mfl-form.mjs";

const fixture = (name) => readFileSync(new URL(`./fixtures/backups/${name}`, import.meta.url), "utf8");

test("a CSV's rows by its header, quoted fields with commas and quotes kept", () => {
    assert.deepEqual(readCsv("a,b,c\n1,\"x, y\",\"say \"\"hi\"\"\"\r\n2,,3\n"), [{a: "1", b: "x, y", c: "say \"hi\""}, {a: "2", b: "", c: "3"}]);
});

test("nflverse's week: who was inactive, by MFL id, and which teams' lists are in", () => {
    const {statuses, reported} = weekStatuses(readCsv(fixture("roster_weekly.csv")), readCsv(fixture("db_playerids.csv")), 6);
    assert.deepEqual(statuses.get("17102"), {status: "INA", team: "IND"});
    assert.deepEqual(statuses.get("16194"), {status: "INA", team: "KCC"});
    assert.deepEqual(statuses.get("13589"), {status: "ACT", team: "BUF"});
    // week 5's inactive Addison isn't week 6's
    assert.equal(statuses.has("16186"), false);
    assert.deepEqual([...reported].sort(), ["BUF", "IND", "KCC"]);
    assert.equal(mflTeam("LA"), "LAR");
    assert.equal(mflTeam("NYJ"), "NYJ");
});

test("the commissioner's lineup form gives the lineup's fields, a box per player who can start", () => {
    const form = readLineupForm(fixture("lineup-commish.html"), {team: "0002", week: 8});
    assert.deepEqual(form.fields.map(([name]) => name), ["FRANCHISE", "LEAGUE_ID", "WEEK", "FORM", "lineup_expires", "INITPROJSRC", "PROJSRC"]);
    assert.equal(form.boxes.get("16186"), "WR0002");
    // the lineup MFL has now
    assert.equal(form.checked.length, 10);
    assert.ok(form.checked.includes("11150") && !form.checked.includes("17462"));
    const fields = lineupFields(form, ["11150", "11675"]);
    assert.deepEqual(fields.slice(-4), [["QB0002", "11150"], ["WR0002", "11675"], ["MESSAGE0002", ""], ["SUBMIT", "Submit Lineup"]]);
    assert.throws(() => lineupFields(form, ["99999"]), /no box for player\(s\) 99999/);
    assert.throws(() => readLineupForm(fixture("lineup-commish.html"), {team: "0003", week: 8}), /team 0002, week 8, not team 0003/);
    assert.throws(() => readLineupForm(fixture("lineup-details.html"), {team: "0002", week: 8}), /no lineup form/);
    assert.equal(lineupSaved("So your saying there's a chance? Week 8 lineup SUBMITTED Warning(s): The lineup deadline …"), true);
    assert.equal(lineupSaved("Error(s) submitting lineup: You must select 1 PK"), false);
    // MFL's answer can say both: the error wins
    assert.equal(lineupSaved("Week 8 lineup SUBMITTED Error(s) submitting lineup: You must select 1 PK"), false);
});

test("Recalculate Standings for one week, no email to the owners", () => {
    const fields = Object.fromEntries(recalcFields(fixture("csetup-RECALC.html"), 8));
    assert.deepEqual({...fields, input_expires: "…"}, {form_name: "recalc", LEAGUE_ID: "50965", C: "RECALC", input_expires: "…",
        WEEK: "8", SENDMAIL: "No", PREVWEEK: "No", SUBMIT: "Recalculate Standings"});
    assert.throws(() => recalcFields(fixture("csetup-RECALC.html"), 12), /no form for week 12/);
});

test("the job's log says what it changed", () => {
    const names = {a: "Jordan Addison", b: "Davante Adams", c: "Geno Smith", d: "Aaron Rodgers"};
    const text = changeText({swaps: [{starter: "a", backup: "b"}], restored: [{starter: "c", backup: "d"}]}, (id) => names[id]);
    assert.equal(text, "Geno Smith and Aaron Rodgers were locked in as they were at their deadline (16.5.5), so the later change was undone; Davante Adams started for Jordan Addison, who was inactive");
});

test("a form refuses a dry run, and a page that says it failed throws", async () => {
    const page = (body, status = 200) => async () => ({ok: status === 200, status, text: async () => body});
    const options = {dryRun: false, host: "https://example.test", headers: {}};
    const form = {what: "Submit Lineup", path: "/2026/lineup", fields: [["A", "1"]], ok: lineupSaved};
    await assert.rejects(mflForm(form, {...options, dryRun: true, fetchImpl: page("")}), /dry run reached MFL's Submit Lineup form/);
    assert.match(await mflForm(form, {...options, fetchImpl: page("Week 8 lineup SUBMITTED")}), /SUBMITTED/);
    await assert.rejects(mflForm(form, {...options, fetchImpl: page("<b>Error(s) submitting lineup: You must select 1 PK.</b>")}), /Error\(s\) submitting lineup: You must select 1 PK/);
    await assert.rejects(mflForm(form, {...options, fetchImpl: page("", 500)}), /HTTP 500/);
    // a page that neither says it worked nor gives an error: named by its title
    await assert.rejects(mflForm(form, {...options, fetchImpl: page("<title>Fantasy Football: A &amp; B Submit Lineup</title>")}), /form failed: MFL's answer, "Fantasy Football: A & B Submit Lineup", didn't confirm it$/);
    await assert.rejects(mflForm(form, {...options, fetchImpl: page("<title>MyFantasyLeague Home Page</title>")}), /Submit Lineup form failed: MFL sent its own home page instead/);
});

test("MFL's own home page in place of a league's is told apart", () => {
    assert.equal(mflHomePage("<title>Fantasy Football: FUAD Starting Lineup Details</title>"), null);
    assert.match(mflHomePage("<html><head>\n<title>MyFantasyLeague Home Page</title>"), /home page instead/);
});

// Team 0002 starts QB q1 and TE t1, with QB q2 on the bench; it asked for q2 if t1 is out, and
// submitted once before the pair's deadline (1000). The league starts 2: QB 0-2, TE 0-1.
const changeOf = async ({statuses, scores = [], saved = "q1,t1,", submissions = [{at: 500, starters: ["q1", "t1"]}]} = {}) => {
    const reads = [];
    const positions = {q1: "QB", q2: "QB", t1: "TE"};
    const result = await teamChange({
        team: "0002", week: 6, submissions, statuses: new Map(Object.entries(statuses)),
        pairs: [{starter: "t1", backup: "q2", at: 400, deadline: 1000}],
        positionOf: (id) => positions[id], rules: lineupRules({starters: {count: "2", position: [{name: "QB", limit: "0-2"}, {name: "TE", limit: "0-1"}]}}),
        kickoffOf: () => 1300, nameOf: (id) => id.toUpperCase()
    }, {lineupAt, weekLineup}, {
        saved: async () => (reads.push("saved"), [{id: "0002", starters: saved}]),
        lastWeek: async () => (reads.push("lastWeek"), []),
        scores: async (ids) => (reads.push(`scores ${ids}`), scores)
    });
    return {...result, reads};
};

test("a team's week: an inactive starter's backup goes in", async () => {
    const {flags, change, reads} = await changeOf({statuses: {t1: {status: "INA"}, q2: {status: "ACT"}}});
    assert.deepEqual(flags, []);
    assert.deepEqual(change, {lineup: ["q1", "q2"], submit: true, what: "Q2 started for T1, who was inactive"});
    assert.deepEqual(reads, ["saved", "lastWeek", "scores t1"]);
    // already in MFL's saved results: nothing to do
    assert.equal((await changeOf({statuses: {t1: {status: "INA"}, q2: {status: "ACT"}}, saved: "q1,q2,", submissions: [{at: 500, starters: ["q1", "t1"]}, {at: 2000, starters: ["q1", "q2"], commish: true}]})).change, null);
});

test("a team's week: an active starter, or one nflverse can't vouch for, keeps his place", async () => {
    assert.deepEqual(await changeOf({statuses: {t1: {status: "ACT"}, q2: {status: "ACT"}}}).then(({flags, change}) => [flags, change]), [[], null]);
    const missing = await changeOf({statuses: {q2: {status: "ACT"}}});
    assert.deepEqual([missing.flags, missing.change], [["T1's week 6 status on nflverse is missing, so his backup Q2 wasn't started"], null]);
    const unlisted = await changeOf({statuses: {t1: {status: "INA"}}});
    assert.deepEqual([unlisted.flags, unlisted.change], [["Q2, T1's backup, isn't in nflverse's week 6 rosters, so he wasn't started"], null]);
    // inactive on nflverse but scored: taken as active
    const scored = await changeOf({statuses: {t1: {status: "INA"}, q2: {status: "ACT"}}, scores: [{id: "t1", score: "4.5"}]});
    assert.deepEqual([scored.flags, scored.change], [["nflverse lists T1 as inactive, but he scored 4.5, so he's taken as active"], null]);
});

test("a team's week: with the job's mid-week swap the week's only lineup, its other pairs count by the lineup carried before it", async () => {
    const swapped = {at: 2000, starters: ["q1", "q2"], commish: true};
    const {change, flags, reads} = await changeOf({statuses: {t1: {status: "INA"}, q2: {status: "ACT"}}, saved: "q1,q2,", submissions: [swapped]});
    assert.deepEqual([change, flags], [null, []]);
    assert.ok(!reads.includes("lastWeek"));
    // the commissioner's own lineup, with no swap in it, says nothing of the one before
    assert.ok((await changeOf({statuses: {t1: {status: "ACT"}, q2: {status: "ACT"}}, saved: "q1,q2,", submissions: [swapped]})).reads.includes("lastWeek"));
});

test("a team's week: a pair that changes nothing says why, for the log", async () => {
    const active = await changeOf({statuses: {t1: {status: "ACT"}, q2: {status: "ACT"}}});
    assert.deepEqual([active.change, active.notes], [null, ["T1 was active, so Q2 wasn't started for him"]]);
    const both = await changeOf({statuses: {t1: {status: "INA"}, q2: {status: "INA"}}});
    assert.deepEqual([both.flags, both.change, both.notes], [[], null, ["T1 was inactive, but so was Q2, so he wasn't started for him"]]);
    // a backup on injured reserve isn't on the game-day roster either
    assert.deepEqual((await changeOf({statuses: {t1: {status: "INA"}, q2: {status: "RES"}}})).notes, ["T1 was inactive, but so was Q2, so he wasn't started for him"]);
    // a swap, or a starter taken as active from his score, is told elsewhere
    assert.deepEqual((await changeOf({statuses: {t1: {status: "INA"}, q2: {status: "ACT"}}})).notes, []);
    assert.deepEqual((await changeOf({statuses: {t1: {status: "INA"}, q2: {status: "ACT"}}, scores: [{id: "t1", score: "4.5"}]})).notes, []);
});

test("a team's week: a Lineup Details row it can't read stops the team, asking MFL nothing, as something broken, not the team's", async () => {
    const {flags, misread, change, reads} = await changeOf({statuses: {}, submissions: [{at: null, starters: ["q1", "t1"]}]});
    assert.deepEqual([flags, misread, change, reads], [[], "a lineup on MFL's Lineup Details couldn't be read", null, []]);
    assert.deepEqual((await changeOf({statuses: {}, submissions: [{at: null, starters: ["q1", "t1"]}]})).notes, []);
});

// Mid-week (now 5000): t1's and q2's games are over, w1's and w2's aren't. The team starts q1, t1, w1
// and r1 (QB 1-2, TE 0-1, WR 0-2, RB 1), and t1 was inactive.
let scoresRead = 0;
const earlyOf = async ({pairs = [["t1", "q2", 1000]], lineup = ["q1", "t1", "w1", "r1"], since = [], out = ["t1"], over = ["t1", "q2"], kickoffs = {}, submissions} = {}) => {
    const position = (id) => ({q: "QB", t: "TE", w: "WR", r: "RB"}[id[0]]);
    const {lineup: change = null} = await earlyChange({
        team: "0002", week: 6, submissions: submissions || [{at: 500, starters: lineup}, ...since],
        statuses: new Map(["q1", "q2", "q3", "t1", "w1", "w2", "w3", "w4", "r1"].map((id) => [id, {status: out.includes(id) ? "INA" : "ACT"}])),
        pairs: pairs.map(([starter, backup, deadline]) => ({starter, backup, at: 400, deadline})),
        positionOf: position, rules: lineupRules({starters: {count: "4", position: Object.entries({QB: "1-2", TE: "0-1", WR: "0-2", RB: "1"}).map(([name, limit]) => ({name, limit}))}}),
        kickoffOf: (id) => kickoffs[id] || (over.includes(id) ? 1300 : 6000), nameOf: (id) => id, over: (id) => over.includes(id), now: 5000
    }, {fits, lineupAt, weekLineup}, {
        saved: async () => [{id: "0002", starters: lineup.join(",")}],
        lastWeek: async () => [{id: "0002", starters: "q3,t1,w1,r1"}],
        scores: async () => (scoresRead++, [])
    }) || {};
    return change;
};

test("mid-week: a backup goes in once both games are over, the member's later changes elsewhere kept", async () => {
    assert.deepEqual(await earlyOf(), ["q1", "q2", "w1", "r1"]);
    assert.deepEqual(await earlyOf({since: [{at: 3000, starters: ["q1", "t1", "w2", "r1"]}]}), ["q1", "q2", "w2", "r1"]);
    // nothing submitted this week: the lineup MFL carried
    assert.deepEqual(await earlyOf({submissions: []}), ["q1", "q2", "w1", "r1"]);
    // and the week's first is the job's own swap: another pair still counts by the one carried, not last
    // week's result (q3 starting, q1 not)
    assert.deepEqual(await earlyOf({submissions: [{at: 3000, commish: true, starters: ["q1", "q2", "w1", "r1"]}], out: ["t1", "q1"], over: ["t1", "q2", "q1", "w2"],
        pairs: [["t1", "q2", 1000], ["q1", "w2", 1000]]}), ["w2", "q2", "w1", "r1"]);
    // done already, and done again when a later lineup undoes it
    const swapped = {at: 3000, commish: true, starters: ["q1", "q2", "w1", "r1"]};
    scoresRead = 0;
    assert.equal(await earlyOf({since: [swapped]}), null);
    assert.equal(scoresRead, 0);
    assert.deepEqual(await earlyOf({since: [swapped, {at: 4000, starters: ["q1", "t1", "w1", "r1"]}]}), ["q1", "q2", "w1", "r1"]);
});

test("mid-week: what isn't certain waits for the week's end", async () => {
    // the starter active, the backup inactive too, or a game still to come
    assert.equal(await earlyOf({out: []}), null);
    assert.equal(await earlyOf({out: ["t1", "q2"]}), null);
    assert.equal(await earlyOf({over: ["t1"]}), null);
    // a locked pair changed since is put back at the week's end
    assert.equal(await earlyOf({since: [{at: 3000, starters: ["q1", "w1", "w2", "r1"]}]}), null);
    // a lineup it can't read, or naming a player it can't place
    assert.equal(await earlyOf({since: [{at: null, starters: []}]}), null);
    assert.equal(await earlyOf({since: [{at: 3000, starters: ["q1", "t1", "w1", "r1"], unread: true}]}), null);
    assert.equal(await earlyOf({since: [{at: 3000, starters: ["q1", "t1", undefined, "r1"]}]}), null);
    // q3's place is certain, but whose it is isn't: q1's or, once w4 has played, q2's; alone it'd be a third QB
    assert.equal(await earlyOf({lineup: ["q1", "q2", "t1", "r1"], out: ["q1", "t1"], over: ["q1", "q2", "q3", "t1", "w3"], kickoffs: {q2: 1200},
        pairs: [["q2", "w4", 1000], ["q1", "w3", 1000], ["t1", "q3", 1000]]}), null);
    // the same backup for another starter, still to play: neither goes in (16.5.2)
    assert.equal(await earlyOf({pairs: [["t1", "q2", 1000], ["w1", "q2", 1000]]}), null);
    // another locked pair, whose starter played first, may take the last QB place; one who plays later can't
    const both = {pairs: [["t1", "q2", 1000], ["w1", "q3", 900]]};
    assert.equal(await earlyOf({...both, kickoffs: {w1: 1200}}), null);
    assert.deepEqual(await earlyOf(both), ["q1", "q2", "w1", "r1"]);
    // the same kickoff: the pair asked for first goes in first, as at the week's end
    const [first, second] = both.pairs;
    assert.equal(await earlyOf({pairs: [second, first], kickoffs: {w1: 1300}}), null);
    assert.deepEqual(await earlyOf({pairs: [first, second], kickoffs: {w1: 1300}}), ["q1", "q2", "w1", "r1"]);
    // the same backup, but in a pair not locked yet, which can't stand once his game has begun
    assert.deepEqual(await earlyOf({pairs: [["t1", "q2", 1000], ["w1", "q2", 5001]]}), ["q1", "q2", "w1", "r1"]);
});

test("the week a moment is in: the one whose games are still to come", async () => {
    const weeks = {1: [100, 300], 2: [700, 900], 3: [1300, 1500]};
    const weekOf = weekFinder(async (week) => weeks[week] || [], 3);
    assert.deepEqual(await Promise.all([50, 299, 300, 800, 1499, 1500].map(weekOf)), [1, 1, 2, 2, 3, null]);
});
