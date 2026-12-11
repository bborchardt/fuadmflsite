// Home's wiring (ui/home.js), drawn in jsdom against the clone league's saved exports, the ones the
// browser harness serves (tools/verify/screens/): which panels each viewer gets, what they keep, and
// when the commissioner's late-run alert reads GitHub. What each panel says is home-model.js's, tested
// in home.test.mjs.

import {mock, test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync, existsSync} from "node:fs";
import {parseHTML} from "./fixtures/dom.mjs";

const ORIGIN = "https://www44.myfantasyleague.com";
const LEAGUE = "50965";
const SCREENS = new URL("../tools/verify/screens/", import.meta.url);
const FIXTURES = new URL("./fixtures/", import.meta.url);
const read = (base, name) => readFileSync(new URL(name, base), "utf8");
const HOUR = 60 * 60 * 1000;
// the clone's week 6, as the browser harness's clock (screens.py NOW)
const NOW = Date.parse("2026-10-18T18:30:00Z");
const DATA_BASE = "https://bborchardt.github.io/fuadmflsite/data/";
const GITHUB = "https://api.github.com/";
// GitHub's list with the daily job's last scheduled run at `at` (ms)
const runsAt = (at) => JSON.stringify({total_count: 1, workflow_runs: [{event: "schedule", status: "completed", conclusion: "success", created_at: new Date(at).toISOString()}]});

const page = read(SCREENS, "home.html");
const leagueExport = JSON.parse(read(SCREENS, "league.json")).league;
// what the page keeps (localStorage), kept across pages only where a test says
let items = new Map();
// A fresh page of MFL's Home, as the browser globals home.js reads: each drawn Home leaves listeners
// on its page (ui/back.js), so a page is drawn on once. MFL's page sets franchise_id and the rest in
// scripts, which don't run here.
function freshPage(franchiseId, {commishLink = true} = {}) {
    const {window, document} = parseHTML(page, {url: `${ORIGIN}/2026/home/${LEAGUE}`});
    const storage = {
        getItem: (key) => (items.has(key) ? items.get(key) : null),
        setItem: (key, value) => items.set(key, String(value)),
        removeItem: (key) => items.delete(key)
    };
    // jsdom's own can't be replaced; Object.keys() lists what's kept, as the store's sweep reads it
    Object.defineProperty(window, "localStorage", {value: new Proxy(storage, {
        ownKeys: () => [...items.keys()],
        getOwnPropertyDescriptor: (target, key) => (items.has(key) ? {enumerable: true, configurable: true, value: items.get(key)} : Reflect.getOwnPropertyDescriptor(target, key))
    })});
    Object.assign(window, {
        league_id: LEAGUE, year: "2026", completedWeek: 5, liveScoringWeek: 6, franchise_id: franchiseId || undefined,
        franchiseDatabase: Object.fromEntries(leagueExport.franchises.franchise.map((team) => [`fid_${team.id}`, {id: team.id, name: team.name}]))
    });
    if (!commishLink) {
        document.querySelectorAll('a[href*="BECOME=0000"]').forEach((link) => link.remove());
    }
    for (const name of ["window", "document", "location", "localStorage", "HTMLElement", "Node", "DOMParser", "CustomEvent", "Event", "MutationObserver"]) {
        globalThis[name] = name === "window" ? window : window[name];
    }
    return window;
}

// what a request answers: the clone's saved exports by TYPE (and W, as screens.py names them), its
// chat and board, and GitHub's runs from `github`; anything else is a 404
const EXPORTS = {nflSchedule: "nflSchedule-W6.json", liveScoring: "liveScoring-W6.json", projectedScores: "projectedScores-W6.json", weeklyResults: "weeklyResults-W5.json"};
const ranAt = (at) => () => new Response(runsAt(at), {status: 200, headers: {"content-type": "application/json"}});
// 30 hours back is on time; the alert is for more than 36
let github = ranAt(NOW - 30 * HOUR);
const requests = [];
globalThis.fetch = async (input) => {
    const url = new URL(String(input), ORIGIN);
    requests.push(url.href);
    if (url.href.startsWith(GITHUB)) {
        return github();
    }
    if (url.pathname.endsWith("/export")) {
        const type = url.searchParams.get("TYPE");
        const name = type === "weeklyResults" && url.searchParams.get("W") === "YTD" ? "weeklyResults-YTD.json" : EXPORTS[type] || `${type}.json`;
        return existsSync(new URL(name, SCREENS))
            ? new Response(read(SCREENS, name), {status: 200, headers: {"content-type": "application/json"}})
            : new Response(JSON.stringify({error: {$t: "not saved"}}), {status: 200, headers: {"content-type": "application/json"}});
    }
    if (url.pathname.endsWith("_chat.xml")) {
        return new Response(read(FIXTURES, "chat.xml"), {status: 200, headers: {"content-type": "text/xml"}});
    }
    if (url.pathname.endsWith("/mb/board_show.pl")) {
        // a member's page marks what they haven't read (the commissioner's as saved, both topics unread,
        // the first made read)
        const page = globalThis.window.franchise_id ? read(FIXTURES, "pages/commish/mb-board_show.html").replace("title='Old/Unread'", "title='Old/Read'")
            : read(FIXTURES, "pages/guest/mb-board_show.html");
        return new Response(page, {status: 200, headers: {"content-type": "text/html"}});
    }
    return new Response("", {status: 404});
};

