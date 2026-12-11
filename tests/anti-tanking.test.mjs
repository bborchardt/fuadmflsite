// The daily job's anti-tanking check (jobs/anti-tanking.mjs): a week's losing teams' starters on bye, or
// out after being on the injury report the day before their game, or out with no designation on the
// one kept (or none kept), as items for the commissioner.

import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {loadLib} from "../jobs/chore-context.mjs";
import {run} from "../jobs/anti-tanking.mjs";

const lib = await loadLib(new URL("..", import.meta.url).pathname, "v2");
const at = (iso) => Date.parse(iso) / 1000;

// week 14: Thursday's game in the league's zone the 10th, two on Sunday the 13th, Monday's the 14th;
// ATL on bye. Any other week a Thursday game, from week 1's of September 10.
const WEEK_14 = [
    {kickoff: at("2026-12-11T01:15:00Z"), team: [{id: "SEA"}, {id: "ARI"}]},
    {kickoff: at("2026-12-13T18:00:00Z"), team: [{id: "DEN"}, {id: "BUF"}]},
    {kickoff: at("2026-12-13T21:25:00Z"), team: [{id: "MIA"}, {id: "DAL"}]},
    {kickoff: at("2026-12-15T01:15:00Z"), team: [{id: "NYJ"}, {id: "CLE"}]}
];
const TEAMS = ["SEA", "ARI", "DEN", "BUF", "MIA", "DAL", "NYJ", "CLE", "ATL", "TEN"];
const schedule = (week) => (week === 14 ? WEEK_14 : [{kickoff: at("2026-09-10T18:00:00Z") + (week - 1) * 7 * 86400, team: TEAMS.map((id) => ({id}))}])
    .map((game) => ({kickoff: String(game.kickoff), team: game.team}));

const PLAYERS = [
    ["10", "Rice, Rashee", "WR", "DEN"], ["11", "One, Backup", "WR", "BUF"], ["12", "Two, Backup", "WR", "MIA"], ["13", "Three, Backup", "WR", "ATL"],
    ["14", "Hurt, Stash", "WR", "DEN"], ["20", "Ryan, Matt", "QB", "ATL"], ["21", "Bye, Winner", "QB", "ATL"], ["30", "Late, Scratch", "RB", "SEA"],
    ["40", "Played, Through", "TE", "BUF"], ["50", "Broncos, Denver", "Def", "DEN"], ["60", "Sanders, Jason", "PK", "MIA"], ["70", "Monday, Out", "RB", "NYJ"],
    ["80", "Reserve, Ian", "WR", "CLE"], ["81", "Waived, Will", "TE", "NYJ"]
];
const playerNames = new Map(PLAYERS.map(([id, name, position, team]) => [id, {id, name, position, team}]));
// nflverse's game-day statuses: each team with a game has its inactive list; 60 has no row
// 80 on injured reserve and 81 released, whom no injury report lists
const STATUS = {10: "INA", 11: "ACT", 12: "INA", 30: "INA", 40: "ACT", 70: "INA", 80: "RES", 81: "CUT"};
// a team on bye has no rows that week: ATL's players are known by week 13's
const BYE_WEEK = {13: "ATL", 20: "ATL", 21: "ATL"};
const nflverse = async () => ({
    rosters: [
        ...Object.entries(STATUS).map(([id, status]) => ({week: "14", team: playerNames.get(id).team, status, gsis_id: `g${id}`})),
        ...Object.entries(BYE_WEEK).map(([id, team]) => ({week: "13", team, status: "ACT", gsis_id: `g${id}`})),
        ...["SEA", "ARI", "DEN", "BUF", "MIA", "DAL", "NYJ", "CLE"].map((team) => ({week: "14", team, status: "INA", gsis_id: `x${team}`}))
    ],
    ids: [...Object.keys(STATUS), ...Object.keys(BYE_WEEK)].map((id) => ({mfl_id: id, gsis_id: `g${id}`}))
});

const RESULTS = {matchup: [
    {franchise: [{id: "0001", result: "L", score: "98.20", starters: "10,20,30,40,50,60,"}, {id: "0002", result: "W", score: "110.40", starters: "21,"}]},
    {franchise: [{id: "0003", result: "L", score: "90", starters: "70,80,81,"}, {id: "0004", result: "W", score: "120", starters: ""}]}
]};
const ROSTERS = {franchise: [
    {id: "0001", player: ["10", "11", "12", "13", "20", "30", "40", "50", "60"].map((id) => ({id, status: "ROSTER"})).concat({id: "14", status: "INJURED_RESERVE"})},
    {id: "0003", player: ["70", "80", "81"].map((id) => ({id, status: "ROSTER"}))}
]};

