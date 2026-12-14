import {test} from "node:test";
import assert from "node:assert/strict";
import * as source from "../jobs/nfl-values.mjs";
import {ASK_EVERY, FILES, MIN_PLAYERS, MIN_REDRAFT, PROFILES, readBirthdates, readRedraftTrends, readValues, valuesFile, valuesText, valuesUrl} from "../jobs/nfl-values.mjs";
import {PLAYER_IDS, readCsv} from "../jobs/backup-starters.mjs";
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
// FantasyCalc's redraft answer: MIN_REDRAFT of those players, each with a trend of -5
const redraftRows = () => many().slice(0, MIN_REDRAFT).map((each) => ({...each, trend30Day: -5}));
// DynastyProcess's id list, with only the columns that matter here: each of many()'s players born
// 2000-01-02, as `born` says (null: "NA", as the list gives one it doesn't know)
const idList = (born = () => "2000-01-02") => `mfl_id,name,birthdate\n${many().map((each, i) => `${each.player.mflId},"Player, ${i}",${born(i) || "NA"}`).join("\n")}\n`;

test("the job keeps each player's values, their 30-day trends and tier by MFL's id, and each pick's value by name", () => {
    const {players, picks} = readValues([...many(), pick("2027 1st (Early)", 5152), pick("2027 1st", 4800)], readRedraftTrends(redraftRows()));
    assert.equal(players.size, MIN_PLAYERS);
    assert.deepEqual(players.get("10000"), {value: 5000, trend: 12, tier: 3, redraft: 100, redraftTrend: -5});
    // FantasyCalc's redraft answer covers fewer players: the rest have no redraft trend
    assert.equal(players.get(String(10000 + MIN_REDRAFT)).redraftTrend, null);
    assert.deepEqual([...picks], [["2027 1st (Early)", 5152], ["2027 1st", 4800]]);
});

