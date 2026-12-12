import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {MEASURE, STATS_DIRECTION, USAGE_URL, advancedTable, expectedPoints, readUsage, seasonFigures, statsColumns, statsPosition, teamLine, usageTable} from "../site/v2/ui/nfl-usage-model.js";
import {loadUsage} from "../site/v2/ui/nfl-usage.js";
import {statsSection} from "../site/v2/ui/nfl-usage-view.js";
import {readRules} from "../site/v2/ui/live-scoring.js";

const RULES = readRules(JSON.parse(readFileSync(new URL("./fixtures/rules.json", import.meta.url))).rules);

const teamWeek = (more = {}) => ({plays: 60, dropbacks: 36, snaps: 64, tgt: 32, ay: 300, car: 24, rzTgt: 4, rzCar: 4, ...more});
const file = (players, teams = {DAL: {weeks: {1: teamWeek(), 2: teamWeek({plays: 70, dropbacks: 49}), 4: teamWeek()}}, GB: {weeks: {3: teamWeek({snaps: 70, tgt: 40, car: 20})}}}) => ({
    source: "nflverse, ffverse", season: 2026, teams, players
});
const receiver = {
    weeks: [
        {week: 1, team: "DAL", snaps: 60, tgt: 8, ay: 100, rzTgt: 2, deep: 1, ezTgt: 1, exp: {rec: 5.2, recYds: 61.4, recTd: 0.4}},
        {week: 2, team: "DAL", snaps: 32, tgt: 0}
    ],
    depth: "WR1",
    advanced: {
        2026: {separation: [2.96, 28, 68], yacOverExpected: [1.234], contested: [22.4], drop: [2, 14, 71], tds: [10.46, 10], yards: [1281.6, 1335]},
        2025: {separation: [2.8, 43, 85], yacOverExpected: [-0.4, 60, 85]}
    }
};

test("the hub's file is read whole: a player or team not as the job writes it is refused, not shown as no stats", () => {
    const read = readUsage(file({1: receiver, 2: {weeks: [{week: "1"}]}, 3: {weeks: [], advanced: {2026: {racr: "0.8"}}}}));
    assert.equal(read.season, 2026);
    assert.equal(read.lastWeek, 4);
    assert.deepEqual([...read.players.keys()], ["1"]);
    assert.equal(read.teams.get("DAL").get(2).plays, 70);
    assert.equal(readUsage(file({2: {weeks: [{week: "1"}]}})), null);
    assert.equal(readUsage(file({1: receiver}, {DAL: {weeks: {1: {plays: 60}}}})), null);
    assert.equal(readUsage({...file({1: receiver}), season: "2026"}), null);
    assert.equal(readUsage(null), null);
    assert.equal(readUsage([]), null);
});

test("a week's shares are his counts over his team's that week, and the season's his totals over theirs", () => {
    const read = readUsage(file({1: receiver}));
    const table = usageTable(read.players.get("1"), read, "WR");
    assert.deepEqual(table.weeks, [1, 2, 3, 4]);
    const row = (label) => table.rows.find((each) => each.label === label);
    assert.deepEqual(table.rows.map((each) => each.label), ["Snap %", "Targets · share", "Air yards share", "WOPR", "aDOT", "Deep targets", "RZ targets · share", "End-zone targets"]);
    // weeks 3 and 4 not played; his season is weeks 1 and 2 of Dallas's (128 snaps, 64 targets, 600 air yards)
    assert.deepEqual(row("Snap %").cells, ["94%", "50%", null, null]);
    assert.equal(row("Snap %").season, "72%");
    assert.deepEqual(row("Targets · share").cells, ["8 · 25%", "0 · 0%", null, null]);
    assert.equal(row("Targets · share").season, "8 · 13%");
    assert.equal(row("Air yards share").season, "17%");
    // 1.5 × 0.25 + 0.7 × 100/300
    assert.equal(row("WOPR").cells[0], "0.61");
    // no targets: no aDOT that week
    assert.deepEqual(row("aDOT").cells.slice(0, 2), ["12.5", "—"]);
    assert.equal(row("aDOT").season, "12.5");
    assert.equal(row("RZ targets · share").season, "2 · 25%");
    assert.equal(row("End-zone targets").season, "1");
});