// the reports kept: the first on Monday the 7th; Wednesday's, before Thursday's game, without 30;
// Saturday's two, of which the later counts; none Sunday, before Monday's game
const REPORTS = {
    "2026-12-07-0700": {taken: "2026-12-07T13:00:00Z", injury: [{id: "10", status: "Questionable"}]},
    "2026-12-09-0700": {taken: "2026-12-09T13:00:00Z", injury: [{id: "40", status: "Questionable"}]},
    "2026-12-12-0700": {taken: "2026-12-12T13:00:00Z", injury: [{id: "10", status: "Questionable"}]},
    "2026-12-12-1800": {taken: "2026-12-13T00:00:00Z", injury: [{id: "10", status: "Out"}, {id: "12", status: "Out"}, {id: "40", status: "Questionable"}]}
};

function setup(reports = REPORTS) {
    const dataDir = mkdtempSync(join(tmpdir(), "anti-tanking-"));
    mkdirSync(join(dataDir, "injuries", "2026"), {recursive: true});
    for (const [name, report] of Object.entries(reports)) {
        writeFileSync(join(dataDir, "injuries", "2026", `${name}.json`), JSON.stringify(report));
    }
    return dataDir;
}

function context(dataDir, now, {dryRun = false, apply = {}, answers = {}} = {}) {
    const said = {items: [], log: [], choreLog: [], asked: [], attention: []};
    const ctx = {
        lib, dryRun, apply, backupsOff: !apply.backups, now: new Date(now), season: 2026, host: "https://www44.myfantasyleague.com", leagueId: "48571", dataDir, dataIsThisLeagues: true,
        log: (line) => said.log.push(line), choreLog: (line) => said.choreLog.push(line), warning: (line) => said.log.push(line),
        forCommissioner: (text, key) => said.items.push({text, key}),
        needsAttention: (text) => said.attention.push(text),
        fetchFrom: async (base, type, params) => {
            said.asked.push(`${type} ${params.W || ""}`);
            return ({weeklyResults: () => RESULTS, rosters: () => ROSTERS, ...answers})[type]();
        },
        nflSchedule: async (week) => {
            said.asked.push(`nflSchedule ${week}`);
            return answers.nflSchedule ? answers.nflSchedule(week) : schedule(week);
        }
    };
    return {ctx, said};
}

const built = {weeks: {playoffsStart: 15, championship: 17}, seasonOver: false,
    franchises: new Map([["0001", "Alpha"], ["0002", "Beta"], ["0003", "Gamma"], ["0004", "Delta"]].map(([franchiseId, teamName]) => [franchiseId, {franchiseId, teamName}]))};
const INJURED = "who was on the injury report the day before the game and didn't play";