test("a player without MFL's id or a whole value is left out; one without a tier, trend or redraft value kept", () => {
    const {players} = readValues([...many(), row("UNK", 900), row("UNK", 800), row(1, 1.5), row(2, -1), row(3, 700, {maybeTier: null, trend30Day: null, redraftValue: null}), row(10000, 1)]);
    // FantasyCalc's "UNK", a value that isn't a whole number of 0 or more: left out
    assert.ok(!players.has("UNK") && !players.has("1") && !players.has("2"));
    // no tier, trend or redraft value: none of each, a trend not 0 ("No change")
    assert.deepEqual(players.get("3"), {value: 700, trend: null, tier: null, redraft: null, redraftTrend: null});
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
    assert.throws(() => readValues([null, 5]), /FantasyCalc's values have changed: no value, trend30Day, maybeTier, redraftValue, player\.mflId/);
    // the redraft answer, read only for its trends, checked the same way
    assert.throws(() => readRedraftTrends({values: []}), /FantasyCalc's redraft values aren't a list/);
    assert.throws(() => readRedraftTrends([{player: {mflId: "1", position: "WR"}}]), /FantasyCalc's redraft values have changed: no trend30Day/);
    assert.throws(() => readRedraftTrends(redraftRows().slice(1)), /only 49 of FantasyCalc's redraft players had MFL's id and a trend, under the 50 expected: its ids may have changed/);
    // trends no longer whole: said so, not taken for the ids
    assert.throws(() => readRedraftTrends(redraftRows().map((each) => ({...each, trend30Day: 1.5}))), /only 0 .*: 50 had no whole trend/);
    // a row that isn't one is left out
    assert.equal(readValues([null, ...rows]).players.size, MIN_PLAYERS);
    assert.throws(() => readValues(rows.slice(1)), /only 299 of FantasyCalc's players had MFL's id and a value, under the 300 expected: its ids may have changed/);
    // values no longer whole: said so, not taken for the ids
    assert.throws(() => readValues(rows.map((each) => ({...each, value: each.value + 0.5}))), /only 0 .*: 300 of its 300 rows had no whole value/);
});

test("the file is a player a line, by id, the same each time for the same values", () => {
    const values = readValues([...many().reverse(), pick("2027 1st", 4800)], readRedraftTrends(redraftRows()));
    const text = valuesText("sf-half-tep", "2026-12-05T08:10:00.000Z", values);
    assert.equal(text, valuesText("sf-half-tep", "2026-12-05T08:10:00.000Z", readValues([...many(), pick("2027 1st", 4800)], readRedraftTrends(redraftRows().reverse()))));
    const lines = text.split("\n");
    assert.equal(lines[0], `{"source":"FantasyCalc","profile":{"numQbs":2,"numTeams":10,"ppr":0.5,"tep":"te+"},"asked":"2026-12-05T08:10:00.000Z","redraftAsked":"2026-12-05T08:10:00.000Z","players":{`);
    assert.equal(lines[1], `"10000":{"value":5000,"trend":12,"tier":3,"redraft":100,"redraftTrend":-5},`);
    const read = JSON.parse(text);
    assert.equal(Object.keys(read.players).length, MIN_PLAYERS);
    assert.deepEqual(read.picks, {"2027 1st": 4800});
});

test("each profile is asked for with FantasyCalc's own settings, and written to its own versioned file", () => {
    assert.deepEqual(FILES, ["values/v1/sf-half-tep.json"]);
    assert.equal(valuesFile("sf-half-tep"), FILES[0]);
    assert.equal(valuesUrl("sf-half-tep"), "https://api.fantasycalc.com/values/current?isDynasty=true&numQbs=2&numTeams=10&ppr=0.5&tep=te%2B");
    assert.equal(valuesUrl("sf-half-tep", false), "https://api.fantasycalc.com/values/current?isDynasty=false&numQbs=2&numTeams=10&ppr=0.5&tep=te%2B");
    assert.deepEqual(Object.keys(PROFILES), ["sf-half-tep"]);
    assert.ok(SOURCES.includes(source));
});

// the hub's run, FantasyCalc answering as `answer` says, given whether it's the dynasty values asked for
const HUB = "https://example.github.io/hub/";
const NOW = new Date("2026-12-05T08:10:00Z");
function runWith(answer, hub = {}) {
    const logged = [];
    const fetchImpl = async (url) => {
        if (url.startsWith(HUB)) {
            const body = hub[url.slice(HUB.length).replace(/\?t=\d+$/, "")];
            return body === undefined ? new Response("", {status: 404}) : new Response(body);
        }
        if (url === PLAYER_IDS) {
            return new Response(idList());
        }
        assert.ok([valuesUrl("sf-half-tep"), valuesUrl("sf-half-tep", false)].includes(url), url);
        return answer(url === valuesUrl("sf-half-tep"));
    };
    return {done: build({hub: HUB, sources: [source], now: NOW, log: (line) => logged.push(line), fetchImpl}), logged};
}

test("the hub's run publishes the values with when they were asked for, and credits FantasyCalc", async () => {
    const run = runWith((dynasty) => Response.json(dynasty ? [...many(), pick("2027 1st", 4800)] : redraftRows()));
    const {files, changed, failed} = await run.done;
    assert.deepEqual(failed, []);
    assert.equal(changed, true);
    assert.deepEqual(run.logged, ["Dynasty values: sf-half-tep 300 players (50 with a redraft trend, 300 a birthdate), 1 picks, values/v1/sf-half-tep.json changed."]);
    assert.equal(JSON.parse(files.get("values/v1/sf-half-tep.json")).asked, "2026-12-05T08:10:00.000Z");
    assert.equal(files.get("index.html"), creditsPage([source]));
    assert.match(files.get("index.html"), /<li>Dynasty and redraft trade values: <a href="https:\/\/fantasycalc\.com">FantasyCalc<\/a><\/li>/);
});

test("FantasyCalc down, refusing or answering otherwise keeps the hub's file, and the run says so", async () => {
    const hub = {"index.json": JSON.stringify({files: {"values/v1/sf-half-tep.json": {source: "Dynasty values", updated: "2026-12-04T08:10:00.000Z"}}}), "values/v1/sf-half-tep.json": "kept", "index.html": creditsPage([source])};
    const url = valuesUrl("sf-half-tep");
    const redraft = (dynasty) => Response.json(dynasty ? many() : redraftRows());
    for (const [answer, message] of [
        [(dynasty) => (dynasty ? new Response("", {status: 429}) : redraft(dynasty)), `Couldn't load ${url}: HTTP 429`],
        [(dynasty) => (dynasty ? Promise.reject(new TypeError("fetch failed")) : redraft(dynasty)), `Couldn't load ${url}: network error (fetch failed)`],
        [(dynasty) => (dynasty ? new Response("<html>", {status: 200}) : redraft(dynasty)), `Couldn't read ${url}: not JSON`],
        [(dynasty) => Response.json(dynasty ? many().slice(1) : redraftRows()), "only 299 of FantasyCalc's players had MFL's id and a value, under the 300 expected: its ids may have changed"]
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
    const later = await runWith((dynasty) => Response.json(dynasty ? many() : redraftRows()), indexed(new Date(NOW - ASK_EVERY).toISOString())).done;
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

test("the redraft values are asked for only after the dynasty values read, and failing keep the last run's trends", async () => {
    const asked = [];
    const answers = (dynasty, redraft) => async (url) => {
        if (url === PLAYER_IDS) {
            return new Response(idList());
        }
        asked.push(url === valuesUrl("sf-half-tep") ? "dynasty" : "redraft");
        return url === valuesUrl("sf-half-tep") ? dynasty() : redraft();
    };
    // the dynasty values failing: the redraft ones not asked for
    await source.make({now: NOW, fetchImpl: answers(() => Response.json(many().slice(1)), () => Response.json(redraftRows()))});
    assert.deepEqual(asked, ["dynasty"]);
    // the redraft values down or unreachable: the dynasty values published, as they were asked for,
    // with the hub's file's redraft trends, and the run failing
    const last = valuesText("sf-half-tep", "2026-12-04T08:10:00.000Z", readValues(many(), new Map([["10000", 40]])));
    for (const [redraft, message] of [
        [() => new Response("", {status: 503}), "HTTP 503"],
        [() => Promise.reject(new TypeError("fetch failed")), "network error (fetch failed)"]
    ]) {
        const made = await source.make({now: NOW, fetchImpl: answers(() => Response.json(many()), redraft), current: new Map([["values/v1/sf-half-tep.json", last]])});
        assert.deepEqual(made.failed, [`Couldn't load ${valuesUrl("sf-half-tep", false)}: ${message}, so the last run's redraft trends were kept`]);
        const read = JSON.parse(made.files["values/v1/sf-half-tep.json"]);
        assert.equal(read.asked, NOW.toISOString());
        // the kept trends say when they were asked for
        assert.equal(read.redraftAsked, "2026-12-04T08:10:00.000Z");
        assert.equal(read.players["10000"].redraftTrend, 40);
        assert.equal(read.players["10001"].redraftTrend, null);
    }
    // no file yet: no trends
    const first = await source.make({now: NOW, fetchImpl: answers(() => Response.json(many()), () => new Response("", {status: 503}))});
    const none = JSON.parse(first.files["values/v1/sf-half-tep.json"]);
    assert.equal(none.players["10000"].redraftTrend, null);
    assert.equal(none.redraftAsked, null);
});

test("the hub's run hands the values their file, for the trends a failed redraft answer keeps", async () => {
    const last = valuesText("sf-half-tep", "2026-12-04T08:10:00.000Z", readValues(many(), new Map([["10000", 40]])));
    const hub = {"index.json": JSON.stringify({files: {"values/v1/sf-half-tep.json": {source: "Dynasty values", updated: "2026-12-04T08:10:00.000Z"}}}), "values/v1/sf-half-tep.json": last, "index.html": creditsPage([source])};
    const run = runWith((dynasty) => (dynasty ? Response.json(many()) : new Response("", {status: 429})), hub);
    const result = await run.done;
    assert.equal(result.changed, true);
    assert.equal(JSON.parse(result.files.get("values/v1/sf-half-tep.json")).players["10000"].redraftTrend, 40);
    assert.deepEqual(result.failed, [`Dynasty values: Couldn't load ${valuesUrl("sf-half-tep", false)}: HTTP 429, so the last run's redraft trends were kept`]);
});

test("each player's birthdate is DynastyProcess's, by MFL's id; one it doesn't know is null", async () => {
    const birthdates = readBirthdates(readCsv(idList((i) => (i === 1 ? null : "1996-05-17"))));
    assert.equal(birthdates.get("10000"), "1996-05-17");
    assert.ok(!birthdates.has("10001"));
    assert.throws(() => readBirthdates(readCsv("mfl_id,name\n1,A\n")), /no mfl_id or birthdate/);
    const fetchImpl = async (url) => (url === PLAYER_IDS ? new Response(idList((i) => (i === 1 ? null : "1996-05-17"))) : Response.json(url === valuesUrl("sf-half-tep") ? many() : redraftRows()));
    const made = await source.make({now: NOW, fetchImpl});
    assert.deepEqual(made.failed, []);
    const {players} = JSON.parse(made.files["values/v1/sf-half-tep.json"]);
    assert.equal(players["10000"].birthdate, "1996-05-17");
    assert.equal(players["10001"].birthdate, null);
});

test("DynastyProcess's list down or changed keeps the last run's birthdates, publishes the values, and says so", async () => {
    const last = JSON.parse(valuesText("sf-half-tep", "2026-12-04T08:10:00.000Z", readValues(many())));
    last.players["10000"].birthdate = "1990-01-01";
    const current = new Map([["values/v1/sf-half-tep.json", JSON.stringify(last)]]);
    for (const [ids, message] of [
        [() => new Response("", {status: 503}), `Couldn't load ${PLAYER_IDS}: HTTP 503`],
        [() => new Response("mfl_id,name\n1,A\n"), "DynastyProcess's player ids have changed: no mfl_id or birthdate"],
        [() => new Response(idList((i) => (i < 100 ? "2000-01-02" : null))), "only 100 of FantasyCalc's 300 players had a birthdate in DynastyProcess's ids: they may have changed"]
    ]) {
        const fetchImpl = async (url) => (url === PLAYER_IDS ? ids() : Response.json(url === valuesUrl("sf-half-tep") ? many() : redraftRows()));
        const made = await source.make({now: NOW, fetchImpl, current});
        assert.deepEqual(made.failed, [`${message}, so the last run's birthdates were kept`]);
        const {players, asked} = JSON.parse(made.files["values/v1/sf-half-tep.json"]);
        assert.equal(asked, NOW.toISOString());
        assert.equal(players["10000"].birthdate, "1990-01-01");
        assert.equal(players["10001"].birthdate, null);
    }
});