// MFL's chat polls every 15 seconds: no timer runs unless a test moves the clock on
mock.timers.enable({apis: ["Date", "setTimeout"], now: NOW});
freshPage(null);
const {drawHome} = await import("../site/v2/ui/home.js");
const {loadLeague, pageContext} = await import("../site/v2/ui/app.js");

const links = {lineup: "#lineup", add: "#add", drop: "#drop", ir: "#ir", trades: "#trades", team: (id) => `#team-${id}`};
// one league for every page, as app.js shares one between panels
let built = null;
const league = () => {
    built = built || loadLeague(pageContext(globalThis.window.location));
    return built;
};
const quiet = async (run) => {
    const {warn, error} = console;
    const logged = [];
    console.warn = (...args) => logged.push(args);
    console.error = (...args) => logged.push(args);
    try {
        return await run(logged);
    } finally {
        Object.assign(console, {warn, error});
    }
};
// settled: every panel has drawn from its load, and anything chained on it has run
const settle = async () => {
    for (let i = 0; i < 20; i += 1) {
        await new Promise((resolve) => setImmediate(resolve));
    }
};

// Home drawn for `franchiseId` (null: logged out) on a fresh page; `commishLink` false takes MFL's
// Become Commissioner link out, as on a member's page
async function home(franchiseId, {commishLink = franchiseId !== null} = {}) {
    const window = freshPage(franchiseId, {commishLink});
    requests.length = 0;
    const drawn = drawHome({context: pageContext(window.location), franchiseId, league, links, dataBase: DATA_BASE});
    await drawn.shown;
    await settle();
    return {root: drawn.root, window};
}
const headings = (root) => [...root.querySelectorAll("section")].map((section) => section.getAttribute("aria-label"));
const githubReads = () => requests.filter((url) => url.startsWith(GITHUB)).length;
// what's kept under `name`, whatever league the store adds to it
const kept = (name) => {
    const key = [...items.keys()].find((found) => found.startsWith(`${name}@`));
    return key ? JSON.parse(items.get(key)) : null;
};
const LATE = /haven’t run on schedule/;
const alertTitles = (root) => [...root.querySelectorAll(".fuad-home-alerts .fuad-row-title")].map((title) => title.textContent);
const later = (ms) => mock.timers.setTime(Date.now() + ms);
// Home shown again, as Back to it from the browser's cache is (ui/back.js)
const backTo = async (window) => {
    window.document.documentElement.classList.add("fuad-home-on");
    const event = new window.Event("pageshow");
    Object.defineProperty(event, "persisted", {value: true});
    window.dispatchEvent(event);
    await settle();
};
const fresh = (respond = ranAt(NOW - 30 * HOUR)) => {
    items = new Map();
    github = respond;
    mock.timers.setTime(NOW);
};

test("a guest gets no alerts or chat, the board from its page, and no read of GitHub", () => quiet(async () => {
    fresh();
    const {root} = await home(null);
    assert.deepEqual(headings(root), ["League alerts", "Message board", "Coming up", "Recent moves"]);
    assert.ok(requests.some((url) => url.includes("/mb/board_show.pl")));
    for (const name of ["fuad.home.league.2026.guest", "fuad.home.board.2026.guest.page", "fuad.home.dates.2026.guest", "fuad.home.recent.2026"]) {
        assert.ok(kept(name), name);
    }
    assert.equal(githubReads(), 0);
}));