test("a week's losses with a starter on bye, or out after being on the report the day before his game, or out with none seen, are the commissioner's", async () => {
    const dataDir = setup();
    const {ctx, said} = context(dataDir, "2026-12-16T12:00:00Z");
    assert.equal(await run(ctx, {playerNames, built}, Infinity, {nflverse}), true);
    assert.deepEqual(said.items.map((item) => item.text), [
        "Anti-tanking, week 14: Alpha lost 98.2–110.4. Rashee Rice was Out on the day-before report (Sat Dec 12, kept 6:00pm CT) and didn't play. "
            + "Backups at WR: Backup One (not on the report), Backup Two (Out), Backup Three (on bye). If the loss doesn't count, post as Commissioner in the Tanking topic: "
            + `Week 14: Alpha started Rashee Rice, ${INJURED}.`,
        "Anti-tanking, week 14: Alpha lost 98.2–110.4. Matt Ryan was on bye. If the loss doesn't count, post as Commissioner in the Tanking topic: "
            + "Week 14: Alpha started Matt Ryan, who was on bye.",
        // clear on the report kept the day before, which may have come before that day's final one
        "Anti-tanking, week 14: Alpha lost 98.2–110.4. Scratch Late didn't play and wasn't on the day-before report (Wed Dec 9, kept 7:00am CT): "
            + "check whether he was on that day's final report. Backups at RB: none. "
            + `If he was on it and the loss doesn't count, post as Commissioner in the Tanking topic: Week 14: Alpha started Scratch Late, ${INJURED}.`,
        "Anti-tanking, week 14: Gamma lost 90–120. Out Monday didn't play, and no injury report was kept the day before his game: check whether he was on the final report. "
            + `Backups at RB: none. If he was on it and the loss doesn't count, post as Commissioner in the Tanking topic: Week 14: Gamma started Out Monday, ${INJURED}.`,
        // off his team's game-day roster, which no injury report lists: why, from nflverse
        "Anti-tanking, week 14: Gamma lost 90–120. Ian Reserve was on the NFL's reserve list that week (injured reserve or the like) and didn't play. Backups at WR: none. "
            + "If the loss doesn't count, post as Commissioner in the Tanking topic: Week 14: Gamma started Ian Reserve, who was on a reserve list and didn't play.",
        "Anti-tanking, week 14: Gamma lost 90–120. Will Waived had been released by NYJ and didn't play. Backups at TE: none. "
            + "If the loss doesn't count, post as Commissioner in the Tanking topic: Week 14: Gamma started Will Waived, who had been released and didn't play."
    ]);
    assert.deepEqual(said.items.map((item) => item.key), ["Anti-tanking: week 14 0001 10", "Anti-tanking: week 14 0001 20", "Anti-tanking: week 14 0001 30", "Anti-tanking: week 14 0003 70", "Anti-tanking: week 14 0003 80", "Anti-tanking: week 14 0003 81"]);
    // played, a defense, or a winner's: nothing. What can't be told is logged
    assert.deepEqual(said.choreLog, [
        "Anti-tanking: week 14: Alpha's Jason Sanders: his NFL team that week isn't known, so it wasn't checked.",
        "Anti-tanking: checked week 14: 6 for the commissioner."
    ]);
    // weeks before the first report kept weren't checked
    const record = JSON.parse(readFileSync(join(dataDir, "anti-tanking.json"), "utf8"))[2026];
    assert.deepEqual(record.checked, [14]);
    assert.equal(record.items.length, 6);

    // the next run checks nothing again, and the items stand for a week
    const again = context(dataDir, "2026-12-17T12:00:00Z");
    assert.equal(await run(again.ctx, {playerNames, built}, Infinity, {nflverse}), false);
    assert.equal(again.said.items.length, 6);
    // the regular season's last week checked, MFL isn't asked again
    assert.deepEqual(again.said.asked, []);
    const later = context(dataDir, "2026-12-24T12:00:00Z");
    await run(later.ctx, {playerNames, built}, Infinity, {nflverse});
    assert.deepEqual(later.said.items, []);
});

test("a week waits for its games, its backup starters and nflverse; a dry run writes nothing", async () => {
    const during = context(setup(), "2026-12-14T12:00:00Z");
    assert.equal(await run(during.ctx, {playerNames, built}, Infinity, {nflverse}), false);
    // Monday's game still to come
    assert.deepEqual(during.said.items, []);
    assert.ok(!during.said.asked.includes("weeklyResults 14"));
    // the week over, but not by the game's hours
    const justOver = context(setup(), "2026-12-15T03:00:00Z");
    assert.equal(await run(justOver.ctx, {playerNames, built}, Infinity, {nflverse}), false);
    assert.ok(justOver.said.log.includes("Anti-tanking: week 14's games aren't over yet."), justOver.said.log.join("\n"));

    const backups = context(setup(), "2026-12-16T12:00:00Z");
    assert.equal(await run(backups.ctx, {playerNames, built}, 14, {nflverse}), false);
    assert.ok(backups.said.log.includes("Anti-tanking: week 14 waits for its backup starters."));

    const partial = async () => ({...await nflverse(), rosters: (await nflverse()).rosters.filter((row) => row.team !== "CLE")});
    const waiting = context(setup(), "2026-12-16T12:00:00Z");
    assert.equal(await run(waiting.ctx, {playerNames, built}, Infinity, {nflverse: partial}), false);
    assert.ok(waiting.said.log.includes("Anti-tanking: nflverse doesn't have week 14's inactive players for CLE yet; the week waits."), waiting.said.log.join("\n"));

    const dataDir = setup();
    const dry = context(dataDir, "2026-12-16T12:00:00Z", {dryRun: true});
    assert.equal(await run(dry.ctx, {playerNames, built}, Infinity, {nflverse}), false);
    assert.equal(dry.said.items.length, 6);
    assert.equal(existsSync(join(dataDir, "anti-tanking.json")), false);
});

