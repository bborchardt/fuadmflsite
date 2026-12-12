// The daily job's check of what v2 reads from MFL that the chores don't (docs/design.md: Outside
// change): each export through its rules in lib/shapes.js, and each page or feed through v2's own
// reader, as the commissioner's login sees it, which is a member's view of the team it owns. Nothing
// is written; a page's text never leaves the run, as the run's log is public.

import {pathToFileURL} from "node:url";
import {join} from "node:path";
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {mflHomePage} from "./mfl-form.mjs";
import {pageSaver} from "./saved-pages.mjs";
import {networkError} from "./network-error.mjs";

// MFL's page as a browser's parser builds it; MFL's scripts aren't run. jsdom is loaded only by a run
// that checks pages, as it is most of the job's start-up.
const documentOfLoaded = async () => {
    const {JSDOM} = await import("jsdom");
    return (html) => new JSDOM(html).window.document;
};
const scripts = (doc) => [...doc.querySelectorAll("script")].map((script) => script.textContent).join("\n");
const two = (week) => String(week).padStart(2, "0");

// picker.js's two functions ui/add-form.js copies, their whitespace aside, against the saved copy's
const SAVED_PICKER = join(import.meta.dirname, "..", "tools", "verify", "screens", "picker.js");
const pickerParts = (text) => ["picker_select", "picker_locked_check"].map((name) => {
    const start = text.indexOf(`function ${name}(`);
    const end = start < 0 ? -1 : text.indexOf("\nfunction ", start + 1);
    return start < 0 ? null : text.slice(start, end < 0 ? undefined : end).replace(/\s+/g, " ").trim();
});
export function samePicker(text, saved = readFileSync(SAVED_PICKER, "utf8")) {
    const found = pickerParts(text);
    const kept = pickerParts(saved);
    return found.every((part, at) => part !== null && part === kept[at]);
}

// The exports, beyond the chores' own and the live scoring read first for the week: `when` leaves one
// out at a time it has nothing to give. {base: "api"} is MFL's shared host, otherwise the league's.
export function exportChecks({week, inSeason}) {
    return [
        {type: "rules"},
        {type: "schedule"},
        {type: "leagueStandings"},
        {type: "weeklyResults", params: {W: "YTD"}},
        {type: "playoffBrackets"},
        {type: "accounting"},
        {type: "pendingWaivers"},
        {type: "pendingTrades"},
        {type: "messageBoard", params: {COUNT: 20}},
        {type: "draftResults"},
        {type: "futureDraftPicks"},
        {type: "playerScores", params: {W: "YTD"}},
        {type: "nflByeWeeks", base: "api"},
        {type: "topAdds", base: "api"},
        {type: "projectedScores", params: {W: week}, when: inSeason && week > 0},
        {type: "nflSchedule", params: {W: week}, base: "api", when: inSeason && week > 0}
    ].filter((each) => each.when !== false);
}