test("a traded player's shares are of the team he was on each week", () => {
    const traded = {weeks: [{week: 1, team: "DAL", snaps: 64, car: 12, rzCar: 2, thirdDown: 3}, {week: 3, team: "GB", snaps: 35, car: 10, rzTgt: 1, glCar: 1}]};
    const read = readUsage(file({1: traded}));
    const table = usageTable(read.players.get("1"), read, "RB");
    const row = (label) => table.rows.find((each) => each.label === label);
    assert.deepEqual(table.rows.map((each) => each.label), ["Snap %", "Carries · share", "Targets · share", "RZ touches · share", "Goal-line carries", "3rd-down touches"]);
    assert.deepEqual(row("Carries · share").cells, ["12 · 50%", null, "10 · 50%", null]);
    assert.equal(row("Carries · share").season, "22 · 50%");
    // 99 of 134 snaps
    assert.equal(row("Snap %").season, "74%");
    // 3 of the 16 red-zone targets and carries
    assert.equal(row("RZ touches · share").season, "3 · 19%");
    assert.equal(row("Goal-line carries").season, "1");
    assert.equal(row("3rd-down touches").season, "3");
    // his latest team, in MFL's code: 70 plays, 36 dropbacks
    assert.deepEqual(teamLine(read.players.get("1"), read), {depth: null, team: "GBP", plays: "60.0", passRate: "60%"});
});

test("a QB's rows; no stats for a kicker or a defense, nor a Usage view for a player with no weeks", () => {
    const qb = {weeks: [{week: 1, team: "DAL", snaps: 64, att: 30, rzAtt: 4, car: 6, rzCar: 1}]};
    const read = readUsage(file({1: qb, 2: {weeks: [], advanced: {2025: {separation: [2.8]}}}}));
    const table = usageTable(read.players.get("1"), read, "QB");
    assert.deepEqual(table.rows.map((each) => [each.label, each.season]), [["Snap %", "100%"], ["Pass att", "30"], ["Carries · share", "6 · 25%"], ["RZ pass att", "4"], ["RZ carries", "1"]]);
    assert.ok(!statsPosition("PK") && !statsPosition("Def") && statsPosition("TE"));
    assert.equal(usageTable(read.players.get("1"), read, "PK"), null);
    assert.equal(usageTable(read.players.get("2"), read, "WR"), null);
    assert.deepEqual(teamLine(read.players.get("2"), read), {depth: null, team: null});
});

test("Advanced shows this season beside last, a place under each ranked figure, and a row only where he has one", () => {
    const read = readUsage(file({1: receiver}));
    const table = advancedTable(read.players.get("1"), 2026, "WR");
    assert.deepEqual(table.years, [2026, 2025]);
    assert.deepEqual(table.rows, [
        {label: "Separation", cells: [{text: "3.0", rank: [28, 68]}, {text: "2.8", rank: [43, 85]}]},
        {label: "YAC over expected", cells: [{text: "+1.2", rank: null}, {text: "-0.4", rank: [60, 85]}]},
        {label: "Drop %", cells: [{text: "2.0%", rank: [14, 71]}, null]},
        {label: "Contested target %", cells: [{text: "22%", rank: null}, null]},
        {label: "Exp TDs / TDs", cells: [{text: "10.5 / 10", rank: null}, null]},
        {label: "Exp yards / yards", cells: [{text: "1282 / 1335", rank: null}, null]}
    ]);
    assert.equal(advancedTable({weeks: []}, 2026, "WR"), null);
    assert.equal(advancedTable({weeks: [], advanced: {2026: {epa: [0.1]}}}, 2026, "WR"), null);
});

test("a week's expected stats are scored by the league's rules, as its points are", () => {
    // a receiver's yards 0.1 each, 6 a TD; 0.5 a catch for a WR, 1 for a TE
    const catches = {rec: 5.2, recYds: 61.4, recTd: 0.4};
    assert.equal(expectedPoints(catches, "WR", RULES).toFixed(2), (5.2 * 0.5 + 6.14 + 2.4).toFixed(2));
    assert.equal(expectedPoints(catches, "TE", RULES).toFixed(2), (5.2 + 6.14 + 2.4).toFixed(2));
    // a QB's passing yards a whole point per full 30, 4.5 a TD, -1 an interception
    assert.equal(expectedPoints({passYds: 254.3, passTd: 1.6, int: 0.8, rushYds: 20}, "QB", RULES).toFixed(2), (8 + 7.2 - 0.8 + 2).toFixed(2));
});