test("no report kept, the rule off, or an all-play draft: nothing is checked", async () => {
    const none = context(setup({}), "2026-12-16T12:00:00Z");
    assert.equal(await run(none.ctx, {playerNames, built}, Infinity, {nflverse}), false);
    assert.deepEqual(none.said.items, []);
    const {withSettings} = await import("./fixtures/settings.mjs");
    for (const changes of [{antiTanking: false}, {draftOrder: "allPlayThenPlayoffFinish"}]) {
        const off = context(setup(), "2026-12-16T12:00:00Z");
        await withSettings(changes, () => run(off.ctx, {playerNames, built}, Infinity, {nflverse}));
        assert.deepEqual([off.said.items, off.said.asked], [[], []]);
    }
});

test("nflverse unreachable: the check stops, flagged as the chore's failure, and the week is left for the next run", async () => {
    const dataDir = setup();
    const {ctx} = context(dataDir, "2026-12-16T12:00:00Z");
    const down = async () => {
        throw new Error("Couldn't load https://github.com/nflverse/…: fetch failed");
    };
    await assert.rejects(run(ctx, {playerNames, built}, Infinity, {nflverse: down}), /fetch failed/);
    assert.equal(existsSync(join(dataDir, "anti-tanking.json")), false);
});

test("a starter's team is nflverse's that week, not MFL's today: one traded since isn't on his new team's bye, one it has no rows for isn't checked", async () => {
    // Matt Ryan was DEN's through week 13, ATL's (on bye in week 14) only since
    const traded = async () => {
        const files = await nflverse();
        return {...files, rosters: files.rosters.map((row) => (row.gsis_id === "g20" ? {...row, team: "DEN"} : row))};
    };
    // released by one team and signed by another the same week: the game-day row counts, whichever comes first
    const resigned = async () => {
        const files = await nflverse();
        return {...files, rosters: [...files.rosters, {week: "14", team: "CLE", status: "CUT", gsis_id: "g40"}]};
    };
    const both = context(setup(), "2026-12-16T12:00:00Z");
    await run(both.ctx, {playerNames, built}, Infinity, {nflverse: resigned});
    assert.equal(both.said.items.length, 6);
    const moved = context(setup(), "2026-12-16T12:00:00Z");
    await run(moved.ctx, {playerNames, built}, Infinity, {nflverse: traded});
    assert.equal(moved.said.items.length, 5);
    assert.ok(moved.said.choreLog.includes("Anti-tanking: week 14: Alpha's Matt Ryan: nflverse has no week 14 status for him, so it wasn't checked."), moved.said.choreLog.join("\n"));
    const unknown = async () => {
        const files = await nflverse();
        return {...files, rosters: files.rosters.filter((row) => row.gsis_id !== "g20")};
    };
    const none = context(setup(), "2026-12-16T12:00:00Z");
    await run(none.ctx, {playerNames, built}, Infinity, {nflverse: unknown});
    assert.ok(none.said.choreLog.includes("Anti-tanking: week 14: Alpha's Matt Ryan: his NFL team that week isn't known, so it wasn't checked."), none.said.choreLog.join("\n"));

    const noResults = context(setup(), "2026-12-16T12:00:00Z", {answers: {weeklyResults: () => ({})}});
    await assert.rejects(run(noResults.ctx, {playerNames, built}, Infinity, {nflverse}), /week 14 results have no matchups/);
});

test("items found before stay on the issue when a later check fails", async () => {
    const dataDir = setup();
    const found = [{key: "Anti-tanking: week 13 0001 10", text: "Week 13's", week: 13, at: "2026-12-15T12:00:00Z"}];
    writeFileSync(join(dataDir, "anti-tanking.json"), JSON.stringify({2026: {checked: [13], items: found}}));
    const {ctx, said} = context(dataDir, "2026-12-16T12:00:00Z");
    await run(ctx, {playerNames, built}, Infinity, {nflverse: async () => {
        throw new Error("fetch failed");
    }});
    assert.deepEqual(said.attention, ["Anti-tanking: fetch failed"]);
    assert.deepEqual(said.items, [{text: "Week 13's", key: "Anti-tanking: week 13 0001 10"}]);
});