// The pages and feeds: `path` from the league's host, `read(text, found)` true when v2's readers
// (`uses`, which tests/readers.test.mjs holds to every reader) can read it. `when` as for exports.
// `name` is the file it's saved as, as the capture bookmark names it; `members`, a page with what only
// the league's members see, or the login's own team's (its pending bids and offers, its settings).
export async function pageChecks({season, leagueId, franchise, partner, playerId, week, inSeason}, version = "v2") {
    const documentOf = await documentOfLoaded();
    const ui = (name) => import(pathToFileURL(join(import.meta.dirname, "..", "site", version, "ui", name)).href);
    const [{readPlayerLists}, {readAddPage, PICKER_VERSION}, {readRoster}, {readBidRun}, {lineupForm, lineupRefusal, readLineupPage}, {readProposal, readTradesPage}, {readIRPage},
        {readScoring, readSettings}, {readPowerPage}, {readCareer, readChampions, readSeries}, {readSkinForm}, {readCustomizeForm},
        {readSetupNav}, {readArticle, readPlayerPage}, {readProjections, readStats}, {readChat, pageTopics}, {readRightsRefusal}] = await Promise.all([
        "add-model.js", "add-form.js", "drop-model.js", "bids-model.js", "lineup-model.js", "trades-model.js", "ir-model.js", "rules-model.js",
        "league-model.js", "history-model.js", "looks.js", "width.js", "setup.js", "player-page.js", "live-scoring.js", "home-feeds.js", "moves-model.js"
    ].map(ui));
    const L = encodeURIComponent(leagueId);
    const option = (number, more = "") => `/${season}/options?L=${L}&O=${number}${more}`;
    const onDoc = (read) => (html) => Boolean(read(documentOf(html)));
    return [
        // the form add.js fills as MFL's picker would (ui/add-form.js), the picker's version and set-up
        // included, and the lists it reads; or MFL's refusal when the teams' right is taken away, as
        // add.js has it
        {uses: ["readPlayerLists", "readAddPage", "readRightsRefusal"], what: "Add/Drop", name: "add_drop.html", members: true, path: `/${season}/add_drop?L=${L}`, read: onDoc((doc) => {
            const lists = readPlayerLists(scripts(doc));
            return lists && lists.add.length && readAddPage(doc) || readRightsRefusal(doc, "Player Add");
        })},
        // MFL's picker script at that version, which add-form.js copies: its pick and its bid rule as the
        // saved copy has them, should MFL change them without a new version
        {uses: [], what: "Add/Drop's picker script", name: "picker.js", path: `/picker.js?VERSION=${PICKER_VERSION}`, read: (text) => samePicker(text)},
        {uses: ["readRoster"], what: "Drop Players", name: "options-O257.html", members: true, path: option("257"), read: onDoc((doc) => {
            const select = doc.querySelector("select[name=drop_pid]");
            return readRoster(scripts(doc)) && select && select.form && select.form.elements.OPTION && select.form.elements.OPTION.value === "257";
        })},
        // or MFL's refusal, as for Add/Drop
        {uses: ["readIRPage", "readRightsRefusal"], what: "Injured Reserve", name: "options-O18.html", members: true, path: option("18"), read: onDoc((doc) => readIRPage(doc, franchise) || readRightsRefusal(doc, "Injured Reserve"))},
        // v2 draws Trades with teams to trade with, or MFL's note that trades are closed; with neither it
        // stands aside for MFL's page, as is right for MFL's refusal
        {uses: ["readTradesPage", "readRightsRefusal"], what: "Trades", name: "options-O05.html", members: true, path: option("05"), read: onDoc((doc) => {
            const page = readTradesPage(doc);
            return page && (page.partners.length || page.closed) || readRightsRefusal(doc, "Trading");
        })},
        // or MFL's refusal, as for Trades
        {uses: ["readProposal", "readRightsRefusal"], what: "a trade proposal", name: "options-O05-propose.html", members: true, path: option("05", `&FRANCHISE=${franchise},${partner}`), when: Boolean(partner), read: onDoc((doc) => readProposal(doc, franchise) || readRightsRefusal(doc, "Trading"))},
        // or MFL's refusal in its place, as lineup.js has it (the season over, a roster to fix first)
        {uses: ["readLineupPage"], what: "Submit Lineup", name: "lineup.html", members: true, path: `/${season}/lineup?L=${L}&F=${franchise}`, read: onDoc((doc) => {
            const page = readLineupPage(doc);
            return lineupRefusal(doc) || (lineupForm(doc) && page && page.players.length);
        })},
        {uses: ["readBidRun"], what: "Processed Waivers", name: "processed_waivers.html", members: true, path: `/${season}/processed_waivers?LEAGUE_ID=${L}`, read: (html) => Boolean(readBidRun(documentOf(html).body.innerHTML))},
        {uses: ["readScoring"], what: "League Rules", name: "options-O09.html", path: option("09"), read: onDoc(readScoring)},
        {uses: ["readSettings"], what: "League Settings", name: "options-O26.html", path: option("26"), read: onDoc(readSettings)},
        {uses: ["readPowerPage"], what: "Power Rankings", name: "options-O101.html", path: option("101"), read: (html) => Boolean(readPowerPage(html))},
        {uses: ["readChampions"], what: "League Champions", name: "options-O194.html", path: option("194"), read: (html) => Boolean(readChampions(html))},
        {uses: ["readCareer"], what: "Career Records", name: "options-O208.html", path: option("208"), read: (html) => Boolean(readCareer(html))},
        {uses: ["readSeries"], what: "All-Time Series Records", name: "options-O171.html", path: option("171", `&FID=${franchise}`), read: (html) => Boolean(readSeries(html))},
        {uses: ["readSkinForm", "readSetupNav"], what: "the skin form", name: "csetup-SKIN.html", members: true, path: `/${season}/csetup?L=${L}&C=SKIN`,
            // the team's form offers Commish Choice (-1): without it, every save is taken for the commissioner's
            // session and refused (ui/looks.js saveLook)
            read: onDoc((doc) => {
                const form = readSkinForm(doc);
                return form && form.skins.includes("-1") && readSetupNav(doc.querySelector("#withmenus > span.reportnavigation"));
            })},
        // Home's Message board and its unread marks, from the board's own page as the login sees it
        {uses: ["pageTopics"], what: "the message board", name: "mb-board_show.html", members: true, path: `/${season}/mb/board_show.pl?bid=${season}${L}`,
            read: (html) => Boolean(pageTopics(html, {member: true}))},
        {uses: ["readCustomizeForm"], what: "the customize form", name: "csetup-FCUSTOM.html", members: true, path: `/${season}/csetup?L=${L}&C=FCUSTOM`, read: onDoc(readCustomizeForm)},
        // the player's page names his news, whose first article is read after it
        {uses: ["readPlayerPage"], what: "a player's page", name: "player.html", path: `/${season}/player?L=${L}&P=${encodeURIComponent(playerId)}`, when: Boolean(playerId), read: (html, found) => {
            const player = readPlayerPage(html);
            found.article = player && player.news.length ? player.news[0].id : null;
            return Boolean(player);
        }},
        {uses: ["readArticle"], what: "a news article", name: "view_news_article.html", path: (found) => (found.article ? `/${season}/view_news_article?L=${L}&ID=${encodeURIComponent(found.article)}` : null),
            read: (html) => Boolean(readArticle(html))},
        // the feeds, as MFL's pages ask for them: the stats feed answers 403 without one as referrer
        // (docs/mfl.md). The week before's stats, which are final; this week's may have no games yet
        {uses: ["readStats"], feed: true, what: `the live stats feed for week ${week - 1}`, name: `live_stats_${two(week - 1)}.txt`, path: `/fflnetdynamic${season}/live_stats_${two(week - 1)}.txt`, when: inSeason && week > 1,
            read: (text) => Boolean(readStats(text))},
        {uses: ["readProjections"], feed: true, what: `the projections feed for week ${week}`, name: `live_proj_${two(week)}.txt`, path: `/fflnetdynamic${season}/live_proj_${two(week)}.txt`, when: inSeason && week > 0,
            read: (text) => Boolean(readProjections(text))},
        {uses: ["readChat"], feed: true, what: "the chat feed", name: "chat.xml", members: true, path: `/fflnetdynamic${season}/${L}_chat.xml`, read: (xml) => Boolean(readChat(xml, {viewer: franchise}))}
    ].filter((each) => each.when !== false);
}

