// The players' values on v2: the NFL data hub's file read (ui/nfl-values-model.js), loaded
// (ui/nfl-values.js), and shown on Rosters › Players and in the player popup.

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {FORMATS, readValues} from "../site/v2/ui/nfl-values-model.js";
import {laterSeason} from "../site/v2/ui/context.js";
import {withSettings} from "./fixtures/settings.mjs";
import {askedDay, trendText, valueText} from "../site/v2/ui/format.js";
import {valueSection, valuesCredit} from "../site/v2/ui/nfl-values-view.js";
import {loadValues} from "../site/v2/ui/nfl-values.js";
import {playerChips, playerLayout, playerRows, playersFrame} from "../site/v2/ui/rosters-view.js";
import {FIRST_DIRECTION, sortPlayers, withValues} from "../site/v2/ui/rosters-model.js";

// the hub's file as jobs/nfl-values.mjs writes it
const file = (more = {}) => ({
    source: "FantasyCalc", profile: {numQbs: 2}, asked: "2026-12-05T08:10:00.000Z", redraftAsked: "2026-12-05T08:10:00.000Z",
    players: {
        "13589": {value: 4927, trend: -154, tier: 9, redraft: 2214, redraftTrend: -1603, birthdate: "1997-04-13"},
        "16162": {value: 10980, trend: 780, tier: 1, redraft: 10599, redraftTrend: null},
        "1": {value: 7, trend: null, tier: null, redraft: null, redraftTrend: null}
    },
    picks: {"2027 1st": 4800},
    ...more
});

test("the hub's file reads as each player's two values and their trends, by MFL's id", () => {
    const read = readValues(file());
    assert.equal(read.asked, Date.parse("2026-12-05T08:10:00.000Z"));
    assert.deepEqual(read.players.get("13589"), {dynasty: 4927, dynastyTrend: -154, redraft: 2214, redraftTrend: -1603, birthdate: "1997-04-13"});
    // a trend FantasyCalc doesn't give: none, not "No change"; a file from before the job wrote
    // birthdates: none
    assert.deepEqual(read.players.get("1"), {dynasty: 7, dynastyTrend: null, redraft: null, redraftTrend: null, birthdate: null});
    assert.equal(FORMATS["sf-half-tep"].file, "values/v1/sf-half-tep.json");
});

test("a file not as the job writes it is none, and a player not whole is left out", () => {
    assert.equal(readValues(null), null);
    assert.equal(readValues({players: []}), null);
    assert.equal(readValues(file({asked: "never"})), null);
    assert.equal(readValues(file({players: {"1": {value: -1}}})), null);
    const read = readValues(file({players: {"1": {value: 1.5}, "2": {value: 40, redraft: "x"}}}));
    assert.deepEqual([...read.players.keys()], ["2"]);
    assert.equal(read.players.get("2").redraft, null);
});

test("redraft trends kept from an answer over two days older than the values aren't shown", () => {
    // the redraft answer failed for three days: the file kept its trends, with when they were
    const stale = readValues(file({redraftAsked: "2026-12-02T08:10:00.000Z"}));
    assert.equal(stale.players.get("13589").redraftTrend, null);
    assert.equal(stale.players.get("13589").dynastyTrend, -154);
    assert.equal(readValues(file({redraftAsked: "2026-12-03T08:10:00.000Z"})).players.get("13589").redraftTrend, -1603);
    // no trends at all
    assert.equal(readValues(file({redraftAsked: null})).players.get("13589").redraftTrend, null);
});

test("a season the league has renewed from shows no values: FUAD's 2025 export lists 2026", () => {
    const fuad2025 = JSON.parse(readFileSync(new URL("../tools/verify/screens/2025/league.json", import.meta.url), "utf8")).league;
    assert.equal(laterSeason(fuad2025, 2025), true);
    assert.equal(laterSeason(fuad2025, 2026), false);
    // a league in its first season: one entry, or none
    assert.equal(laterSeason({history: {league: {year: "2026"}}}, 2026), false);
    assert.equal(laterSeason({}, 2026), false);
});