test("with the backups going in, a week waits for their record, even on a run the chore didn't (not logged in)", async () => {
    const dataDir = setup();
    const apply = {backups: true};
    writeFileSync(join(dataDir, "backup-starters.json"), JSON.stringify({2026: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]}));
    const waiting = context(dataDir, "2026-12-16T12:00:00Z", {apply});
    assert.equal(await run(waiting.ctx, {playerNames, built}, Infinity, {nflverse}), false);
    assert.ok(waiting.said.log.includes("Anti-tanking: week 14 waits for its backup starters."));
    writeFileSync(join(dataDir, "backup-starters.json"), JSON.stringify({2026: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]}));
    const settled = context(dataDir, "2026-12-16T12:00:00Z", {apply});
    assert.equal(await run(settled.ctx, {playerNames, built}, Infinity, {nflverse}), true);
});

test("the first week checked has no game before the day after the first report kept", async () => {
    // first kept on Friday of week 14, after Thursday's game: week 14 isn't checked, and week 15 is the playoffs'
    const dataDir = setup({"2026-12-11-0700": {...REPORTS["2026-12-12-1800"], taken: "2026-12-11T13:00:00Z"}, "2026-12-12-1800": REPORTS["2026-12-12-1800"]});
    const late = context(dataDir, "2026-12-16T12:00:00Z");
    // recorded, so the next run asks MFL nothing
    assert.equal(await run(late.ctx, {playerNames, built}, Infinity, {nflverse}), true);
    assert.deepEqual(late.said.items, []);
    assert.ok(!late.said.asked.includes("weeklyResults 14"));
    assert.deepEqual(JSON.parse(readFileSync(join(dataDir, "anti-tanking.json"), "utf8"))[2026], {from: 15, checked: [], items: []});
    const next = context(dataDir, "2026-12-17T12:00:00Z");
    assert.equal(await run(next.ctx, {playerNames, built}, Infinity, {nflverse}), false);
    assert.deepEqual(next.said.asked, []);
});

test("a game nflverse never lists inactives for holds its week four days, then the rest is checked without its teams", async () => {
    const cancelled = async () => {
        const files = await nflverse();
        return {...files, rosters: files.rosters.filter((row) => !["NYJ", "CLE"].includes(row.team))};
    };
    const soon = context(setup(), "2026-12-16T12:00:00Z");
    assert.equal(await run(soon.ctx, {playerNames, built}, Infinity, {nflverse: cancelled}), false);
    assert.ok(soon.said.log.includes("Anti-tanking: nflverse doesn't have week 14's inactive players for NYJ, CLE yet; the week waits."), soon.said.log.join("\n"));
    const later = context(setup(), "2026-12-21T12:00:00Z");
    assert.equal(await run(later.ctx, {playerNames, built}, Infinity, {nflverse: cancelled}), true);
    assert.equal(later.said.items.length, 3);
    assert.ok(later.said.log.includes("Anti-tanking: nflverse has no week 14 inactive players for NYJ, CLE, 6 days after its games; their starters weren't checked."), later.said.log.join("\n"));
    assert.ok(later.said.choreLog.includes("Anti-tanking: week 14: Gamma's Out Monday: his NFL team that week isn't known, so it wasn't checked."), later.said.choreLog.join("\n"));
});

test("a week checked before a later one fails is listed and kept, and the failure reported", async () => {
    // a report kept before week 13, so it's ready too; week 14's rosters fail
    const dataDir = setup({"2026-12-01-1800": {...REPORTS["2026-12-12-1800"], taken: "2026-12-02T00:00:00Z"}, ...REPORTS});
    const {ctx, said} = context(dataDir, "2026-12-16T12:00:00Z", {answers: {rosters: () => {
        if (said.asked.filter((each) => each.startsWith("rosters")).length > 1) {
            throw new Error("rosters failed");
        }
        return ROSTERS;
    }}});
    assert.equal(await run(ctx, {playerNames, built}, Infinity, {nflverse}), true);
    assert.deepEqual(said.attention, ["Anti-tanking: rosters failed"]);
    assert.deepEqual(JSON.parse(readFileSync(join(dataDir, "anti-tanking.json"), "utf8"))[2026].checked, [13]);
});