// `context`: {season, leagueId, franchise (the login's team), partner (another), playerId (one of the
// team's), inSeason}. `exportRead(check)` resolves to the export's section, checked, or throws
// fetchExport's error; `pageRead(path, {referer})` to {status, body}, or throws when it couldn't be
// asked, `referer` the league's home page's path, to send as the referrer, for a feed.
// `keep(page, answer, changed)`, when given, is told of each page MFL answered, and gives true when it
// kept a copy, which a change's flag then says.
// Resolves to {changed, unchecked, count}: what v2 can't read, and what MFL didn't give this time (a
// refusal, an error, its home page), each flagged by the job. Without a franchise, only the exports.
export async function checkMfl(context, {exportRead, pageRead, version, keep = () => false}) {
    const changed = [];
    // [{read, text}]: `read` which one, apart from why it failed
    const unchecked = [];
    let count = 0;
    // a missing field, or an export MFL no longer has
    const failed = (error, read) => (error.changed || error.status === 404 ? changed.push(error.message) : unchecked.push({read, text: error.message}));
    let week = NaN;
    if (context.inSeason) {
        count++;
        try {
            week = Number((await exportRead({type: "liveScoring", params: {DETAILS: 1}})).week);
        } catch (error) {
            failed(error, "export liveScoring DETAILS");
        }
    }
    const weekly = {...context, week};
    for (const each of exportChecks(weekly)) {
        count++;
        try {
            await exportRead(each);
        } catch (error) {
            // by what it reads, not its values (a week's), which change from one run to the next
            failed(error, `export ${each.type} ${Object.keys(each.params || {}).sort().join(",")}${each.base ? ` ${each.base}` : ""}`);
        }
    }
    const found = {};
    for (const each of context.franchise ? await pageChecks(weekly, version) : []) {
        const path = typeof each.path === "function" ? each.path(found) : each.path;
        if (!path) {
            continue;
        }
        count++;
        let answer;
        try {
            answer = await pageRead(path, each.feed ? {referer: `/${context.season}/home/${encodeURIComponent(context.leagueId)}`} : {});
        } catch (error) {
            unchecked.push({read: `page ${missKey(each)}`, text: `Couldn't load ${each.what}: ${error.message}`});
            continue;
        }
        if (answer.status === 404) {
            changed.push(`${each.what} (${path}): MFL answered HTTP 404`);
        } else if (answer.status !== 200) {
            unchecked.push({read: `page ${missKey(each)}`, text: `Couldn't load ${each.what}: HTTP ${answer.status}`});
        } else if (mflHomePage(answer.body)) {
            unchecked.push({read: `page ${missKey(each)}`, text: `Couldn't load ${each.what}: ${mflHomePage(answer.body)}`});
        } else {
            const read = Boolean(each.read(answer.body, found));
            const kept = keep({...each, path}, answer, !read);
            if (!read) {
                changed.push(`${each.what} (${path}): v2 can't read it${kept ? "; MFL's page is saved on the run" : ""}`);
            }
        }
    }
    return {changed, unchecked, count};
}