test("values and trends read as numbers with commas, a trend by its direction", () => {
    assert.equal(valueText(10980), "10,980");
    assert.equal(valueText(null), "—");
    assert.equal(trendText(1129), "▲ 1,129 in 30 days");
    assert.equal(trendText(-12), "▼ 12 in 30 days");
    assert.equal(trendText(0), "No change in 30 days");
    assert.equal(trendText(null), null);
    assert.match(askedDay(Date.parse("2026-12-05T18:00:00Z")), /^Dec \d+$/);
});

test("the popup's tiles: each value with its trend, and FantasyCalc credited and linked", () => {
    const read = readValues(file());
    const html = valueSection(read.players.get("16162"), read);
    assert.match(html, /<span class="fuad-label">Redraft value<\/span><span class="fuad-tile-value">10,599<\/span><\/div>/);
    assert.match(html, /<span class="fuad-label">Dynasty value<\/span><span class="fuad-tile-value">10,980<\/span><span class="fuad-meta">▲ 780 in 30 days<\/span>/);
    assert.match(html, /Values: <a href="https:\/\/fantasycalc\.com" target="_blank" rel="noopener">FantasyCalc<\/a>, Dec \d+<\/p>/);
    assert.match(valuesCredit(read, {format: "superflex, TE premium"}), /, Dec \d+ \(superflex, TE premium\)<\/p>/);
});

const pool = [
    {id: "13589", name: "Lamar Jackson", position: "QB", nfl: "BAL", bye: 13, projected: 21, points: 101, salary: 68, years: 1, owner: "0001", ownerName: "Mine"},
    {id: "16162", name: "Jahmyr Gibbs", position: "RB", nfl: "DET", bye: 6, projected: null, points: 140, salary: 90, years: 3, owner: "0002", ownerName: "Kings"},
    {id: "99", name: "Unvalued Kicker", position: "PK", nfl: "BUF", bye: 7, projected: 8, points: 60, salary: 1, years: 1, owner: "0002", ownerName: "Kings"}
];

test("Players with values: Redraft and Dynasty after Years under one Value heading, a phone picking them with Show", () => {
    const read = {...readValues(file()), format: "superflex, TE premium"};
    const points = playerLayout({before: false, season: 2026, values: read});
    assert.deepEqual(points.columns.map(([key]) => key), ["name", "position", "nfl", "bye", "projected", "points", "salary", "years", "redraft", "dynasty", "owner"]);
    assert.deepEqual(points.phoneKeys, ["projected", "points"]);
    const frame = playersFrame(points, "");
    // one header row, for the fixed layout's widths: the Value label drawn from the first's cell, and
    // each read as a value (the headings twice, a desktop's copy and the table's own)
    assert.deepEqual(frame.match(/<thead>.*?<\/thead>/gs).map((head) => head.match(/<tr>/g).length), [1, 1]);
    assert.match(frame, /<th scope="col" class="fuad-col-redraft fuad-wide fuad-num"><span class="fuad-value-head" aria-hidden="true">Value<\/span><button type="button" class="fuad-sort" data-sort="redraft">Redraft<span class="fuad-hidden"> value<\/span>/);
    assert.match(frame, /<table class="fuad-table fuad-player-table fuad-valued">/);
    assert.match(frame, /Values: <a href="https:\/\/fantasycalc\.com"[^>]*>FantasyCalc<\/a>, Dec \d+ \(superflex, TE premium\)/);
    // Show: Value on a phone, the two values in place of Proj and Pts
    const value = playerLayout({before: false, season: 2026, values: read, show: "value"});
    assert.deepEqual(value.phoneKeys, ["redraft", "dynasty"]);
    assert.match(playersFrame(value, ""), /class="fuad-col-redraft fuad-num"/);
    assert.match(playersFrame(value, ""), /class="fuad-col-projected fuad-wide fuad-num"/);
    const rows = playerRows(withValues(pool, read), value, {before: false, viewer: "0001"});
    assert.match(rows, /<td class="fuad-num">2,214<\/td><td class="fuad-num">4,927<\/td>/);
    // a player FantasyCalc doesn't value: a dash
    assert.match(rows, /<td class="fuad-num fuad-muted">—<\/td><td class="fuad-num fuad-muted">—<\/td>/);
    // the Show row, a phone's only, with its choice pressed
    const chips = playerChips({positions: [], years: [], owners: [], show: "value"}, {positions: ["QB"], yearChips: ["All"], viewer: "0001", watched: null, values: true});
    assert.match(chips, /<div class="fuad-chip-row-group fuad-chip-one fuad-show-row" role="group" aria-label="Show">/);
    assert.match(chips, /aria-pressed="false" data-show="points">Points<\/button><button type="button" class="fuad-filter" aria-pressed="true" data-show="value">Value<\/button>/);
});

