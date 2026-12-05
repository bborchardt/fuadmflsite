import {test} from "node:test";
import assert from "node:assert/strict";
import * as source from "../jobs/nfl-values.mjs";
import {ASK_EVERY, FILES, MIN_PLAYERS, PROFILES, readValues, valuesFile, valuesText, valuesUrl} from "../jobs/nfl-values.mjs";
import {SOURCES, build, creditsPage} from "../jobs/nfl-data.mjs";

// a row as FantasyCalc's values endpoint gives it (December 2026), with only the fields that matter here
const row = (mflId, value, more = {}) => ({
    player: {id: Number(mflId) || 0, name: `Player ${mflId}`, mflId: String(mflId), position: "WR", ...more.player},
    value, overallRank: 1, positionRank: 1, trend30Day: 12, maybeTier: 3, redraftValue: 100,
    ...Object.fromEntries(Object.entries(more).filter(([key]) => key !== "player"))
});
const pick = (name, value) => row(`FP_${name}`, value, {player: {name, position: "PICK"}});
// MIN_PLAYERS players with MFL ids, so a case can add to them
const many = () => Array.from({length: MIN_PLAYERS}, (_, i) => row(10000 + i, 5000 - i));

test("the job keeps each player's value, 30-day trend and tier by MFL's id, and each pick's value by name", () => {
    const {players, picks} = readValues([...many(), pick("2027 1st (Early)", 5152), pick("2027 1st", 4800)]);
    assert.equal(players.size, MIN_PLAYERS);
    assert.deepEqual(players.get("10000"), {value: 5000, trend: 12, tier: 3});
    assert.deepEqual([...picks], [["2027 1st (Early)", 5152], ["2027 1st", 4800]]);
});

test("a player without MFL's id or a whole value is left out; one without a tier or trend kept", () => {
    const {players} = readValues([...many(), row("UNK", 900), row("UNK", 800), row(1, 1.5), row(2, -1), row(3, 700, {maybeTier: null, trend30Day: null}), row(10000, 1)]);
    // FantasyCalc's "UNK", a value that isn't a whole number of 0 or more: left out
    assert.ok(!players.has("UNK") && !players.has("1") && !players.has("2"));
    // no tier or trend: none and 0
    assert.deepEqual(players.get("3"), {value: 700, trend: 0, tier: null});
    // an id given twice: the first, its higher value, as FantasyCalc lists by value
    assert.equal(players.get("10000").value, 5000);
});