test("a member gets My alerts and chat, each kept, and no read of GitHub", () => quiet(async () => {
    fresh(ranAt(NOW - 40 * HOUR));
    const {root} = await home("0003", {commishLink: false});
    assert.deepEqual(headings(root), ["My alerts", "League alerts", "Message board", "Coming up", "Chat", "Recent moves"]);
    for (const name of ["fuad.home.myAlerts.2026.0003", "fuad.home.league.2026.0003", "fuad.home.chat.2026.0003", "fuad.home.board.2026.0003.page", "fuad.home.dates.2026.member"]) {
        assert.ok(kept(name), name);
    }
    // the board from its page, once for the panel and My alerts' contracts link, not the export
    assert.equal(requests.filter((url) => url.includes("/mb/board_show.pl")).length, 1);
    assert.ok(!requests.some((url) => url.includes("TYPE=messageBoard")));
    const unread = [...root.querySelectorAll(".fuad-home-board .fuad-topic.fuad-unread")].map((link) => link.textContent);
    assert.ok(unread.length > 0 && unread.every((text) => text.includes("(unread)")), unread.join(" | "));
    assert.ok(root.querySelectorAll(".fuad-home-board .fuad-topic:not(.fuad-unread)").length > 0);
    assert.equal(root.querySelector(".fuad-home-alerts .fuad-panel-body").textContent.trim(), "All clear.");
    assert.equal(githubReads(), 0);
}));

test("0000's My alerts has Load results and no team's alerts, and reads the daily job's last run", () => quiet(async () => {
    fresh();
    const {root} = await home("0000");
    const alerts = root.querySelector(".fuad-home-alerts");
    assert.ok(alerts.querySelector(".fuad-load-open"));
    assert.match(alerts.textContent, /Alerts are for members’ teams\./);
    assert.equal(githubReads(), 1);
    assert.deepEqual(alertTitles(root), []);
    assert.deepEqual(kept("fuad.home.dailyRun").value, {at: (NOW - 30 * HOUR) / 1000});
}));

test("the commissioner's own team is told of a late run first in My alerts, and it isn't in the saved copy", () => quiet(async () => {
    fresh(ranAt(NOW - 40 * HOUR));
    const {root} = await home("0001");
    assert.equal(githubReads(), 1);
    assert.match(alertTitles(root)[0], LATE);
    assert.match(root.querySelector(".fuad-home-alerts .fuad-alert").href, /daily\.yml$/);
    assert.doesNotMatch(JSON.stringify(kept("fuad.home.myAlerts.2026.0001").value), LATE);
}));

test("a reading on time is used for 6 hours, a late one for an hour, and GitHub isn't asked for an hour after a failed read", () => quiet(async (logged) => {
    fresh();
    await home("0000");
    later(6 * HOUR - 1);
    await home("0000");
    assert.equal(githubReads(), 0);
    later(1);
    await home("0000");
    assert.equal(githubReads(), 1);

    fresh(ranAt(NOW - 40 * HOUR));
    await home("0000");
    later(HOUR - 1);
    await home("0000");
    assert.equal(githubReads(), 0);
    later(1);
    await home("0000");
    assert.equal(githubReads(), 1);

    fresh(() => new Response("", {status: 500}));
    await home("0000");
    assert.equal(githubReads(), 1);
    assert.ok(logged.some((args) => /couldn't check the daily chores/.test(args[0])));
    later(HOUR - 1);
    await home("0000");
    assert.equal(githubReads(), 0);
    later(1);
    await home("0000");
    assert.equal(githubReads(), 1);
}));

test("a late reading older than 6 hours isn't shown when GitHub can't be read", () => quiet(async () => {
    fresh(ranAt(NOW - 40 * HOUR));
    const first = await home("0000");
    assert.match(alertTitles(first.root)[0], LATE);
    github = () => Promise.reject(new TypeError("Failed to fetch"));
    later(6 * HOUR);
    const {root} = await home("0000");
    assert.equal(githubReads(), 1);
    assert.deepEqual(alertTitles(root), []);
}));

test("shown again, every panel loads again, and the alert goes once a new reading says the job ran, with one read at a time", () => quiet(async () => {
    fresh(ranAt(NOW - 40 * HOUR));
    const {root, window} = await home("0001");
    assert.match(alertTitles(root)[0], LATE);
    // a read still on its way when Home is shown again isn't asked twice
    let answer;
    github = () => new Promise((resolve) => {
        answer = resolve;
    });
    later(HOUR);
    requests.length = 0;
    await backTo(window);
    assert.ok(requests.some((url) => url.includes("TYPE=pendingWaivers")), "My alerts loads again");
    assert.ok(requests.some((url) => url.includes("_chat.xml")), "chat loads again");
    assert.equal(githubReads(), 1);
    later(3 * 60 * 1000);
    await backTo(window);
    assert.equal(githubReads(), 1);
    assert.match(alertTitles(root)[0], LATE);
    answer(ranAt(Date.now() - HOUR)());
    await settle();
    assert.equal(alertTitles(root).some((title) => LATE.test(title)), false);
}));