test("Players without values: no value columns, Value choice or credit", () => {
    const layout = playerLayout({before: false, season: 2026, show: "points"});
    assert.ok(!layout.columns.some(([key]) => key === "redraft"));
    assert.deepEqual(layout.phoneKeys, ["projected", "points"]);
    assert.doesNotMatch(playersFrame(layout, ""), /Value|FantasyCalc|fuad-valued/);
    const chips = playerChips({positions: [], years: [], owners: [], show: "points"}, {positions: ["QB"], yearChips: ["All"], viewer: "0001", watched: null});
    assert.deepEqual([...chips.matchAll(/data-show="(\w+)"/g)].map(([, key]) => key), ["points", "contract"]);
});

test("Players sort by either value, highest first, a player without one last either way", () => {
    const valued = withValues(pool, readValues(file()));
    assert.equal(FIRST_DIRECTION.dynasty, -1);
    assert.deepEqual(sortPlayers(valued, "dynasty").map((player) => player.id), ["16162", "13589", "99"]);
    assert.deepEqual(sortPlayers(valued, "redraft").map((player) => player.id), ["16162", "13589", "99"]);
    assert.deepEqual(sortPlayers(valued, "dynasty", 1).map((player) => player.id), ["13589", "16162", "99"]);
});

test("the file is asked for once a page; one not there, or not loading, is no values, logged", () => withStorage(async (items) => {
    let asked = 0;
    const answer = async (url) => {
        asked++;
        assert.equal(url, "https://bborchardt.github.io/fuad-nfl-data/values/v1/sf-half-tep.json");
        return {ok: true, status: 200, json: async () => file()};
    };
    const read = await loadValues(answer, "sf-half-tep");
    assert.equal(read.players.size, 3);
    assert.equal(read.format, "superflex, TE premium");
    assert.equal((await loadValues(answer, "sf-half-tep")).players.size, 3);
    assert.equal(asked, 1);
    // a league whose settings name no format (the default), or one the hub doesn't publish: none, and
    // nothing asked
    assert.equal(await loadValues(answer, "none"), null);
    assert.equal(await loadValues(answer, "1qb-ppr"), null);
    // left out, the format is the league's setting as it is when asked
    await withSettings({tradeValues: "none"}, async () => assert.equal(await loadValues(answer), null));
    await withSettings({tradeValues: "sf-half-tep"}, async () => assert.equal((await loadValues(answer)).players.size, 3));
    assert.equal(asked, 1);
    const quiet = (fn) => async () => {
        const [warn, error] = [console.warn, console.error];
        console.warn = () => {};
        console.error = () => {};
        try {
            await fn();
        } finally {
            console.warn = warn;
            console.error = error;
        }
    };
    // each a new page, with nothing kept
    items.clear();
    await quiet(async () => {
        const {loadValues: missing} = await import("../site/v2/ui/nfl-values.js?missing");
        assert.equal(await missing(async () => ({ok: false, status: 404}), "sf-half-tep"), null);
        const {loadValues: down} = await import("../site/v2/ui/nfl-values.js?down");
        let tries = 0;
        const failing = async () => {
            tries++;
            return {ok: false, status: 503};
        };
        assert.equal(await down(failing, "sf-half-tep"), null);
        // a failure is asked again by the next view that wants them
        assert.equal(await down(failing, "sf-half-tep"), null);
        assert.equal(tries, 2);
        const {loadValues: changed} = await import("../site/v2/ui/nfl-values.js?changed");
        assert.equal(await changed(async () => ({ok: true, status: 200, json: async () => ({players: {}})}), "sf-half-tep"), null);
    })();
}));

