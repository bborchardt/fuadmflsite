// Moves on a past season's site (ui/season-closed.js): closed once the league has the next season's
// site, which MFL answers 404 for until it's made. Each test its own season, as pageFetch keeps one
// answer per address for the page's life.

import {afterEach, beforeEach, test} from "node:test";
import assert from "node:assert/strict";
import {closedMarkup, laterSeasonSite, seasonClosed} from "../site/v2/ui/season-closed.js";

let answer;
let asked;
const realFetch = globalThis.fetch;
beforeEach(() => {
    const items = new Map();
    globalThis.window = {
        location: {origin: "https://www44.myfantasyleague.com", pathname: "/2025/home/48571"},
        localStorage: {getItem: (key) => (items.has(key) ? items.get(key) : null), setItem: (key, value) => items.set(key, String(value)), removeItem: (key) => items.delete(key)}
    };
    asked = [];
    globalThis.fetch = async (url) => {
        asked.push(String(url));
        if (answer instanceof Error) {
            throw answer;
        }
        return typeof answer === "number" ? new Response("<H1>Not Found</H1>", {status: answer}) : new Response(JSON.stringify(answer), {status: 200});
    };
});
afterEach(() => {
    globalThis.fetch = realFetch;
    delete globalThis.window;
});

const LEAGUE = {league: {id: "48571", name: "FUAD", franchises: {count: "1", franchise: [{id: "0001", name: "Mine"}]}}};

test("a later season's site closes this one's moves; asked once a day, of the season after", async () => {
    answer = LEAGUE;
    assert.equal(await laterSeasonSite({season: 2001, leagueId: "48571"}), true);
    assert.match(asked[0], /\/2002\/export\?TYPE=league&L=48571/);
    assert.equal(await laterSeasonSite({season: 2001, leagueId: "48571"}), true);
    assert.equal(asked.length, 1);
});

test("no site for the season after (MFL's 404), or one that can't be told: the moves stay open", async () => {
    answer = 404;
    assert.equal(await laterSeasonSite({season: 2002, leagueId: "48571"}), false);
    answer = 500;
    assert.equal(await laterSeasonSite({season: 2003, leagueId: "48571"}), false);
    answer = new TypeError("Load failed");
    assert.equal(await laterSeasonSite({season: 2004, leagueId: "48571"}), false);
});

test("a closed screen says so, linking to itself on the next season's site", async () => {
    answer = LEAGUE;
    const mount = {innerHTML: ""};
    let shown = 0;
    const page = (year) => `https://www44.myfantasyleague.com/${year}/options?L=48571&O=257`;
    assert.equal(await seasonClosed({season: "2005", leagueId: "48571"}, {mount, show: () => shown++, page}), true);
    assert.equal(shown, 1);
    assert.equal(mount.innerHTML, closedMarkup("2005", page(2006)));
    assert.match(mount.innerHTML, /The 2005 season is over\. Moves are made on the <a href="https:\/\/www44\.myfantasyleague\.com\/2006\/options\?[^"]*O&#x3D;257">2006 site<\/a>\./);
    answer = 404;
    const open = {innerHTML: ""};
    assert.equal(await seasonClosed({season: "2007", leagueId: "48571"}, {mount: open, show: () => {}, page}), false);
    assert.match(open.innerHTML, /fuad-placeholder/);
});
