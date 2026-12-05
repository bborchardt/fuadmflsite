import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import * as source from "../jobs/nfl-contracts.mjs";
import {MIN_PLAYERS, NFLVERSE_CONTRACTS, contractsText, nflContracts} from "../jobs/nfl-contracts.mjs";
import {PAGE, build, creditsPage, write} from "../jobs/nfl-data.mjs";
import {PLAYER_IDS} from "../jobs/backup-starters.mjs";
import {contractSection, loadContracts} from "../site/v2/ui/nfl-contracts.js";
import {CONTRACTS_FILE, CONTRACTS_URL, readContracts} from "../site/v2/ui/nfl-contracts-model.js";
import {millions} from "../site/v2/ui/format.js";

const year = (y, cap) => ({year: String(y), team: "Bills", cap_number: cap});
const row = (n, more = {}) => ({
    position: "WR", team: "Bills", is_active: true, year_signed: 2025, years: 3, value: 30, apy: 10, guaranteed: 12,
    player_page: `https://overthecap.com/player/player-${n}/${n}/`, gsis_id: `00-${n}`,
    season_history: [year(2025, 8), year(2026, 10), year(2027, 12), {year: null, team: null, cap_number: null}, year("Total", 30)],
    ...more
});
// MIN_PLAYERS players with MFL ids, so a case can add to them
const many = () => Array.from({length: MIN_PLAYERS}, (_, i) => row(1000 + i));
const ids = (rows) => rows.map((each) => ({mfl_id: `9${each.gsis_id.slice(3)}`, gsis_id: each.gsis_id}));

test("the job keeps each fantasy player's active contract, its cap hits from the season on, by MFL's id", () => {
    const rows = many();
    const players = nflContracts([...rows, row(1, {position: "CB"}), row(2, {is_active: false}), row(3)], ids([...rows, row(1), row(2)]), 2026);
    assert.equal(players.size, MIN_PLAYERS);
    assert.deepEqual(players.get("91000"), {team: "Bills", signed: 2025, years: 3, value: 30, apy: 10, guaranteed: 12, capHits: [[2026, 10], [2027, 12]], page: "player-1000/1000"});
    // a CB, an inactive contract, a player without MFL's id: none
    assert.ok(!players.has("91") && !players.has("92") && !players.has("93"));
});

test("two active contracts signed the same year for the same money read as both teams, whichever comes first", () => {
    const rows = many();
    const both = [row(1000, {team: "Browns", year_signed: 2026, years: 1}), row(1000, {team: "Patriots", year_signed: 2026, years: 1})];
    assert.equal(nflContracts([...both, ...rows.slice(1)], ids(rows), 2026).get("91000").team, "Browns/Patriots");
    assert.equal(nflContracts([...both.reverse(), ...rows.slice(1)], ids(rows), 2026).get("91000").team, "Browns/Patriots");
    // alike but for the years too: two deals, not one move; the first kept
    const unlike = [row(1000, {team: "Browns", year_signed: 2026, years: 1}), row(1000, {team: "Patriots", year_signed: 2026, years: 2})];
    assert.equal(nflContracts([...unlike, ...rows.slice(1)], ids(rows), 2026).get("91000").team, "Browns");
});

test("a row without an amount or a year signed is left out, as v2 would leave it out", () => {
    const rows = many();
    const players = nflContracts([...rows, row(1, {value: NaN}), row(2, {guaranteed: -1}), row(3, {year_signed: null}), row(4, {guaranteed: null}), row(5, {guaranteed: NaN})],
        ids([...rows, row(1), row(2), row(3), row(4), row(5)]), 2026);
    assert.deepEqual(["91", "92", "93", "94", "95"].filter((id) => players.has(id)), ["94"]);
    assert.equal(players.get("94").guaranteed, 0);
    assert.equal(readContracts(JSON.parse(contractsText(2026, players))).size, players.size);
});

test("a player with two active contracts has his latest; an id list's NA isn't an id", () => {
    const rows = many();
    const players = nflContracts([row(1000, {year_signed: 2027, value: 99}), ...rows, row(1000, {year_signed: 2020})], [{mfl_id: "NA", gsis_id: "00-1001"}, ...ids(rows)], 2026);
    assert.equal(players.get("91000").value, 99);
    assert.equal(players.get("91000").signed, 2027);
});

