// jobs/mfl-check.mjs: on the saved pages and exports every read is as v2 expects, and a page or
// export MFL changed is named, and one MFL didn't give this time is named apart from a change.

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {checkShape} from "../site/v2/lib/shapes.js";
import {exportSection} from "../site/v2/lib/mfl.js";
import {checkMfl, missKey, pageChecks} from "../jobs/mfl-check.mjs";
import {fixedPages} from "../site/capture/capture-model.js";

const fixtures = join(import.meta.dirname, "fixtures");
const fixture = (name) => readFileSync(join(fixtures, name), "utf8");

// each saved export's section, as tests/export-shapes.test.mjs finds them
const sections = new Map();
for (const file of readdirSync(fixtures).filter((name) => name.endsWith(".json"))) {
    for (const [section, body] of Object.entries(JSON.parse(fixture(file)))) {
        if (!sections.has(section) && body && typeof body === "object") {
            sections.set(section, body);
        }
    }
}
// none saved: as docs/mfl.md has them
sections.set("pendingWaivers", {blindBidWaiverRequest: {round: "1", addsDrops: "13753_1_16619"}});
sections.set("pendingTrades", {pendingTrade: [{trade_id: "9", offeringteam: "0003", offeredto: "0001", will_give_up: "13604,", will_receive: "14800,"}]});
sections.set("playoffBrackets", {playoffBracket: [{id: "1"}]});
sections.set("projectedScores", {playerScore: [{id: "13593", score: "18.5"}]});

const asked = [];
// as the job reads each: the section its answer comes in (the year to date's weekly results, allWeeklyResults)
function savedExport({type, params}) {
    const section = exportSection(type, params);
    asked.push(type);
    if (!sections.has(section)) {
        throw new Error(`no saved ${section}`);
    }
    return checkShape(section, structuredClone(sections.get(section)));
}

// the saved member pages (the clone's team 0001), by the path the check asks for; the clone has no
// past seasons, so its series page has no rows, and the real league's is read in its place
function savedPage(path) {
    const url = new URL(path, "https://www44.myfantasyleague.com");
    const params = url.searchParams;
    const name = (/\/([^/]+)$/.exec(url.pathname) || [])[1];
    const file = name === "options" && params.get("O") === "171" ? "history-series-0005.html"
        : name === "options" ? `pages/member/options-O${params.get("O")}${params.get("FRANCHISE") ? "-propose" : ""}.html`
        : name === "csetup" ? `pages/member/csetup-${params.get("C")}.html`
            : name === "view_news_article" ? "article-rotowire642709.html"
                : name === "live_stats_05.txt" ? "live-stats-w5.txt"
                    : name === "live_proj_06.txt" ? "live-proj-w6.txt"
                        : name === "50965_chat.xml" ? "chat.xml"
                            : name === "picker.js" ? "../../tools/verify/screens/picker.js"
                            : name === "board_show.pl" ? "pages/member/mb-board_show.html"
                            : `pages/member/${name}.html`;
    return {status: 200, body: fixture(file)};
}

const CONTEXT = {season: 2026, leagueId: "50965", franchise: "0001", partner: "0002", playerId: "13593", inSeason: true};
const pages = [];
const referred = [];
const run = (context = CONTEXT, {exportRead = savedExport, pageRead = savedPage} = {}) => checkMfl(context, {exportRead, pageRead: (path, {referer} = {}) => {
    pages.push(path);
    if (referer) {
        referred.push([path, referer]);
    }
    return pageRead(path);
}});

test("on the saved pages and exports, every read is as v2 expects", async () => {
    asked.length = 0;
    pages.length = 0;
    const result = await run();
    assert.deepEqual(result.changed, []);
    assert.deepEqual(result.unchecked, []);
    assert.equal(result.count, asked.length + pages.length);
    // the week is the live scoring's, so the stats feed is week 5's and the projections week 6's
    assert.ok(pages.includes("/fflnetdynamic2026/live_stats_05.txt") && pages.includes("/fflnetdynamic2026/live_proj_06.txt"));
    // and the article the player's page names
    assert.ok(pages.includes("/2026/view_news_article?L=50965&ID=rotowire644769"), pages.join("\n"));
    assert.ok(pages.includes("/2026/options?L=50965&O=05&FRANCHISE=0001,0002"));
    // the feeds as MFL's pages ask for them, from one of its pages; the pages as a member opens them
    assert.deepEqual(referred.map(([path]) => path), ["/fflnetdynamic2026/live_stats_05.txt", "/fflnetdynamic2026/live_proj_06.txt", "/fflnetdynamic2026/50965_chat.xml"]);
    assert.ok(referred.every(([, referer]) => referer === "/2026/home/50965"));
});

