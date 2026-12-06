// The season's copy of the players' trade values (jobs/values-copy.mjs), kept by the daily job and read
// by v2 for a season the league has renewed from.

import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {HUB, copyName, run} from "../jobs/values-copy.mjs";
import {copyFile} from "../site/v2/ui/nfl-values-model.js";
import {asArray} from "../site/v2/lib/mfl.js";
import {NFL_DATA} from "../site/v2/ui/nfl-contracts-model.js";

const HUB_FILE = JSON.stringify({asked: "2027-03-11T08:10:00.000Z", players: {"1": {value: 7, trend: 3, tier: null, redraft: 5, redraftTrend: 1}}, picks: {}});

function withData(work) {
    const dataDir = mkdtempSync(join(tmpdir(), "fuad-values-"));
    return Promise.resolve().then(() => work(dataDir)).finally(() => rmSync(dataDir, {recursive: true, force: true}));
}

function context(dataDir, more = {}) {
    const logged = [];
    return {
        logged,
        ctx: {lib: {settings: {default: {tradeValues: "sf-half-tep"}}, mfl: {asArray}}, dryRun: false, season: 2026, dataDir, dataIsThisLeagues: true,
            userAgent: "league-site-daily-chores", log: (line) => logged.push(line), ...more}
    };
}

// the league chores' read of the league: its export, listing the seasons it has had
const league = (...years) => ({league: {history: {league: years.map((year) => ({year: String(year)}))}}});
const STATE = league(2025, 2026);

const answering = (body, status = 200) => {
    const asked = [];
    const fetchImpl = async (url, init) => {
        asked.push({url, agent: init.headers["User-Agent"]});
        return {ok: status === 200, status, text: async () => body};
    };
    return {asked, fetchImpl};
};

test("the copy is named as v2 reads it, from the hub v2 reads", () => {
    assert.equal(copyName("sf-half-tep", 2026), "values-2026-sf-half-tep-v1.json");
    assert.equal(copyFile("sf-half-tep", 2026), copyName("sf-half-tep", 2026));
    assert.equal(HUB, NFL_DATA);
});

test("each run keeps the hub's file as the season's copy, written when it's changed", () => withData(async (dataDir) => {
    const {ctx, logged} = context(dataDir);
    const {asked, fetchImpl} = answering(HUB_FILE);
    assert.equal(await run(ctx, STATE, fetchImpl), true);
    assert.deepEqual(asked, [{url: `${NFL_DATA}values/v1/sf-half-tep.json`, agent: "league-site-daily-chores"}]);
    const file = join(dataDir, "data", "values-2026-sf-half-tep-v1.json");
    assert.equal(readFileSync(file, "utf8"), HUB_FILE);
    assert.match(logged[0], /Copied the values to values-2026-sf-half-tep-v1\.json/);
    // the same file again: nothing to commit
    assert.equal(await run(ctx, STATE, fetchImpl), false);
    // once the league renews, the runs are the next season's, and the last copy stays as it was
    const next = context(dataDir, {season: 2027}).ctx;
    const later = HUB_FILE.replace("2027-03-11", "2027-03-12");
    assert.equal(await run(next, league(2026, 2027), answering(later).fetchImpl), true);
    assert.equal(readFileSync(file, "utf8"), HUB_FILE);
    assert.equal(readFileSync(join(dataDir, "data", "values-2027-sf-half-tep-v1.json"), "utf8"), later);
}));

test("a league renewed before January keeps the season's last copy: its export lists the next", () => withData(async (dataDir) => {
    const {asked, fetchImpl} = answering(HUB_FILE);
    // in December the run's season is still the year's
    assert.equal(await run(context(dataDir).ctx, league(2025, 2026, 2027), fetchImpl), false);
    // the league not read: kept for the next run, logged
    const unread = context(dataDir);
    assert.equal(await run(unread.ctx, null, fetchImpl), false);
    assert.match(unread.logged[0], /couldn't be read/);
    assert.equal(asked.length, 0);
    assert.equal(existsSync(join(dataDir, "data", "values-2026-sf-half-tep-v1.json")), false);
}));

test("no copy: a league without values, another league's dry run, a dry run, a hub that can't be had", () => withData(async (dataDir) => {
    const file = join(dataDir, "data", "values-2026-sf-half-tep-v1.json");
    const {asked, fetchImpl} = answering(HUB_FILE);
    assert.equal(await run(context(dataDir, {lib: {settings: {default: {tradeValues: "none"}}, mfl: {asArray}}}).ctx, STATE, fetchImpl), false);
    assert.equal(await run(context(dataDir, {dataIsThisLeagues: false}).ctx, STATE, fetchImpl), false);
    assert.equal(asked.length, 0);
    const dry = context(dataDir, {dryRun: true});
    assert.equal(await run(dry.ctx, STATE, fetchImpl), false);
    assert.match(dry.logged[0], /Dry run: would copy/);
    assert.equal(existsSync(file), false);
    // a hub that's down keeps yesterday's, logged, for the next run to catch up
    mkdirSync(join(dataDir, "data"));
    writeFileSync(file, "yesterday");
    const down = context(dataDir);
    assert.equal(await run(down.ctx, STATE, answering("", 503).fetchImpl), false);
    assert.match(down.logged[0], /HTTP 503.*kept as it was/);
    assert.equal(readFileSync(file, "utf8"), "yesterday");
}));

test("a hub file not as its job writes it isn't kept, and the chore says so", () => withData(async (dataDir) => {
    for (const body of ["<html>", JSON.stringify({asked: "2027-03-11T08:10:00.000Z", players: {}}), JSON.stringify({players: {"1": {}}}), JSON.stringify({asked: "2027-03-11T08:10:00.000Z", players: [{value: 7}]}),
        JSON.stringify({asked: "2027-03-11T08:10:00.000Z", players: {"1": {value: "7"}}})]) {
        await assert.rejects(run(context(dataDir).ctx, STATE, answering(body).fetchImpl), /isn't as its job writes it/);
    }
    assert.equal(existsSync(join(dataDir, "data", "values-2026-sf-half-tep-v1.json")), false);
}));