// the reads MFL didn't give the last real run, in league-data, so a second miss in a row is flagged
export const MISSED_FILE = "mfl-check-missed.json";

// a read's key among the misses: by its name, less a week's number (live_stats_05.txt), which
// changes from one run to the next
export const missKey = (each) => (each.name || each.what).replace(/_\d+(\.\w+)$/, "$1");

// the misses emptied, when the check doesn't run at all (the run failed before it), so the next
// run's "the last run" is still the one before

export function forgetMisses({dryRun, dataDir, dataIsThisLeagues}) {
    const file = join(dataDir, MISSED_FILE);
    if (dataIsThisLeagues && !dryRun && existsSync(file) && readFileSync(file, "utf8") !== "[]\n") {
        writeFileSync(file, "[]\n");
        return true;
    }
    return false;
}

// What v2 reads from MFL that the chores don't, as the commissioner's own team sees it: a change MFL
// made fails the run before a member meets it. Only the exports without a team of the login's.
export async function run(ctx, {built, rosters, league}) {
    const {dryRun, dataDir, dataIsThisLeagues, log} = ctx;
    // the reads MFL didn't give the last real run; only the league's own runs keep them, as
    // league-data is another league's in a dry run of one
    const file = join(dataDir, MISSED_FILE);
    const own = dataIsThisLeagues && !dryRun;
    const kept = own && existsSync(file) ? readFileSync(file, "utf8") : "[]\n";
    let missedBefore = new Set();
    try {
        missedBefore = new Set(JSON.parse(kept));
    } catch (error) {
        log(`MFL check: ${MISSED_FILE} couldn't be read (${error.message}), so no read counts as missed before; this run rewrites it.`);
    }
    // this run's misses, kept whatever happens: none unless the check runs in full, so "the last run"
    // is always the one before. A throw still rewrites them (its flag commits league-data).
    let missed = [];
    let changed = false;
    try {
        missed = await checkAll(ctx, {built, rosters, league}, missedBefore);
    } finally {
        const text = `${JSON.stringify(missed)}\n`;
        if (own && text !== kept) {
            writeFileSync(file, text);
            changed = true;
        }
    }
    return {changed};
}