test("values that have changed are refused, not written as no values", () => {
    const rows = many();
    const withoutTier = {...rows[0]};
    delete withoutTier.maybeTier;
    assert.throws(() => readValues([withoutTier, ...rows.slice(1)]), /FantasyCalc's values have changed: no maybeTier/);
    assert.throws(() => readValues([{...rows[0], player: {name: "x", position: "WR"}}, ...rows.slice(1)]), /no player\.mflId/);
    assert.throws(() => readValues({values: rows}), /FantasyCalc's values aren't a list/);
    assert.throws(() => readValues([]), /aren't a list/);
    assert.throws(() => readValues([null, 5]), /FantasyCalc's values have changed: no value, trend30Day, maybeTier, player\.mflId/);
    // a row that isn't one is left out
    assert.equal(readValues([null, ...rows]).players.size, MIN_PLAYERS);
    assert.throws(() => readValues(rows.slice(1)), /only 299 of FantasyCalc's players had MFL's id and a value, under the 300 expected: its ids may have changed/);
    // values no longer whole: said so, not taken for the ids
    assert.throws(() => readValues(rows.map((each) => ({...each, value: each.value + 0.5}))), /only 0 .*: 300 of its 300 rows had no whole value/);
});

test("the file is a player a line, by id, the same each time for the same values", () => {
    const values = readValues([...many().reverse(), pick("2027 1st", 4800)]);
    const text = valuesText("sf-half-tep", "2026-12-05T08:10:00.000Z", values);
    assert.equal(text, valuesText("sf-half-tep", "2026-12-05T08:10:00.000Z", readValues([...many(), pick("2027 1st", 4800)])));
    const lines = text.split("\n");
    assert.equal(lines[0], `{"source":"FantasyCalc","profile":{"numQbs":2,"numTeams":10,"ppr":0.5,"tep":"te+"},"asked":"2026-12-05T08:10:00.000Z","players":{`);
    assert.equal(lines[1], `"10000":{"value":5000,"trend":12,"tier":3},`);
    const read = JSON.parse(text);
    assert.equal(Object.keys(read.players).length, MIN_PLAYERS);
    assert.deepEqual(read.picks, {"2027 1st": 4800});
});

test("each profile is asked for with FantasyCalc's own settings, and written to its own versioned file", () => {
    assert.deepEqual(FILES, ["values/v1/sf-half-tep.json"]);
    assert.equal(valuesFile("sf-half-tep"), FILES[0]);
    assert.equal(valuesUrl("sf-half-tep"), "https://api.fantasycalc.com/values/current?isDynasty=true&numQbs=2&numTeams=10&ppr=0.5&tep=te%2B");
    assert.deepEqual(Object.keys(PROFILES), ["sf-half-tep"]);
    assert.ok(SOURCES.includes(source));
});

// the hub's run, FantasyCalc answering as `answer` says
const HUB = "https://example.github.io/hub/";
const NOW = new Date("2026-12-05T08:10:00Z");
function runWith(answer, hub = {}) {
    const logged = [];
    const fetchImpl = async (url) => {
        if (url.startsWith(HUB)) {
            const body = hub[url.slice(HUB.length).replace(/\?t=\d+$/, "")];
            return body === undefined ? new Response("", {status: 404}) : new Response(body);
        }
        assert.equal(url, valuesUrl("sf-half-tep"));
        return answer();
    };
    return {done: build({hub: HUB, sources: [source], now: NOW, log: (line) => logged.push(line), fetchImpl}), logged};
}

test("the hub's run publishes the values with when they were asked for, and credits FantasyCalc", async () => {
    const run = runWith(() => Response.json([...many(), pick("2027 1st", 4800)]));
    const {files, changed, failed} = await run.done;
    assert.deepEqual(failed, []);
    assert.equal(changed, true);
    assert.deepEqual(run.logged, ["Dynasty values: sf-half-tep 300 players, 1 picks, values/v1/sf-half-tep.json changed."]);
    assert.equal(JSON.parse(files.get("values/v1/sf-half-tep.json")).asked, "2026-12-05T08:10:00.000Z");
    assert.equal(files.get("index.html"), creditsPage([source]));
    assert.match(files.get("index.html"), /<li>Dynasty trade values: <a href="https:\/\/fantasycalc\.com">FantasyCalc<\/a><\/li>/);
});

test("FantasyCalc down, refusing or answering otherwise keeps the hub's file, and the run says so", async () => {
    const hub = {"index.json": JSON.stringify({files: {"values/v1/sf-half-tep.json": {source: "Dynasty values", updated: "2026-12-04T08:10:00.000Z"}}}), "values/v1/sf-half-tep.json": "kept", "index.html": creditsPage([source])};
    const url = valuesUrl("sf-half-tep");
    for (const [answer, message] of [
        [() => new Response("", {status: 429}), `Couldn't load ${url}: HTTP 429`],
        [() => Promise.reject(new TypeError("fetch failed")), `Couldn't load ${url}: network error (fetch failed)`],
        [() => new Response("<html>", {status: 200}), `Couldn't read ${url}: not JSON`],
        [() => Response.json(many().slice(1)), "only 299 of FantasyCalc's players had MFL's id and a value, under the 300 expected: its ids may have changed"]
    ]) {
        const result = await runWith(answer, hub).done;
        assert.deepEqual(result.failed, [`Dynasty values: ${message}`]);
        assert.equal(result.changed, false);
        assert.equal(result.files.get("values/v1/sf-half-tep.json"), "kept");
    }
});

test("a format published under 3 hours ago isn't asked for again, as FantasyCalc's terms say", async () => {
    const indexed = (updated) => ({"index.json": JSON.stringify({files: {"values/v1/sf-half-tep.json": {source: "Dynasty values", updated}}}), "values/v1/sf-half-tep.json": "kept", "index.html": creditsPage([source])});
    const never = () => assert.fail("FantasyCalc asked again");
    const recent = new Date(NOW - ASK_EVERY + 60000).toISOString();
    const run = runWith(never, indexed(recent));
    const result = await run.done;
    assert.deepEqual(result.failed, []);
    assert.equal(result.changed, false);
    assert.equal(result.files.get("values/v1/sf-half-tep.json"), "kept");
    assert.deepEqual(run.logged, ["Dynasty values: sf-half-tep asked for under 3 hours ago, so kept, unchanged."]);
    // 3 hours on: asked, and published with the new time
    const later = await runWith(() => Response.json(many()), indexed(new Date(NOW - ASK_EVERY).toISOString())).done;
    assert.equal(later.changed, true);
    assert.equal(JSON.parse(later.files.get("values/v1/sf-half-tep.json")).asked, NOW.toISOString());
    assert.match(later.files.get("index.json"), /"updated": "2026-12-05T08:10:00.000Z"/);
});

test("a dry run doesn't ask FantasyCalc, and a format that fails fails alone", async () => {
    const never = () => assert.fail("FantasyCalc asked on a dry run");
    const dry = await source.make({now: NOW, fetchImpl: never, dryRun: true});
    assert.deepEqual(dry.files, {});
    assert.deepEqual(dry.failed, []);
    const down = await source.make({now: NOW, fetchImpl: async () => new Response("", {status: 503})});
    assert.deepEqual(down.files, {});
    assert.deepEqual(down.failed, [`Couldn't load ${valuesUrl("sf-half-tep")}: HTTP 503`]);
    // fields are checked on the first player, not a pick listed first
    assert.equal(readValues([{...pick("2027 1st", 4800), maybeTier: undefined}, ...many()].map((each) => {
        const copy = {...each};
        if (copy.maybeTier === undefined) delete copy.maybeTier;
        return copy;
    })).picks.get("2027 1st"), 4800);
});
