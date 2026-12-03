import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, readFileSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {MIN_PLAYERS, NFLVERSE_CONTRACTS, contractsText, nflContracts, run} from "../jobs/nfl-contracts.mjs";
import {PLAYER_IDS} from "../jobs/backup-starters.mjs";
import {contractSection, loadContracts} from "../site/v2/ui/nfl-contracts.js";
import {contractsUrl, readContracts} from "../site/v2/ui/nfl-contracts-model.js";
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
});

test("a row without an amount or a year signed is left out, as v2 would leave it out", () => {
    const rows = many();
    const players = nflContracts([...rows, row(1, {value: NaN}), row(2, {guaranteed: -1}), row(3, {year_signed: null}), row(4, {guaranteed: null})],
        ids([...rows, row(1), row(2), row(3), row(4)]), 2026);
    assert.deepEqual(["91", "92", "93", "94"].filter((id) => players.has(id)), ["94"]);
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

test("the file's address is the nfl-data branch of the repository the site is served from", () => {
    assert.equal(contractsUrl("https://bborchardt.github.io/fuadmflsite/v2/"), "https://raw.githubusercontent.com/bborchardt/fuadmflsite/nfl-data/nfl-contracts.json");
    assert.equal(contractsUrl("https://someone.github.io/their-fork/v2/"), "https://raw.githubusercontent.com/someone/their-fork/nfl-data/nfl-contracts.json");
    assert.equal(contractsUrl(null), null);
    assert.equal(contractsUrl("http://localhost:8000/v2/"), null);
    // an account's own Pages site: no repository in the address
    assert.equal(contractsUrl("https://someone.github.io/v2/"), null);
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
    const base = "https://bborchardt.github.io/fuadmflsite/v2/";
    assert.equal(await loadContracts(null, () => assert.fail("no address, nothing asked")), null);
    const warn = console.warn;
    console.warn = () => {};
    try {
        assert.equal(await loadContracts(base, async () => ({ok: false, status: 503})), null);
    } finally {
        console.warn = warn;
    }
    let asked = 0;
    const answer = async () => {
        asked++;
        return {ok: true, json: async () => ({players: {"1": {team: "Bills", signed: 2025, years: 3, value: 30, apy: 10, guaranteed: 12, capHits: [], page: null}}})};
    };
    assert.equal((await loadContracts(base, answer)).get("1").team, "Bills");
    assert.equal((await loadContracts(base, answer)).get("1").team, "Bills");
    assert.equal(asked, 1);
});

test("a file not there yet is none for the page, not asked for again with each popup", async () => {
    const {loadContracts: fresh} = await import(`../site/v2/ui/nfl-contracts.js?missing`);
    const base = "https://example.github.io/site/v2/";
    let asked = 0;
    const missing = async () => {
        asked++;
        return {ok: false, status: 404};
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
        assert.equal(await fresh(base, missing), null);
        assert.equal(await fresh(base, missing), null);
    } finally {
        console.warn = warn;
    }
    assert.equal(asked, 1);
});

// the workflow's run, against fixtures/contracts (make.py): 320 players
const FIXTURES = {
    [NFLVERSE_CONTRACTS]: readFileSync(new URL("./fixtures/contracts/historical_contracts.parquet", import.meta.url)),
    [PLAYER_IDS]: readFileSync(new URL("./fixtures/contracts/db_playerids.csv", import.meta.url), "utf8")
};
const NOW = new Date("2026-12-02T08:10:00Z");
function runWith({files = FIXTURES, dryRun = false, kept = null} = {}) {
    const dataDir = mkdtempSync(join(tmpdir(), "nfl-data-"));
    if (kept !== null) {
        writeFileSync(join(dataDir, "nfl-contracts.json"), kept);
    }
    const logged = [];
    const fetchImpl = async (url) => (files[url] === undefined ? new Response("", {status: 404}) : new Response(files[url]));
    const done = run({dryRun, dataDir, now: NOW, log: (line) => logged.push(line), fetchImpl});
    const file = () => readFileSync(join(dataDir, "nfl-contracts.json"), "utf8");
    return {done, logged, file};
}

test("the workflow writes the contracts to nfl-data when they change, cap hits from last year on; a dry run writes nothing", async () => {
    const first = runWith();
    assert.deepEqual(await first.done, {changed: true});
    assert.deepEqual(first.logged, ["NFL contracts: 320 players, 320 new or changed."]);
    const text = first.file();
    assert.match(text, /^\{"source":"OverTheCap, via nflverse","capHitsFrom":2025,"players":\{\n"90000":/);
    assert.deepEqual(JSON.parse(text).players["90000"].capHits, [[2025, 4], [2026, 4], [2027, 4]]);
    const again = runWith({kept: text});
    assert.deepEqual(await again.done, {changed: false});
    assert.deepEqual(again.logged, ["NFL contracts: 320 players, unchanged."]);
    const dry = runWith({dryRun: true, kept: "{}"});
    assert.deepEqual(await dry.done, {changed: false});
    assert.deepEqual(dry.logged, ["Dry run: would write NFL contracts for 320 players (320 new or changed)."]);
    assert.equal(dry.file(), "{}");
});

test("nflverse or DynastyProcess unreachable, or too few matched, fails the run and leaves nfl-data's file", async () => {
    const tooFew = FIXTURES[PLAYER_IDS].split("\r\n").slice(0, 100).join("\r\n") + "\r\n";
    for (const [files, message] of [
        [{...FIXTURES, [NFLVERSE_CONTRACTS]: undefined}, `Couldn't load ${NFLVERSE_CONTRACTS}: HTTP 404`],
        [{...FIXTURES, [PLAYER_IDS]: undefined}, `Couldn't load ${PLAYER_IDS}: HTTP 404`],
        [{...FIXTURES, [PLAYER_IDS]: tooFew}, "only 99 players' contracts matched MFL's ids, under the 300 expected: nflverse's contracts or DynastyProcess's ids may have changed"]
    ]) {
        const result = runWith({files, kept: "{}"});
        await assert.rejects(result.done, {message});
        assert.equal(result.file(), "{}");
    }
});