function withStorage(run) {
    const items = new Map();
    globalThis.window = {localStorage: {
        getItem: (key) => (items.has(key) ? items.get(key) : null),
        setItem: (key, value) => items.set(key, String(value)),
        removeItem: (key) => items.delete(key)
    }};
    return Promise.resolve().then(() => run(items)).finally(() => {
        delete globalThis.window;
    });
}

const HOUR = 60 * 60 * 1000;

// what's kept under `key`, its time of keeping moved back `by`
function age(items, key, by) {
    const name = [...items.keys()].find((stored) => stored === key || stored.startsWith(`${key}@`));
    const entry = JSON.parse(items.get(name));
    items.set(name, JSON.stringify({...entry, storedAt: entry.storedAt - by}));
}

test("the browser keeps the hub's file until its next morning run, so a new page asks again only then", () => withStorage(async (items) => {
    const asked = new Date(Date.now() - 2 * HOUR).toISOString();
    let tries = 0;
    const answer = async () => {
        tries++;
        return {ok: true, status: 200, json: async () => file({asked})};
    };
    const {loadValues: first} = await import("../site/v2/ui/nfl-values.js?kept-1");
    assert.equal((await first(answer, "sf-half-tep")).players.size, 3);
    // the next page, within the day: what's kept, read as it was
    const {loadValues: second} = await import("../site/v2/ui/nfl-values.js?kept-2");
    const read = await second(answer, "sf-half-tep");
    assert.equal(read.players.size, 3);
    assert.equal(read.format, "superflex, TE premium");
    assert.equal(tries, 1);
    // a day and two hours after the values were asked, the next run's are due: asked again
    const yesterdays = () => {
        // the hub's file is kept for every league on the host, under one key
        const kept = "fuad.values.values/v1/sf-half-tep.json";
        const entry = JSON.parse(items.get(kept));
        items.set(kept, JSON.stringify({...entry, storedAt: entry.storedAt - 2 * HOUR, value: {...entry.value, asked: new Date(Date.now() - 27 * HOUR).toISOString()}}));
    };
    yesterdays();
    const {loadValues: third} = await import("../site/v2/ui/nfl-values.js?kept-3");
    await third(answer, "sf-half-tep");
    assert.equal(tries, 2);
    // the hub running late: the old file, just kept again, is used for an hour
    const late = async () => {
        tries++;
        return {ok: true, status: 200, json: async () => file({asked: new Date(Date.now() - 27 * HOUR).toISOString()})};
    };
    yesterdays();
    const {loadValues: fourth} = await import("../site/v2/ui/nfl-values.js?kept-4");
    await fourth(late, "sf-half-tep");
    const {loadValues: fifth} = await import("../site/v2/ui/nfl-values.js?kept-5");
    await fifth(late, "sf-half-tep");
    assert.equal(tries, 3);
    age(items, "fuad.values.values/v1/sf-half-tep.json", HOUR);
    const {loadValues: sixth} = await import("../site/v2/ui/nfl-values.js?kept-6");
    await sixth(late, "sf-half-tep");
    assert.equal(tries, 4);
    // GitHub down past then: what's kept, however old
    yesterdays();
    const {loadValues: seventh} = await import("../site/v2/ui/nfl-values.js?kept-7");
    await quietly(async () => assert.equal((await seventh(async () => ({ok: false, status: 503}), "sf-half-tep")).players.size, 3));
    // or not there, or not as the job writes it
    const {loadValues: eighth} = await import("../site/v2/ui/nfl-values.js?kept-8");
    await quietly(async () => assert.equal((await eighth(async () => ({ok: false, status: 404}), "sf-half-tep")).players.size, 3));
    const {loadValues: ninth} = await import("../site/v2/ui/nfl-values.js?kept-9");
    const quietError = console.error;
    console.error = () => {};
    await quietly(async () => assert.equal((await ninth(async () => ({ok: true, status: 200, json: async () => ({players: {}})}), "sf-half-tep")).players.size, 3));
    console.error = quietError;
}));