test("a page that isn't the one v2 reads is named as changed, by what it is and where", async () => {
    const other = fixture("pages/guest/home.html");
    const {changed, unchecked} = await run(CONTEXT, {pageRead: () => ({status: 200, body: other})});
    assert.deepEqual(unchecked, []);
    assert.ok(changed.includes("Add/Drop (/2026/add_drop?L=50965): v2 can't read it"), changed.join("\n"));
    assert.ok(changed.some((item) => item.startsWith("the chat feed")));
    // the article is found on the player's page, so without one it isn't asked for
    assert.ok(!changed.some((item) => item.startsWith("a news article")));
});

test("a missing field or a page gone is a change; a refusal, an error or MFL's home page is unchecked, not a change", async () => {
    const exportRead = (each) => {
        if (each.type === "futureDraftPicks") {
            return checkShape("futureDraftPicks", {franchise: [{futureDraftPick: [{year: "2027", round: "1"}]}]});
        }
        if (each.type === "rules") {
            throw Object.assign(new Error("Couldn't load rules: HTTP 404"), {status: 404});
        }
        if (each.type === "schedule") {
            throw Object.assign(new Error("Couldn't load schedule: HTTP 429"), {status: 429});
        }
        return savedExport(each);
    };
    const pageRead = (path) => {
        if (path.includes("O=101")) {
            return {status: 404, body: ""};
        }
        if (path.includes("O=194")) {
            return {status: 500, body: ""};
        }
        if (path.includes("O=208")) {
            throw new Error("MFL turned it away with its home page 3 times");
        }
        if (path.includes("O=09")) {
            return {status: 200, body: "<title>MyFantasyLeague Home Page</title>"};
        }
        return savedPage(path);
    };
    const {changed, unchecked} = await run(CONTEXT, {exportRead, pageRead});
    assert.deepEqual(changed, ["Couldn't load rules: HTTP 404", "Couldn't load futureDraftPicks: MFL's export has changed: franchise 1 has no id",
        "Power Rankings (/2026/options?L=50965&O=101): MFL answered HTTP 404"]);
    assert.deepEqual(unchecked.map((item) => item.text), ["Couldn't load schedule: HTTP 429", "Couldn't load League Rules: MFL sent its own home page instead",
        "Couldn't load League Champions: HTTP 500", "Couldn't load Career Records: MFL turned it away with its home page 3 times"]);
    // each named by what it read, apart from why, so two reads of one export are told apart
    assert.deepEqual(unchecked.map((item) => item.read.split(" ")[0]), ["export", "page", "page", "page"]);
    assert.equal(new Set(unchecked.map((item) => item.read)).size, 4);
});

test("Lineup's refusal in place of the form is as v2 takes it, not a change", async () => {
    const refusal = fixture("lineup-refused-2025.html");
    const {changed} = await run(CONTEXT, {pageRead: (path) => (path.includes("/lineup?") ? {status: 200, body: refusal} : savedPage(path))});
    assert.deepEqual(changed, []);
});

test("MFL's refusal when the teams' right is taken away, in place of Add/Drop, IR or Trades, is as v2 takes it, not a change", async () => {
    const refused = {"/add_drop?": "add-refused-2025.html", "O=18": "ir-refused-2025.html", "O=05": "trades-refused-2025.html"};
    const pageRead = (path) => {
        const name = Object.entries(refused).find(([part]) => new RegExp(part.replace("?", "\\?")).test(path));
        return name ? {status: 200, body: fixture(name[1])} : savedPage(path);
    };
    const {changed} = await run(CONTEXT, {pageRead});
    assert.deepEqual(changed, []);
});