test("a contracts file or id list that has changed is refused, not written as no contracts", () => {
    const rows = many();
    const withoutPage = {...rows[0]};
    delete withoutPage.player_page;
    assert.throws(() => nflContracts([withoutPage, ...rows.slice(1)], ids(rows), 2026), /nflverse's contracts file has changed: no player_page/);
    assert.throws(() => nflContracts(rows, rows.map((each) => ({gsis_id: each.gsis_id})), 2026), /DynastyProcess's player ids have changed/);
    assert.throws(() => nflContracts(rows.slice(1), ids(rows), 2026), /only 299 players' contracts matched MFL's ids, under the 300 expected/);
});

test("the file is a player a line, by id, the same each time for the same contracts", () => {
    const players = new Map([["14777", {team: "Bengals", signed: 2023, years: 5, value: 275, apy: 55, guaranteed: 146.51, capHits: [[2026, 37.6]], page: null}], ["12620", {team: "Cowboys", signed: 2024, years: 4, value: 240, apy: 60, guaranteed: 129, capHits: [], page: "x/1"}]]);
    const text = contractsText(2026, players);
    assert.equal(text, contractsText(2026, new Map([...players].reverse())));
    assert.deepEqual(text.split("\n").slice(1, 3).map((line) => line.slice(0, 8)), ["\"12620\":", "\"14777\":"]);
    const read = readContracts(JSON.parse(text));
    assert.deepEqual(read.get("14777"), players.get("14777"));
});

test("v2 reads the file only as the job writes it", () => {
    const good = {team: "Bills", signed: 2025, years: 3, value: 30, apy: 10, guaranteed: 12, capHits: [[2026, 10]], page: null};
    assert.equal(readContracts({players: {"1": good}}).get("1"), good);
    for (const bad of [null, [], {}, {players: {}}, {players: []}, {players: {"1": {...good, capHits: [["2026", 10]]}}}, {players: {"1": {...good, value: "30"}}}, {players: {"1": {...good, years: undefined}}}]) {
        assert.equal(readContracts(bad), null, JSON.stringify(bad));
    }
    // one player not whole is left out, the others kept
    assert.deepEqual([...readContracts({players: {"1": good, "2": {...good, value: null}}}).keys()], ["1"]);
});

test("v2 reads the hub's versioned file, the one the job writes", () => {
    assert.equal(CONTRACTS_URL, "https://bborchardt.github.io/fuad-nfl-data/contracts/v1.json");
    assert.equal(CONTRACTS_FILE, source.CONTRACTS_FILE);
});

test("the popup's section: the deal, cap hits from the season on, OverTheCap's page", () => {
    const html = contractSection({team: "Bengals", signed: 2023, years: 5, value: 275, apy: 55, guaranteed: 146.51, capHits: [[2025, 30], [2026, 37.6], [2027, 0.915]], page: "player/123"}, 2026);
    assert.match(html, /<span>NFL contract<\/span><span class="fuad-popup-sum">Bengals<\/span>/);
    assert.match(html, />5 yr · \$275\.0M · \$55\.0M\/yr</);
    assert.match(html, />\$146\.5M guaranteed · signed 2023</);
    assert.deepEqual([...html.matchAll(/<dt>(\d+)<\/dt><dd>([^<]+)<\/dd>/g)].map((match) => [match[1], match[2]]), [["2026", "$37.6M"], ["2027", "$915K"]]);
    assert.match(html, /href="https:\/\/overthecap\.com\/player\/player\/123\/" target="_blank" rel="noopener"/);
    const bare = contractSection({team: "Bills", signed: 2026, years: 1, value: 1.3, apy: 1.3, guaranteed: 0, capHits: [], page: null}, 2026);
    assert.match(bare, />No guarantees · signed 2026</);
    assert.doesNotMatch(bare, /fuad-nfl-caps|OverTheCap/);
    assert.equal(millions(0.75), "$750K");
    assert.equal(millions(0.9996), "$1.0M");
});

test("the popup asks for the file once a page, again after a failure, and goes without it rather than fail", async () => {
    const warn = console.warn;
    console.warn = () => {};
    try {
        assert.equal(await loadContracts(async () => ({ok: false, status: 503})), null);
    } finally {
        console.warn = warn;
    }
    let asked = 0;
    const answer = async () => {
        asked++;
        return {ok: true, json: async () => ({players: {"1": {team: "Bills", signed: 2025, years: 3, value: 30, apy: 10, guaranteed: 12, capHits: [], page: null}}})};
    };
    assert.equal((await loadContracts(answer)).get("1").team, "Bills");
    assert.equal((await loadContracts(answer)).get("1").team, "Bills");
    assert.equal(asked, 1);
});

test("a file not there yet is none for the page, not asked for again with each popup", async () => {
    const {loadContracts: fresh} = await import(`../site/v2/ui/nfl-contracts.js?missing`);
    let asked = 0;
    const missing = async () => {
        asked++;
        return {ok: false, status: 404};
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
        assert.equal(await fresh(missing), null);
        assert.equal(await fresh(missing), null);
    } finally {
        console.warn = warn;
    }
    assert.equal(asked, 1);
});

// the hub's run, against fixtures/contracts (make.py): 320 players
const FIXTURES = {
    [NFLVERSE_CONTRACTS]: readFileSync(new URL("./fixtures/contracts/historical_contracts.parquet", import.meta.url)),
    [PLAYER_IDS]: readFileSync(new URL("./fixtures/contracts/db_playerids.csv", import.meta.url), "utf8")
};
const HUB = "https://example.github.io/hub/";
const NOW = new Date("2026-12-02T08:10:00Z");
// `hub`: {path: text} as the hub serves it; a path missing is a 404, null a server error. The
// contracts alone, as the values have their own tests (nfl-values.test.mjs).
function runWith({files = FIXTURES, hub = {}} = {}) {
    const logged = [];
    const fetchImpl = async (url) => {
        const hubPath = url.startsWith(HUB) ? url.slice(HUB.length).replace(/\?t=\d+$/, "") : null;
        const body = hubPath === null ? files[url] : hub[hubPath];
        if (body === "unreachable") {
            throw new TypeError("fetch failed");
        }
        if (hubPath !== null && body === null) {
            return new Response("", {status: 503});
        }
        return body === undefined ? new Response("", {status: 404}) : new Response(body);
    };
    return {done: build({hub: HUB, sources: [source], now: NOW, log: (line) => logged.push(line), fetchImpl}), logged};
}
const asHub = (files) => Object.fromEntries(files);

test("the hub's first run publishes the contracts and an index; cap hits from last year on", async () => {
    const run = runWith();
    const {files, changed, failed} = await run.done;
    assert.equal(changed, true);
    assert.deepEqual(failed, []);
    assert.deepEqual(run.logged, ["NFL contracts: 320 players, contracts/v1.json changed."]);
    assert.deepEqual([...files.keys()].sort(), ["contracts/v1.json", "index.html", "index.json"]);
    const text = files.get("contracts/v1.json");
    assert.match(text, /^\{"source":"OverTheCap, via nflverse","capHitsFrom":2025,"players":\{\n"90000":/);
    assert.deepEqual(JSON.parse(text).players["90000"].capHits, [[2025, 4], [2026, 4], [2027, 4]]);
    assert.deepEqual(JSON.parse(files.get("index.json")), {files: {"contracts/v1.json": {source: "NFL contracts", updated: "2026-12-02T08:10:00.000Z"}}});
    // as the workflow publishes them
    const out = mkdtempSync(join(tmpdir(), "nfl-hub-"));
    write(out, files);
    assert.equal(readFileSync(join(out, "contracts", "v1.json"), "utf8"), text);
});

test("a run with nothing new publishes nothing, the index's dates kept", async () => {
    const {files} = await runWith().done;
    const index = JSON.stringify({files: {"contracts/v1.json": {source: "NFL contracts", updated: "2026-11-01T08:10:00.000Z"}}}, null, 2) + "\n";
    const run = runWith({hub: {...asHub(files), "index.json": index}});
    const again = await run.done;
    assert.equal(again.changed, false);
    assert.equal(again.files.get("index.json"), index);
    assert.deepEqual(run.logged, ["NFL contracts: 320 players, unchanged."]);
});

test("a source that fails keeps its files as the hub has them, and the run says so", async () => {
    const tooFew = FIXTURES[PLAYER_IDS].split("\r\n").slice(0, 100).join("\r\n") + "\r\n";
    const hub = {"index.json": JSON.stringify({files: {"contracts/v1.json": {source: "NFL contracts", updated: "2026-11-01T08:10:00.000Z"}}}), "contracts/v1.json": "kept", [PAGE]: creditsPage([source])};
    for (const [files, message] of [
        [{...FIXTURES, [NFLVERSE_CONTRACTS]: undefined}, `Couldn't load ${NFLVERSE_CONTRACTS}: HTTP 404`],
        [{...FIXTURES, [PLAYER_IDS]: undefined}, `Couldn't load ${PLAYER_IDS}: HTTP 404`],
        [{...FIXTURES, [NFLVERSE_CONTRACTS]: "unreachable"}, `Couldn't load ${NFLVERSE_CONTRACTS}: network error (fetch failed)`],
        [{...FIXTURES, [PLAYER_IDS]: "unreachable"}, `Couldn't load ${PLAYER_IDS}: network error (fetch failed)`],
        [{...FIXTURES, [PLAYER_IDS]: tooFew}, "only 99 players' contracts matched MFL's ids, under the 300 expected: nflverse's contracts or DynastyProcess's ids may have changed"]
    ]) {
        const result = await runWith({files, hub}).done;
        assert.deepEqual(result.failed, [`NFL contracts: ${message}`]);
        assert.equal(result.changed, false);
        assert.equal(result.files.get("contracts/v1.json"), "kept");
        assert.match(result.files.get("index.json"), /"updated": "2026-11-01T08:10:00.000Z"/);
    }
});

test("a hub that can't be read publishes nothing, rather than lose what's on it; a file no source writes is retired", async () => {
    await assert.rejects(runWith({hub: {"index.json": null}}).done, /Couldn't read the hub's .*index\.json: HTTP 503/);
    await assert.rejects(runWith({hub: {"index.json": JSON.stringify({files: null})}}).done, /index\.json isn't as this job writes it/);
    await assert.rejects(runWith({hub: {"index.json": "unreachable"}}).done, /Couldn't read the hub's .*index\.json: network error \(fetch failed\)/);
    // no index (a first run, or Pages answering 404 for a moment) with a source failing: nothing published
    const bare = await runWith({files: {...FIXTURES, [PLAYER_IDS]: undefined}}).done;
    assert.equal(bare.changed, false);
    assert.equal(bare.failed.length, 1);
    const listed = JSON.stringify({files: {"contracts/v1.json": {source: "NFL contracts", updated: "2026-11-01T08:10:00.000Z"}}});
    await assert.rejects(runWith({hub: {"index.json": listed}}).done, /lists contracts\/v1\.json, which isn't there/);
    await assert.rejects(runWith({hub: {"index.json": listed, "contracts/v1.json": null}}).done, /HTTP 503/);
    const old = JSON.stringify({files: {"contracts/v0.json": {source: "NFL contracts", updated: "2026-01-01T00:00:00.000Z"}}});
    const run = runWith({hub: {"index.json": old, "contracts/v0.json": "old"}});
    const {files, changed} = await run.done;
    assert.equal(changed, true);
    assert.equal(files.has("contracts/v0.json"), false);
    assert.equal(run.logged[0], "Retiring contracts/v0.json.");
});

test("the hub's page credits each source's data, with links that need no script, and is published again when it changes", async () => {
    const page = creditsPage([source]);
    assert.match(page, /<li>NFL contracts: <a href="https:\/\/overthecap\.com">OverTheCap<\/a>, <a href="https:\/\/github\.com\/nflverse\/nflverse-data">nflverse<\/a><\/li>/);
    assert.doesNotMatch(page, /<script/);
    const {files} = await runWith().done;
    assert.equal(files.get(PAGE), page);
    // the same files but an older page: published again
    const run = runWith({hub: {...asHub(files), [PAGE]: "<p>old</p>"}});
    assert.equal((await run.done).changed, true);
});