test("a season the league has renewed from shows its copy, without trends, kept a year; one with none, none", () => withStorage(async (items) => {
    const urls = [];
    const answer = async (url) => {
        urls.push(url);
        return url.endsWith("values-2026-sf-half-tep-v1.json")
            ? {ok: true, status: 200, json: async () => file({asked: "2027-03-11T08:10:00.000Z"})}
            : {ok: false, status: 404};
    };
    const {seasonValues, useValueCopies} = await import("../site/v2/ui/nfl-values.js?copies");
    // a league without the job's data: none, nothing asked
    assert.equal(await seasonValues(2026, true, answer, "sf-half-tep"), null);
    useValueCopies(new URL("https://bborchardt.github.io/fuad-league/data/"));
    const read = await seasonValues(2026, true, answer, "sf-half-tep");
    assert.deepEqual(urls, ["https://bborchardt.github.io/fuad-league/data/values-2026-sf-half-tep-v1.json"]);
    assert.equal(read.format, "superflex, TE premium");
    assert.equal(askedDay(read.asked), "Mar 11");
    assert.deepEqual(read.players.get("13589"), {dynasty: 4927, dynastyTrend: null, redraft: 2214, redraftTrend: null, birthdate: "1997-04-13"});
    // once a page, then from what's kept on the next
    await seasonValues(2026, true, answer, "sf-half-tep");
    const {seasonValues: nextPage, useValueCopies: nextBase} = await import("../site/v2/ui/nfl-values.js?copies-next");
    nextBase(new URL("https://bborchardt.github.io/fuad-league/data/"));
    assert.equal((await nextPage(2026, true, answer, "sf-half-tep")).players.size, 3);
    assert.equal(urls.length, 1);
    // asked for within two days of its values, it may not be the last: asked again after an hour, and
    // one had later is kept a year
    const copyKey = "fuad.values.values-2026-sf-half-tep-v1.json";
    age(items, copyKey, HOUR);
    const {seasonValues: later, useValueCopies: laterBase} = await import("../site/v2/ui/nfl-values.js?copies-later");
    laterBase(new URL("https://bborchardt.github.io/fuad-league/data/"));
    const final = async (url) => {
        urls.push(url);
        return {ok: true, status: 200, json: async () => file({asked: new Date(Date.now() - 3 * 24 * HOUR).toISOString()})};
    };
    await later(2026, true, final, "sf-half-tep");
    assert.equal(urls.length, 2);
    // months on: kept, as it was had well after its values
    const name = [...items.keys()].find((stored) => stored.startsWith(`${copyKey}@`));
    const entry = JSON.parse(items.get(name));
    const by = 20 * 24 * HOUR;
    items.set(name, JSON.stringify({...entry, storedAt: entry.storedAt - by, value: {...entry.value, asked: new Date(Date.parse(entry.value.asked) - by).toISOString()}}));
    const {seasonValues: much, useValueCopies: muchBase} = await import("../site/v2/ui/nfl-values.js?copies-much");
    muchBase(new URL("https://bborchardt.github.io/fuad-league/data/"));
    assert.equal((await much(2026, true, final, "sf-half-tep")).players.size, 3);
    assert.equal(urls.length, 2);
    // a month on, asked again, for a copy mended on league-data
    age(items, copyKey, 15 * 24 * HOUR);
    const {seasonValues: month, useValueCopies: monthBase} = await import("../site/v2/ui/nfl-values.js?copies-month");
    monthBase(new URL("https://bborchardt.github.io/fuad-league/data/"));
    await month(2026, true, final, "sf-half-tep");
    assert.equal(urls.length, 3);
    // a season from before the job kept them: none, and not asked again for a day
    const asked2025 = urls.length;
    await quietly(async () => assert.equal(await seasonValues(2025, true, answer, "sf-half-tep"), null));
    const {seasonValues: again, useValueCopies: againBase} = await import("../site/v2/ui/nfl-values.js?copies-again");
    againBase(new URL("https://bborchardt.github.io/fuad-league/data/"));
    const before = urls.length;
    assert.equal(before, asked2025 + 1);
    assert.equal(await again(2025, true, answer, "sf-half-tep"), null);
    assert.equal(urls.length, before);
    // the newest season: today's file
    await seasonValues(2027, false, answer, "sf-half-tep");
    assert.equal(urls[urls.length - 1], "https://bborchardt.github.io/fuad-nfl-data/values/v1/sf-half-tep.json");
}));

async function quietly(fn) {
    const warn = console.warn;
    console.warn = () => {};
    try {
        await fn();
    } finally {
        console.warn = warn;
    }
}