test("the section is drawn with only the views a player has", () => {
    const read = readUsage(file({1: receiver}));
    const player = read.players.get("1");
    const both = statsSection({season: 2026, line: teamLine(player, read), usage: usageTable(player, read, "WR"), advanced: advancedTable(player, 2026, "WR")});
    assert.match(both, /<strong>WR1<\/strong> on the depth chart · DAL 63\.3 plays a game, 64% passes/);
    assert.match(both, /data-stats-show="advanced"/);
    assert.match(both, /data-stats-view="advanced" hidden/);
    const advancedOnly = statsSection({season: 2026, line: {depth: null, team: null}, usage: null, advanced: advancedTable(player, 2026, "WR")});
    assert.doesNotMatch(advancedOnly, /data-stats-show|on the depth chart/);
    assert.doesNotMatch(advancedOnly, /data-stats-view="advanced" hidden/);
    assert.equal(statsSection({season: 2026, line: {}, usage: null, advanced: null}), "");
});

test("the file is read once a page: one unreachable is no stats and asked for again, one read is kept", async () => {
    const quiet = ["warn", "error"].map((level) => [level, console[level]]);
    console.warn = () => {};
    console.error = () => {};
    try {
        const asked = [];
        const answer = (response) => async (url) => {
            asked.push(url);
            if (response instanceof Error) {
                throw response;
            }
            return response;
        };
        assert.equal(await loadUsage(answer(new TypeError("fetch failed"))), null);
        // a failure is asked again; one that's read isn't
        const read = await loadUsage(answer(new Response(JSON.stringify(file({1: receiver})))));
        assert.equal(read.players.size, 1);
        assert.equal(await loadUsage(answer(new Response("", {status: 404}))), read);
        assert.deepEqual(asked, [USAGE_URL, USAGE_URL]);
    } finally {
        quiet.forEach(([level, fn]) => {
            console[level] = fn;
        });
    }
});

test("Players' Stats: the season's figures as numbers, shares over his teams' weeks, expected points summed", () => {
    const read = readUsage(file({1: receiver}));
    const {figures, below} = seasonFigures(read.players.get("1"), read, "WR", RULES);
    // 8 of DAL's 64 targets in weeks 1 and 2; 92 of 128 snaps
    assert.equal(figures.tgt, 8);
    assert.equal(figures.tgtShare, 12.5);
    assert.equal(figures.snap, 92 / 128 * 100);
    assert.equal(figures.adot, 12.5);
    assert.equal(figures.separation, 2.96);
    assert.equal(figures.expTds, 10.46);
    assert.equal(figures.tds, 10);
    assert.equal(figures.racr, null);
    assert.equal(figures.expPts.toFixed(1), expectedPoints(receiver.weeks[0].exp, "WR", RULES).toFixed(1));
    // ranked on neither RACR nor EPA per target: under the catch minimum, though ranked on separation
    assert.ok(below.has("separation") && below.has("brokenTackles"));
    const ranked = readUsage(file({1: {...receiver, advanced: {2026: {...receiver.advanced[2026], targetEpa: [0.2, 9, 70]}}}}));
    assert.ok(!seasonFigures(ranked.players.get("1"), ranked, "WR", RULES).below.has("separation"));
    // without the scoring rules, no expected points
    assert.equal(seasonFigures(read.players.get("1"), read, "WR", null).figures.expPts, null);
});

test("Players' Stats dims a figure by the hub's own minimum for it", async () => {
    const {MEASURES} = await import("../jobs/nfl-usage.mjs");
    // the QB's aDOT the hub's adot, as the usage aDOT is a receiver's
    const hub = Object.fromEntries(Object.entries(MEASURES).filter(([stat]) => stat !== "brokenTackles").map(([stat, measure]) => [stat === "adot" ? "passAdot" : stat, measure]));
    assert.deepEqual(MEASURE, hub);
    assert.equal(MEASURES.brokenTackles, "rush");
});

test("Players' Stats columns: a position's usage and advanced figures, or the usage every position has", () => {
    const wr = statsColumns(["WR"]);
    assert.equal(wr.set, "WR");
    assert.deepEqual(wr.advanced.map(({key}) => key).slice(-4), ["expTds", "tds", "expYards", "yards"]);
    assert.equal(statsColumns(["TE"]).usage.length, wr.usage.length);
    for (const positions of [[], ["WR", "RB"], ["PK"]]) {
        const all = statsColumns(positions);
        assert.equal(all.set, "All");
        assert.equal(all.advanced.length, 0);
    }
    assert.equal(wr.usage.find(({key}) => key === "tgtShare").format(36.4), "36%");
    assert.equal(wr.usage.find(({key}) => key === "tgtShare").format(null), "—");
    // fewer drops is better: lowest first
    assert.equal(STATS_DIRECTION.drop, 1);
    assert.equal(STATS_DIRECTION.racr, -1);
});
