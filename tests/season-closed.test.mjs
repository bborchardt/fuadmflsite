// Moves on a past season's site (ui/season-closed.js): closed once the league has the next season's
// site, which MFL answers 404 for until it's made, and asked only once the season's championship week
// has ended. Each test its own seasons, as pageFetch keeps one answer per address for the page's life: none a year after another's.

import {afterEach, beforeEach, test} from "node:test";
import assert from "node:assert/strict";
import {closedMarkup, laterSeasonSite, seasonClosed} from "../site/v2/ui/season-closed.js";

const at = (iso) => Date.parse(iso) / 1000;
const schedule = (kickoff) => ({nflSchedule: {matchup: [{kickoff: String(kickoff)}]}});
const OVER = at("2020-01-05T18:00:00Z");
const AHEAD = at("2099-01-05T18:00:00Z");

// `end`: the championship week's last kickoff; `next`: MFL's answer for the next season's league
let season;
let asked;
let items;
const stored = () => [...items.keys()];
const realFetch = globalThis.fetch;
const setUp = ({year, end, next}) => {
    season = {year, end, next};
};
beforeEach(() => {
    items = new Map();
    globalThis.window = {
        location: {origin: "https://www44.myfantasyleague.com", pathname: "/2025/home/48571"},
        localStorage: {getItem: (key) => (items.has(key) ? items.get(key) : null), setItem: (key, value) => items.set(key, String(value)), removeItem: (key) => items.delete(key)}
    };
    asked = [];
    globalThis.fetch = async (url) => {
        const address = new URL(url);
        const type = address.searchParams.get("TYPE");
        const year = Number(address.pathname.split("/")[1]);
        asked.push(`${year} ${type}${address.searchParams.get("W") ? ` W${address.searchParams.get("W")}` : ""}`);
        const json = (body) => new Response(JSON.stringify(body), {status: 200});
        if (year === season.year + 1) {
            const answer = season.next;
            if (answer instanceof Error) {
                throw answer;
            }
            return typeof answer === "number" ? new Response("<H1>Not Found</H1>", {status: answer}) : json(answer);
        }
        if (type === "nflSchedule") {
            return json(schedule(address.searchParams.get("W") === "17" ? season.end : at("2019-09-05T00:20:00Z")));
        }
        if (type === "league") {
            return json({league: {lastRegularSeasonWeek: "14", endWeek: "17"}});
        }
        return new Response("", {status: 500});
    };
});
afterEach(() => {
    globalThis.fetch = realFetch;
    delete globalThis.window;
});

const LEAGUE = {league: {id: "48571", name: "FUAD", franchises: {count: "1", franchise: [{id: "0001", name: "Mine"}]}}};
const nextAsks = () => asked.filter((line) => line === `${season.year + 1} league`).length;

test("in season nothing is asked: only a season whose championship week has ended can have a later one", async () => {
    setUp({year: 2001, end: AHEAD, next: LEAGUE});
    assert.equal(await laterSeasonSite({season: 2001, leagueId: "48571"}), false);
    assert.equal(nextAsks(), 0);
});

test("once it has ended, the next season's site closes this one's moves, asked once a day", async () => {
    setUp({year: 2002, end: OVER, next: LEAGUE});
    assert.equal(await laterSeasonSite({season: 2002, leagueId: "48571"}), true);
    assert.equal(await laterSeasonSite({season: 2002, leagueId: "48571"}), true);
    assert.equal(nextAsks(), 1);
});

test("no site for the season after (MFL's 404, or an error it answers) is kept a day; a read that fails leaves the moves open, asked again", async () => {
    setUp({year: 2007, end: OVER, next: 404});
    assert.equal(await laterSeasonSite({season: 2007, leagueId: "48571"}), false);
    assert.equal(await laterSeasonSite({season: 2007, leagueId: "48571"}), false);
    assert.equal(nextAsks(), 1);
    assert.ok(stored().some((name) => name.includes("laterSite.2007")));
    setUp({year: 2011, end: OVER, next: {error: {$t: "Invalid league"}}});
    assert.equal(await laterSeasonSite({season: 2011, leagueId: "48571"}), false);
    assert.ok(stored().some((name) => name.includes("laterSite.2011")));
    setUp({year: 2013, end: OVER, next: new TypeError("Load failed")});
    assert.equal(await laterSeasonSite({season: 2013, leagueId: "48571"}), false);
    assert.ok(!stored().some((name) => name.includes("laterSite.2013")));
});

test("a closed screen says so, linking to itself on the next season's site; placeholders only while anything is waited for", async () => {
    setUp({year: 2015, end: OVER, next: LEAGUE});
    const page = (year) => `https://www44.myfantasyleague.com/${year}/options?L=48571&O=257`;
    const mount = {innerHTML: ""};
    let shown = 0;
    assert.equal(await seasonClosed({season: "2015", leagueId: "48571"}, {mount, show: () => shown++, page}), true);
    assert.ok(shown >= 1);
    assert.equal(mount.innerHTML, closedMarkup("2015", page(2016)));
    assert.match(mount.innerHTML, /The 2015 season is over\. Moves are made on the <a href="https:\/\/www44\.myfantasyleague\.com\/2016\/options\?[^"]*O&#x3D;257">2016 site<\/a>\./);
    // in season, with the day's facts stored, the screen is left as it was: nothing waited for
    setUp({year: 2018, end: AHEAD, next: LEAGUE});
    await laterSeasonSite({season: 2018, leagueId: "48571"});
    const open = {innerHTML: "as drawn"};
    assert.equal(await seasonClosed({season: "2018", leagueId: "48571"}, {mount: open, show: () => {}, page}), false);
    assert.equal(open.innerHTML, "as drawn");
});