// the check itself: what it found, flagged or warned of; returns the reads MFL didn't give
async function checkAll(ctx, {built, rosters, league}, missedBefore) {
    const {lib, session, loggedIn, checkOff, version, season, host, leagueId, log, needsAttention, warning, fetchFrom} = ctx;
    const {API_BASE, asArray} = lib.mfl;
    if (checkOff) {
        return [];
    }
    if (!loggedIn) {
        log("The check of what v2 reads from MFL needs the commissioner login; skipped.");
        return [];
    }
    const entry = session.leagueEntry() || {};
    const franchise = /^\d{4}$/.test(entry.franchise_id || "") && entry.franchise_id !== "0000" ? entry.franchise_id : null;
    if (!franchise) {
        needsAttention("MFL check: the commissioner login owns no team in this league that MFL names, so only the exports were checked, not members' pages.");
    }
    const mine = asArray(rosters.franchise).find((each) => each.id === franchise);
    const context = {season, leagueId, franchise, inSeason: built.started === true && built.seasonOver === false,
        partner: [...built.franchises.keys()].find((id) => id !== franchise) || null,
        playerId: mine ? (asArray(mine.player)[0] || {}).id || null : null};
    const saving = pageSaver(ctx, league);
    const {changed, unchecked, count} = await checkMfl(context, {
        version,
        exportRead: ({type, params = {}, base}) => fetchFrom(base === "api" ? API_BASE : host, type, base === "api" ? params : {L: leagueId, ...params}),
        pageRead: async (path, {referer} = {}) => {
            try {
                const response = await session.ask(`${host}${path}`, {headers: referer ? {...session.headers, Referer: `${host}${referer}`} : session.headers});
                return {status: response.status, body: await response.text(), served: response.url};
            } catch (error) {
                // as the session's page says it: Node's own "fetch failed" reaches the commissioner's email
                throw new Error(error.fromMfl ? error.message : networkError(error));
            }
        },
        keep: saving.keep
    });
    saving.finish(franchise);
    for (const item of changed) {
        needsAttention(`MFL check: ${item}`);
    }
    // a read MFL didn't give is a warning; the same read missed by the last real run too is flagged,
    // as a lasting refusal (a feed answering 403) is a change
    for (const item of unchecked) {
        // MFL's own text may end in a full stop already
        const text = item.text.replace(/[.\s]+$/, "");
        if (missedBefore.has(item.read)) {
            needsAttention(`MFL check: ${text}, as on the last run, so MFL may have changed it.`);
        } else {
            warning(`MFL check: ${text}. Nothing to do if the next run reads it.`);
        }
    }

    log(`MFL check: ${count - changed.length - unchecked.length} of ${count} reads as v2 expects.`);
    return [...new Set(unchecked.map((item) => item.read))].sort();
}