test("Trades closed, MFL's note in place of the teams to trade with, is as v2 takes it; with neither it's a change", async () => {
    const page = fixture("pages/member/options-O05.html");
    const form = /<form action="options" method="post">\s*<h3>Select Franchise[\s\S]*?<\/form>/;
    assert.match(page, form);
    const trades = (body) => (path) => (/O=05$/.test(path) ? {status: 200, body} : savedPage(path));
    const closed = await run(CONTEXT, {pageRead: trades(page.replace(form, '<h3 class="warning">Note: Trades Are Not Allowed Now According To Your <a href="options?L=50965&O=123">League Calendar</a>'))});
    assert.deepEqual(closed.changed, []);
    const neither = await run(CONTEXT, {pageRead: trades(page.replace(form, ""))});
    assert.deepEqual(neither.changed, ["Trades (/2026/options?L=50965&O=05): v2 can't read it"]);
});

test("without the login's team, only the exports; out of season, nothing of a week", async () => {
    pages.length = 0;
    asked.length = 0;
    await run({...CONTEXT, franchise: null});
    assert.deepEqual(pages, []);
    assert.ok(asked.includes("liveScoring"));
    asked.length = 0;
    await run({...CONTEXT, inSeason: false});
    assert.ok(!asked.some((type) => ["liveScoring", "projectedScores", "nflSchedule"].includes(type)), asked.join());
    assert.ok(!pages.some((path) => /live_/.test(path)), pages.join("\n"));
});

test("each page is saved under its own name, the capture bookmark's where it saves the page too", async () => {
    const list = await pageChecks({...CONTEXT, week: 6});
    const names = list.map((each) => each.name);
    assert.equal(new Set(names).size, names.length);
    const captured = fixedPages({season: "2026", leagueId: "50965", franchiseId: "0001"});
    for (const each of list) {
        const name = each.name.replace(/\.html$/, "");
        const same = Object.entries(captured).find(([, path]) => `/2026/${path}` === each.path);
        assert.ok(!same || same[0] === name, `${each.what}: ${name}, the bookmark's ${same && same[0]}`);
    }
});

// the run's files are public: a page of the commissioner's own team (its pending bids and offers,
// its settings), or of what only members see, is saved only from a league other than the real one
test("which pages show what only members see is decided for each", async () => {
    const list = await pageChecks({...CONTEXT, week: 6});
    assert.deepEqual(list.filter((each) => each.members).map((each) => each.name), ["add_drop.html", "options-O257.html", "options-O18.html", "options-O05.html",
        "options-O05-propose.html", "lineup.html", "processed_waivers.html", "csetup-SKIN.html", "mb-board_show.html", "csetup-FCUSTOM.html", "chat.xml"]);
});

test("a page v2 can't read is offered to keep, and its flag says when it was kept", async () => {
    const offered = [];
    const other = fixture("pages/guest/home.html");
    const {changed} = await checkMfl(CONTEXT, {exportRead: savedExport, pageRead: (path) => (path.includes("O=101") ? {status: 200, body: other} : savedPage(path)),
        keep: (page, answer, unread) => {
            offered.push([page.name, unread]);
            return unread;
        }});
    assert.deepEqual(changed, ["Power Rankings (/2026/options?L=50965&O=101): v2 can't read it; MFL's page is saved on the run"]);
    assert.ok(offered.some(([name, unread]) => name === "add_drop.html" && !unread));
    assert.ok(offered.some(([name, unread]) => name === "options-O101.html" && unread));
});

test("MFL's picker script is checked against the saved copy add-form.js follows", async () => {
    const {samePicker} = await import("../jobs/mfl-check.mjs");
    const saved = readFileSync(join(import.meta.dirname, "..", "tools", "verify", "screens", "picker.js"), "utf8");
    assert.equal(samePicker(saved), true);
    assert.equal(samePicker(saved.replace(/\n {4}\n/g, "\n\n")), true, "whitespace aside");
    assert.equal(samePicker(saved.replace('pos_star = player_name.indexOf("!");', 'pos_star = player_name.indexOf("~");')), false);
    assert.equal(samePicker(saved.replace("pidf.value = idx == -1", "pidf.value = idx < 0")), false);
    assert.equal(samePicker(""), false);
});

test("a read missed is known by its name, less a week's number, so a refusal lasting into the next week is still a second miss", () => {
    assert.equal(missKey({name: "live_stats_05.txt", what: "the live stats feed for week 5"}), "live_stats.txt");
    assert.equal(missKey({name: "options-O208.html", what: "Career Records"}), "options-O208.html");
    assert.equal(missKey({what: "Add/Drop"}), "Add/Drop");
});
