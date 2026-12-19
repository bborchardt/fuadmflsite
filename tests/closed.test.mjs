// Lineup and Moves in place of a season that can't be used (ui/closed.js): one the league has renewed
// from, sending members on to the newest, and Lineup once its championship week is over. A read that
// fails leaves the screen to draw as ever.

import {afterEach, beforeEach, test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {newerSeason, seasonFacts} from "../site/v2/ui/context.js";
import {seasonClosed} from "../site/v2/ui/closed.js";
import {RIGHT_CLOSED} from "../site/v2/ui/moves-model.js";

const fuad2025 = JSON.parse(readFileSync(new URL("../tools/verify/screens/2025/league.json", import.meta.url), "utf8"));
const at = (iso) => Date.parse(iso) / 1000;

let answers;
const realFetch = globalThis.fetch;
beforeEach(() => {
    const items = new Map();
    globalThis.window = {
        location: {origin: "https://www44.myfantasyleague.com", pathname: "/2025/home/48571"},
        localStorage: {getItem: (key) => (items.has(key) ? items.get(key) : null), setItem: (key, value) => items.set(key, String(value))}
    };
    answers = {};
    globalThis.fetch = async (url) => {
        const type = new URL(url).searchParams.get("TYPE");
        const answer = answers[type];
        if (typeof answer === "number") {
            return new Response("", {status: answer});
        }
        return new Response(JSON.stringify(answer === undefined ? {error: "none here"} : answer), {status: 200});
    };
});
afterEach(() => {
    globalThis.fetch = realFetch;
    delete globalThis.window;
});

test("the newest season the league's export lists after this one, with MFL's address for it", () => {
    assert.deepEqual(newerSeason(fuad2025.league, 2025), {year: 2026, url: "https://www44.myfantasyleague.com/2026/home/48571"});
    assert.equal(newerSeason(fuad2025.league, 2026), null);
    const two = {history: {league: [{year: "2025"}, {year: "2027", url: "https://www44.myfantasyleague.com/2027/home/48571"}, {year: "2026"}]}};
    assert.equal(newerSeason(two, 2025).year, 2027);
    // a league in its first season: one entry, or none
    assert.equal(newerSeason({history: {league: {year: "2026"}}}, 2026), null);
    assert.equal(newerSeason({}, 2026), null);
});

test("a renewed season's Lineup and Moves send members on to the newest", async () => {
    answers.league = fuad2025;
    const context = {season: 2025, leagueId: "48571"};
    assert.equal(await seasonClosed(context, "Lineup"),
        '<section class="fuad-panel fuad-closed-note"><span>The 2025 season is over. Lineups are set on the <a href="https://www44.myfantasyleague.com/2026/home/48571">2026 site</a>.</span></section>');
    assert.match(await seasonClosed(context, "Moves"), /The 2025 season is over\. Moves are made on the <a href="https:\/\/www44\.myfantasyleague\.com\/2026\/home\/48571">2026 site<\/a>\./);
});

test("the season's Lineup once its championship week is over; Moves stay open for drops and trades", async () => {
    // 2025's export as a newest season's, 2024's (pageFetch keeps one answer per address): nothing after it
    const league = {...fuad2025.league};
    delete league.history;
    answers.league = {...fuad2025, league};
    answers.nflSchedule = {nflSchedule: {matchup: [{kickoff: String(at("2024-09-06T00:20:00Z"))}, {kickoff: String(at("2025-01-05T21:25:00Z"))}]}};
    const context = {season: 2024, leagueId: "48571"};
    // by the facts' last copy, not waited for: none yet, so Lineup draws
    assert.equal(await seasonClosed(context, "Lineup"), null);
    await seasonFacts(context);
    assert.equal(await seasonClosed(context, "Lineup"), '<section class="fuad-panel fuad-closed-note"><span>The 2024 season is over.</span></section>');
    assert.equal(await seasonClosed(context, "Moves"), null);
});

test("a read that fails leaves the screen to draw", async () => {
    answers.league = 503;
    answers.nflSchedule = 503;
    assert.equal(await seasonClosed({season: 2023, leagueId: "48571"}, "Lineup"), null);
    assert.equal(await seasonClosed({season: 2023, leagueId: "48571"}, "Moves"), null);
});

test("each right's note is for a refusal MFL's pages give", () => {
    assert.deepEqual(Object.keys(RIGHT_CLOSED).sort(), ["Injured Reserve", "Player Add", "Trading"]);
});
