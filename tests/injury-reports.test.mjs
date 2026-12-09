// Each day's NFL injury report, kept by the daily job for the anti-tanking rule (jobs/injury-reports.mjs).

import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync, mkdtempSync, readFileSync, rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {BEFORE_WEEK_1_DAYS, keptReport, leagueStamp, reportPath, run} from "../jobs/injury-reports.mjs";
import {asArray} from "../site/v2/lib/mfl.js";
import {MIN_INJURY_REPORT} from "../site/v2/lib/league.js";

const TIME_ZONE = "America/Chicago";
// Saturday 5 Dec 2026, 10:32 a.m. CT
const NOW = new Date("2026-12-05T16:32:00Z");
const WEEK_1 = new Date("2026-09-11T00:20:00Z");

const REPORT = {
    timestamp: "1796500000",
    injury: [
        {id: "16617", status: "Questionable", details: "Hamstring", exp_return: "Dec 13, 2026"},
        ...Array.from({length: MIN_INJURY_REPORT}, (_, i) => ({id: String(100 + i), status: "Out", details: "Knee"}))
    ]
};

function withData(work) {
    const dataDir = mkdtempSync(join(tmpdir(), "fuad-injuries-"));
    return Promise.resolve().then(() => work(dataDir)).finally(() => rmSync(dataDir, {recursive: true, force: true}));
}

function context(dataDir, more = {}) {
    const logged = [];
    const warned = [];
    return {
        logged, warned,
        ctx: {lib: {mfl: {asArray}, league: {MIN_INJURY_REPORT}, zone: {TIME_ZONE}, settings: {default: {antiTanking: true}}}, dryRun: false, now: NOW, season: 2026, dataDir,
            dataIsThisLeagues: true, log: (line) => logged.push(line), warning: (line) => warned.push(line), ...more}
    };
}

const state = (built = {}, injuries = REPORT) => ({built: {started: true, week1Kickoff: WEEK_1, tankingOver: false, seasonOver: false, ...built}, injuries});

test("a report is stamped with the league's time: a run after midnight UTC is still the evening before in Central time", () => {
    assert.equal(leagueStamp(new Date("2026-12-06T04:30:00Z"), TIME_ZONE), "2026-12-05-2230");
    assert.equal(leagueStamp(new Date("2026-12-06T06:05:00Z"), TIME_ZONE), "2026-12-06-0005");
    assert.equal(reportPath(2026, "2026-12-05-2230"), join("injuries", "2026", "2026-12-05-2230.json"));
});

test("the report keeps each player's status and details, a player a line, in id order", () => {
    const text = keptReport({timestamp: "17", injury: [{id: "20", status: "Out", details: "Ankle", exp_return: "x"}, {id: "3", status: "IR"}]}, NOW, asArray);
    assert.equal(text, `{"taken":"2026-12-05T16:32:00.000Z","timestamp":"17","injury":[\n{"id":"3","status":"IR"},\n{"id":"20","status":"Out","details":"Ankle"}\n]}\n`);
    assert.deepEqual(JSON.parse(text).injury.map((injury) => injury.id), ["3", "20"]);
});

test("each run in the regular season keeps its own report, an earlier run's the same day kept too", () => withData(async (dataDir) => {
    const {ctx, logged} = context(dataDir);
    assert.equal(run(ctx, state()), true);
    const file = join(dataDir, "injuries", "2026", "2026-12-05-1032.json");
    const kept = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(kept.timestamp, "1796500000");
    assert.deepEqual(kept.injury.find((injury) => injury.id === "16617"), {id: "16617", status: "Questionable", details: "Hamstring"});
    assert.match(logged[0], /Kept today's NFL injury report as injuries\/2026\/2026-12-05-1032\.json/);
    // the same run's report again: nothing to commit
    assert.equal(run(ctx, state()), false);
    // a later run that day keeps its own beside it
    const later = context(dataDir, {now: new Date("2026-12-05T22:00:00Z")}).ctx;
    const changed = {...REPORT, injury: REPORT.injury.map((injury) => (injury.id === "16617" ? {...injury, status: "Out"} : injury))};
    assert.equal(run(later, state({}, changed)), true);
    const status = (path) => JSON.parse(readFileSync(join(dataDir, "injuries", "2026", path), "utf8")).injury.find((injury) => injury.id === "16617").status;
    assert.equal(status("2026-12-05-1600.json"), "Out");
    assert.equal(status("2026-12-05-1032.json"), "Questionable");
}));

test("the reports start a week before week 1's kickoff, so the day before its first game is kept, and stop with the playoffs", () => withData(async (dataDir) => {
    const at = (now, built) => run(context(dataDir, {now}).ctx, state(built));
    const before = {started: false};
    assert.equal(at(new Date(WEEK_1.getTime() - (BEFORE_WEEK_1_DAYS + 1) * 86400000), before), false);
    assert.equal(at(new Date(WEEK_1.getTime() - 86400000), before), true);
    assert.ok(existsSync(join(dataDir, "injuries", "2026", "2026-09-09-1920.json")));
    // before MFL publishes the schedule, week 1's kickoff isn't known
    assert.equal(at(new Date("2026-06-01T12:00:00Z"), {started: false, week1Kickoff: null}), false);
    assert.equal(at(NOW, {tankingOver: true}), false);
}));

test("a report not had, a season whose phase can't be told, or a league not read keeps nothing", () => withData(async (dataDir) => {
    for (const [given, warning] of [
        [state({}, null), /injury report couldn't be had/],
        [state({}, {injury: REPORT.injury.slice(0, MIN_INJURY_REPORT - 1)}), /injury report couldn't be had/]
    ]) {
        const {ctx, warned} = context(dataDir);
        assert.equal(run(ctx, given), false);
        assert.match(warned[0], warning);
    }
    // the league chores flag their own failures: the league not read, or its season's phase not told
    for (const [given, line] of [[null, /league couldn't be read/], [state({seasonOver: null}), /season is couldn't be told/]]) {
        const {ctx, logged, warned} = context(dataDir);
        assert.equal(run(ctx, given), false);
        assert.deepEqual(warned, []);
        assert.match(logged[0], line);
    }
    assert.equal(existsSync(join(dataDir, "injuries")), false);
}));

test("a dry run, one of another league, or a league without the rule keeps nothing", () => withData(async (dataDir) => {
    const dry = context(dataDir, {dryRun: true});
    assert.equal(run(dry.ctx, state()), false);
    assert.match(dry.logged[0], /Dry run: would keep today's NFL injury report as injuries\/2026\/2026-12-05-1032\.json/);
    assert.equal(run(context(dataDir, {dataIsThisLeagues: false}).ctx, state()), false);
    const off = context(dataDir);
    off.ctx.lib = {...off.ctx.lib, settings: {default: {antiTanking: false}}};
    assert.equal(run(off.ctx, state()), false);
    assert.deepEqual([...off.logged, ...off.warned], []);
    assert.equal(existsSync(join(dataDir, "injuries")), false);
}));
