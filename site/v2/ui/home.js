// Home, rebuilt on MFL's home page: My alerts, League alerts, Chat, Message board, Recent moves and
// Coming up, each panel loading on its own (ui/panel.js). MFL's tabs stay on the page underneath,
// shown again for a home page tab that isn't Home.

import {API_BASE, asArray, exportUrl, fetchExport, httpStatus} from "../lib/mfl.js";
import {pendingGroups} from "../lib/bids.js";
import {TRADE_DEADLINE_WEEK, seasonWeeks} from "../lib/rules.js";
import {clean, esc} from "./html.js";
import {drawPanel, pageChanged} from "./panel.js";
import {MOVES_KEPT, mflFetch, mflSend, pageFetch} from "./page-fetch.js";
import {LEAVE_BETA, leaveBetaHref, withParam} from "../loader.js";
import {cutDownAt} from "../lib/violations.js";
import {addedSince, formLengths, lengthTopics, readFormPost} from "../lib/lengths.js";
import {
    calendarDates,
    comingUp,
    pageContractTopic,
    TOPICS,
    draftDayUnsigned,
    homePhase,
    leagueAlerts,
    lineupProblems,
    myAlerts,
    recentMoves,
    readLastRun,
    repoOf,
    runAlert,
    runsPage,
    runsUrl
} from "./home-model.js";
import {nextBidRun} from "./calendar.js";
import {clock, dayText} from "./format.js";
import {draftPicked, kickoffAt} from "./context.js";
import {BOARD_READ, boardPageKey, boardPanelKey, pageTopics, readChat, tradeOffers} from "./home-feeds.js";
import {onBack} from "./back.js";
import {isTeamOfCommish} from "./looks.js";
import {cached, save, saved} from "./store.js";
import {moveRows} from "./move-rows.js";
import {strict} from "./checked.js";

const CHAT_POLL = 15 * 1000;
// MFL's own chat stops polling after about two hours without posting
const CHAT_IDLE = 2 * 60 * 60 * 1000;
// phones show the newest messages in the page, with no box of their own to trap a swipe, and as many
// more each tap of Older messages
const PHONE_CHAT = 10;
// MFL's own chat box (#chat_text_field) takes 200 characters, and MFL doesn't take a longer message
const CHAT_MAX = 200;
const CHEVRON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>';
const CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"></path></svg>';
const LOCK = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg>';

// a link in MFL's own menu, found by its text, so a page MFL moves still opens
function mflPage(pattern) {
    const link = [...document.querySelectorAll(".myfantasyleague_menu a[href]")].find((a) => pattern.test(clean(a.textContent)));
    return link ? link.href : null;
}

// Each export is fetched once per page, however many panels use it (page-fetch.js); `fresh` reads
// it again, after a post. An optional one resolves to null when it can't be had, but not when MFL
// has changed it: Home's alerts are checks (checked.js). A display panel's read passes `lenient`.
function fetcher({season, leagueId}, {fresh = false} = {}) {
    const host = window.location.origin;
    return (type, params = {}, {base = host, optional = false, check = strict} = {}) => {
        const leagueParams = base === host ? {L: leagueId, ...params} : params;
        const request = fetchExport(exportUrl(base, season, type, leagueParams), type, {fetchImpl: fresh ? mflFetch : pageFetch, init: {cache: "no-store"}, check: check || undefined});
        return optional ? request.catch((error) => {
            if (error && error.changed) {
                throw error;
            }
            console.warn(`[fuad] couldn't load ${type}:`, error);
            return null;
        }) : request;
    };
}

// the weeks' first kickoffs, in seconds, cached for a day; a week MFL hasn't scheduled is left out
async function kickoffs(season, weeks) {
    const found = await Promise.all(weeks.map((week) => kickoffAt(season, week).catch(() => null)));
    return new Map(weeks.map((week, i) => [week, found[i]]).filter(([, at]) => at));
}

function layout(root, {loggedIn}) {
    root.innerHTML = `
    <div class="fuad-home-columns">
        <div class="fuad-home-column">
            ${loggedIn ? '<section class="fuad-home-alerts" aria-label="My alerts"></section>' : ""}
            <section class="fuad-home-league" aria-label="League alerts"></section>
            <section class="fuad-home-board" aria-label="Message board"></section>
            <section class="fuad-home-coming" aria-label="Coming up"></section>
        </div>
        <div class="fuad-home-column">
            ${loggedIn ? '<section class="fuad-home-chat" aria-label="Chat"></section>' : ""}
            <section class="fuad-home-recent" aria-label="Recent moves"></section>
        </div>
    </div>`;
    const find = (name) => root.querySelector(`.fuad-home-${name}`);
    return {alerts: find("alerts"), league: find("league"), board: find("board"), chat: find("chat"), recent: find("recent"), coming: find("coming")};
}

function alertRows(alerts) {
    return `<ul class="fuad-rows">${alerts.map((alert) => {
        const inner = `<span class="fuad-mark fuad-tone-${esc(alert.tone)}" aria-hidden="true">${esc(alert.mark)}</span>
            <span class="fuad-row-text"><span class="fuad-row-title">${esc(alert.title)}</span>${alert.detail ? `<span class="fuad-meta">${esc(alert.detail)}</span>` : ""}</span>`;
        if (alert.action) {
            return `<li><button type="button" class="fuad-alert" data-action="${esc(alert.action)}">${inner}${CHEVRON}</button></li>`;
        }
        return alert.href
            ? `<li><a class="fuad-alert" href="${esc(alert.href)}">${inner}${CHEVRON}</a></li>`
            : `<li><div class="fuad-alert fuad-alert-still">${inner}</div></li>`;
    }).join("")}</ul>`;
}

// the beta's way back, or the offer of one (docs/design.md: previews and the beta)
function betaLine({inBeta, beta}) {
    if (inBeta) {
        return `<p class="fuad-beta-line">You’re using the beta. ${inBeta.feedback ? `<a href="${esc(inBeta.feedback)}">Send feedback</a> · ` : ""}<a href="${esc(leaveBetaHref(window.location))}" ${LEAVE_BETA}>Back to the classic site</a></p>`;
    }
    if (beta) {
        return `<p class="fuad-beta-line">A new version of the league site is in beta. <a href="${esc(withParam(window.location.href, "fuadBeta", "on"))}">Try it</a></p>`;
    }
    return "";
}

function drawChat(mount, {context, franchiseId, teams, refreshes}) {
    const feedUrl = `${window.location.origin}/fflnetdynamic${context.season}/${context.leagueId}_chat.xml`;
    const others = [...teams].filter(([id]) => id !== franchiseId).concat(franchiseId === "0000" ? [] : [["0000", "Commissioner"]]);
    let lastPost = Date.now();
    let timer = null;
    // null until the first draw, so an empty chat still draws its "No messages yet."
    let drawnIds = null;
    let olderButton = null;
    // phones: the oldest message shown once Older messages is tapped, so new ones don't hide it
    let shownFrom = null;
    let shown = [];
    let shownList = null;
    const markOlder = () => {
        const at = shown.findIndex((message) => message.id === shownFrom);
        const start = at >= 0 ? at : Math.max(0, shown.length - PHONE_CHAT);
        [...shownList.children].forEach((node, i) => node.classList.toggle("fuad-chat-older", i < start));
        olderButton.hidden = start === 0;
        return start;
    };
    const load = async () => {
        const response = await mflFetch(feedUrl, {cache: "no-store"});
        if (!response.ok) {
            throw Object.assign(new Error(`the chat feed returned ${httpStatus(response)}`), {status: response.status});
        }
        const messages = readChat(await response.text(), {viewer: franchiseId});
        if (!messages) {
            pageChanged("chat feed");
            throw new Error("MFL's chat feed has changed");
        }
        return messages;
    };
    const showMessages = (messages, list) => {
        const ids = messages.map((message) => message.id).join(",");
        // a refresh started before the card was drawn again answers for a list no longer on the page
        if (!list.isConnected || ids === drawnIds) {
            return;
        }
        drawnIds = ids;
        const today = dayText(Date.now() / 1000);
        list.innerHTML = messages.length
            ? messages.map((message) => {
                const mine = message.from === franchiseId;
                const to = !message.to ? "" : message.to === franchiseId ? "to you" : message.to === "0000" ? "to the commissioner" : `to ${teams.get(message.to) || "a team"}`;
                const when = message.at ? (dayText(message.at) === today ? clock(message.at) : `${dayText(message.at)}, ${clock(message.at)}`) : "";
                // a private one, either way, stands out as MFL's chat colours it
                return `<div class="fuad-chat-message${to ? " fuad-chat-private" : ""}">
                    <div class="fuad-chat-head"><span class="fuad-chat-who"><span class="${mine ? "fuad-chat-mine" : ""}">${esc(teams.get(message.from) || "Commissioner")}</span>${to ? `<span class="fuad-tag">${LOCK}${esc(to)}</span>` : ""}</span><span class="fuad-meta">${esc(when)}</span></div>
                    <div>${esc(message.text)}</div>
                </div>`;
            }).join("")
            : '<p class="fuad-muted fuad-empty">No messages yet.</p>';
        shown = messages;
        shownList = list;
        list.classList.toggle("fuad-chat-list", messages.length > 0);
        list.scrollTop = list.scrollHeight;
        markOlder();
    };
    const render = (messages, body) => {
        drawnIds = null;
        const typed = mount.querySelector("#fuad-chat-input");
        const draft = typed ? {text: typed.value, to: mount.querySelector("#fuad-chat-to").value} : null;
        body.innerHTML = `
        <div class="fuad-chat-scroll"></div>
        <div class="fuad-chat-to"><label for="fuad-chat-to" class="fuad-meta">To</label>
            <select id="fuad-chat-to"><option value="">Everyone</option>${others.map(([id, name]) => `<option value="${esc(id)}">${esc(name)} (private)</option>`).join("")}</select></div>
        <form class="fuad-chat-form">
            <label for="fuad-chat-input" class="fuad-hidden">Message the league</label>
            <input id="fuad-chat-input" placeholder="Message the league" autocomplete="off" maxlength="${CHAT_MAX}">
            <button type="submit" class="fuad-cta">Post</button>
        </form>
        <p class="fuad-result" role="status"></p>`;
        const list = body.querySelector(".fuad-chat-scroll");
        // again if drawPanel rebuilt the heading after a saved copy it couldn't draw
        if (!olderButton || !olderButton.isConnected) {
            olderButton = mount.querySelector(".fuad-chat-older-button");
            olderButton.addEventListener("click", () => {
                const start = markOlder();
                shownFrom = (shown[Math.max(0, start - PHONE_CHAT)] || {}).id || null;
                markOlder();
            });
        }
        const input = body.querySelector("input");
        const to = body.querySelector("select");
        const result = body.querySelector(".fuad-result");
        const placeholder = () => {
            input.placeholder = to.value ? `Message ${teams.get(to.value) || "the commissioner"}` : "Message the league";
        };
        to.addEventListener("change", placeholder);
        if (draft) {
            input.value = draft.text;
            to.value = draft.to;
            placeholder();
        }
        showMessages(messages, list);
        const refresh = () => load().then((fresh) => showMessages(fresh, list)).catch((error) => console.warn("[fuad] couldn't refresh chat:", error));
        body.querySelector("form").addEventListener("submit", async (event) => {
            event.preventDefault();
            const text = input.value.trim();
            if (!text) {
                return;
            }
            const button = body.querySelector("button[type=submit]");
            button.disabled = true;
            result.textContent = "";
            try {
                const url = `${window.location.origin}/${context.season}/chat_save?L=${context.leagueId}&MESSAGE=${encodeURIComponent(text)}&TO_FID=${encodeURIComponent(to.value)}`;
                // only the chat changes, which reads itself again below
                const response = await mflSend(url, {credentials: "same-origin", cache: "no-store"}, {changes: false});
                if (!response.ok) {
                    throw new Error(httpStatus(response));
                }
                input.value = "";
                lastPost = Date.now();
                schedule();
                await refresh();
            } catch (error) {
                console.warn("[fuad] couldn't post to chat:", error);
                result.textContent = "Not sent. Try again.";
            } finally {
                button.disabled = false;
            }
        });
        const schedule = () => {
            clearTimeout(timer);
            timer = setTimeout(function poll() {
                if (Date.now() - lastPost > CHAT_IDLE || !document.documentElement.classList.contains("fuad-home-on")) {
                    timer = null;
                    return;
                }
                if (!document.hidden) {
                    refresh();
                }
                timer = setTimeout(poll, CHAT_POLL);
            }, CHAT_POLL);
        };
        schedule();
    };
    drawPanel(mount, {heading: "Chat", actions: '<button type="button" class="fuad-text-button fuad-chat-older-button" hidden>Older messages</button>', what: "chat", key: `fuad.home.chat.${context.season}.${franchiseId}`, rows: 3, load, render, refreshes, changedByWrites: false});
}

// The board's own page, which a guest can read though not its export, and which marks a member's
// unread topics as the export doesn't: one read for Message board and My alerts' contracts link
// together, kept as briefly as the export was (a topic read takes it out, routes.js)
function boardPageReader(context, franchiseId) {
    const page = `${window.location.origin}/${context.season}/mb/board_show.pl?bid=${encodeURIComponent(`${context.season}${context.leagueId}`)}`;
    const load = async () => {
        const response = await mflFetch(page, {cache: "no-store"});
        if (!response.ok) {
            throw Object.assign(new Error(`the board's page returned ${httpStatus(response)}`), {status: response.status});
        }
        // as many as the export gave, for My alerts' contracts topic; the panel shows the newest
        const topics = pageTopics(await response.text(), {limit: BOARD_READ, member: Boolean(franchiseId)});
        if (!topics) {
            throw new Error("the board's page has no topic list, or its read marks have changed");
        }
        return topics;
    };
    let pending = null;
    return () => {
        pending = pending || cached(boardPageKey(context.season, franchiseId), MOVES_KEPT, load).finally(() => {
            pending = null;
        });
        return pending;
    };
}

function drawBoard(mount, {context, franchiseId, loggedIn, boardTopicsRead, boardHref, threadHref, refreshes}) {
    // MFL's own page, for its formatting, email replies and Preview; its import drops line breaks
    const addHref = `${window.location.origin}/${context.season}/mb/topic_add.pl?bid=${encodeURIComponent(`${context.season}${context.leagueId}`)}`;
    const actions = `${boardHref ? `<a href="${esc(boardHref)}">All topics</a>` : ""}${loggedIn ? `<a class="fuad-chip" href="${esc(addHref)}">New topic</a>` : ""}`;
    // an unread topic is marked as the board's page marks it (topic.js), its word for screen readers
    const render = (topics, body) => {
        body.innerHTML = topics.length
            ? `<ul class="fuad-rows">${topics.map((topic) => `<li><a class="fuad-topic${topic.unread ? " fuad-unread" : ""}" href="${esc(threadHref(topic.id))}"><span class="fuad-row-title">${esc(topic.title)}${topic.unread ? '<span class="fuad-unread-label"> (unread)</span>' : ""}</span><span class="fuad-meta">${esc(topic.when)}</span></a></li>`).join("")}</ul>`
            : '<p class="fuad-muted fuad-empty">No topics yet.</p>';
    };
    drawPanel(mount, {heading: "Message board", actions, what: "the message board", key: boardPanelKey(context.season, franchiseId), load: async () => (await boardTopicsRead()).slice(0, TOPICS), render, refreshes});
}

// `league()` resolves to the league model (app.js), with `raw` holding the exports it was built from.
// `readings(league)` resolves to the contract lengths read from the board, or null. Resolves to
// whether League alerts, which hold the beta's way back, were drawn.
// `dataBase`: where the published franchise snapshots are (Load results' ranked rookie scale)
export function drawHome({context, franchiseId, league, readings = () => Promise.resolve(null), links, inBeta = null, beta = null, dataBase = null}) {
    const member = Boolean(franchiseId && franchiseId !== "0000");
    const loggedIn = Boolean(franchiseId);
    const base = `${window.location.origin}/${context.season}`;
    const exp = fetcher(context);
    const teams = new Map(Object.values(window.franchiseDatabase || {}).filter((team) => team.id && team.id !== "0000").map((team) => [team.id, team.name]));
    const boardHref = mflPage(/^message board$/i) || `${base}/options?L=${context.leagueId}&O=28`;
    const threadHref = (id) => `${base}/options?L=${context.leagueId}&O=28&TOPIC_ID=${encodeURIComponent(id)}`;
    const nowSeconds = () => Date.now() / 1000;
    const boardTopicsRead = boardPageReader(context, franchiseId);

    const root = document.createElement("main");
    root.id = "fuad-home";
    const panels = layout(root, {loggedIn});
    const anchor = document.querySelector(".pagebody") || document.body;
    anchor.prepend(root);

    // every panel's load, again when Home is shown again (ui/back.js)
    const refreshes = [];
    const datesOf = (calendarRead, settingsRead) => Promise.all([calendarRead, settingsRead.then(seasonWeeks)]).then(async ([found, season]) => {
        const weeks = new Set([1, TRADE_DEADLINE_WEEK, ...(season ? [season.playoffsStart, season.championship] : [])]);
        asArray(found && found.event).map((event) => Number(event.start_time)).filter((n) => n > 0 && n < 100).forEach((n) => weeks.add(n));
        const times = await kickoffs(context.season, [...weeks]);
        return {calendar: found, kickoffs: times, weeks: season, dates: calendarDates(found, times)};
    });
    // Coming up shows what it can: a calendar or league settings MFL has changed (logged by strict)
    // leave the dates worked out from them not known, so the season's own dates show with a line
    // saying the rest aren't; a date worked out from part of the calendar could be wrong
    const changed = Symbol("changed");
    const unlessChangedHere = (read) => read.catch((error) => {
        if (error && error.changed) {
            return changed;
        }
        throw error;
    });
    // My alerts' checks go by `dates`, which fails on a change; read again when Home is shown again
    let dates;
    let shownDates;
    const readDates = () => {
        // the calendar needs a login; logged out, Coming up keeps the season's own dates
        const calendar = loggedIn ? exp("calendar", {}, {optional: true}) : Promise.resolve(null);
        const settings = exp("league", {}, {optional: true});
        dates = datesOf(calendar, settings);
        shownDates = Promise.all([unlessChangedHere(calendar), unlessChangedHere(settings)]).then(([found, season]) =>
            datesOf(Promise.resolve(found === changed ? null : found), Promise.resolve(season === changed ? null : season))
                .then((value) => ({...value, unknown: found === changed || season === changed})));
    };
    readDates();
    const comingOf = (read) => read.then(({calendar: found, dates: list, kickoffs: times, weeks, unknown}) =>
        comingUp({dates: list, kickoffs: times, weeks, calendar: found, now: nowSeconds()}).concat(unknown ? [{what: "Other league dates", when: "—"}] : []));
    const coming = () => comingOf(dates);

    // the viewer's players still due a length before the season, read against their posts in the
    // board's contract topics (lib/lengths.js), reaching back as far as the daily job does. `from`: when
    // the form gives way to an add's hour (the cut-down date)
    const lengthsOf = async (built, from) => {
        const due = draftDayUnsigned(built.franchises.get(franchiseId) || {}).map((player) => player.playerId)
            .filter((id) => !from || !addedSince(built, id, from));
        if (!due.length) {
            return {due: [], sent: false, unread: []};
        }
        const posts = [];
        for (const thread of lengthTopics(await exp("messageBoard", {COUNT: 100}))) {
            posts.push(...asArray((await exp("messageBoardThread", {THREAD: thread.id})).post));
        }
        const {years, unread} = formLengths({posts, franchiseId, due, players: built.boardContext.playerNames});
        return {due: due.filter((id) => !years.has(id)), sent: posts.some((post) => post.franchise === franchiseId && readFormPost(post.body)), unread: unread.map((post) => Number(post.postTime))};
    };
    let lengthsLayer = null;
    const openLengths = async (alert, opener) => {
        const [built, form] = await Promise.all([league(), import("./lengths-form.js")]);
        const franchise = built.franchises.get(franchiseId);
        const players = alert.players.map((id) => built.boardContext.playerNames.get(id)).filter(Boolean)
            .map((player) => ({player, salary: (built.players.get(player.id) || {}).salary || 0}));
        if (!lengthsLayer) {
            lengthsLayer = document.createElement("div");
            lengthsLayer.className = "fuad-layer fuad-popup-layer";
            lengthsLayer.hidden = true;
            document.body.append(lengthsLayer);
        }
        form.openLengthsForm({
            context, layer: lengthsLayer, players, active: franchise ? franchise.numPlayers : 0, due: alert.due, unread: alert.unread,
            dropHref: links.drop, opener, onSent: () => window.location.reload()
        });
    };

    // The commissioner, as 0000 or as their own team, is told when the daily job hasn't run. My alerts
    // adds it when drawn, from what was last read from GitHub within RUN_CHECKED, so it isn't in My
    // alerts' saved copy and never holds the page up. It's read again after My alerts first draws and
    // each time Home is shown again, once RUN_CHECKED has passed (an hour while the alert shows, so it
    // clears soon after a run), and My alerts is drawn again from what it shows if it changed.
    const runRepo = loggedIn && dataBase && (franchiseId === "0000" || isTeamOfCommish(document)) ? repoOf(dataBase) : null;
    const lateRun = () => {
        const entry = runRepo && saved(RUN_KEY);
        return entry && Date.now() - entry.storedAt < RUN_CHECKED ? runAlert(entry.value, runsPage(runRepo), nowSeconds()) : null;
    };
    const titleOf = (alert) => (alert ? alert.title : null);
    // what My alerts last drew, so it can be drawn again with the late-run alert alone changed
    let drawnAlerts = null;
    const withLate = (draw) => (alerts, body) => {
        const late = lateRun();
        drawnAlerts = {alerts, body, draw, late: titleOf(late)};
        draw(late ? [late, ...alerts] : alerts, body);
    };
    let checking = null;
    const checkRun = () => {
        const failed = runRepo && saved(RUN_FAILED_KEY);
        if (!runRepo || checking || failed && Date.now() - failed.storedAt < HOUR) {
            return;
        }
        // GitHub's, which no member's write changes
        checking = cached(RUN_KEY, lateRun() ? HOUR : RUN_CHECKED, () => lastRunOf(runRepo), {keptFor: RUN_KEPT, changedByWrites: false})
            .catch((error) => {
                save(RUN_FAILED_KEY, true, HOUR);
                console.error("[fuad] My alerts couldn't check the daily chores' last run:", error);
            })
            .then(() => {
                // a reading too old to use, with no new one, takes the alert away too
                if (drawnAlerts && titleOf(lateRun()) !== drawnAlerts.late && drawnAlerts.body.isConnected) {
                    withLate(drawnAlerts.draw)(drawnAlerts.alerts, drawnAlerts.body);
                }
            })
            .catch((error) => console.warn("[fuad] couldn't draw My alerts again:", error))
            .finally(() => {
                checking = null;
            });
    };

    // A check My alerts couldn't make leaves its alerts out, as members can see the same on its screen
    // (Trades, Lineup); logged as an error, so the header's devices form counts how often. One MFL has
    // changed still fails the panel (checked.js).
    const unchecked = (what, {changedFails = true} = {}) => (error) => {
        if (changedFails && error && error.changed) {
            throw error;
        }
        console.error(`[fuad] My alerts couldn't check ${what}:`, error);
        return null;
    };

    let alertsShown;
    if (member) {
        alertsShown = drawPanel(panels.alerts, {
            heading: "My alerts",
            actions: '<span class="fuad-meta fuad-alert-count"></span>',
            what: "my alerts",
            key: `fuad.home.myAlerts.${context.season}.${franchiseId}`,
            rows: 3,
            refreshes,
            load: async () => {
                const built = await league();
                const week = Number(window.liveScoringWeek) || Number(built.week) || 1;
                const [timeline, live, schedule, waivers, trades, board, lengths, upcoming, draft] = await Promise.all([
                    dates,
                    exp("liveScoring", {W: week, DETAILS: 1}).catch(unchecked("the lineup")),
                    exp("nflSchedule", {W: week}, {base: API_BASE}).catch(unchecked("the lineup")),
                    exp("pendingWaivers").catch(unchecked("bids")),
                    exp("pendingTrades").catch(unchecked("trade offers")),
                    // only for the contracts topic's link, which is the board's without it
                    boardTopicsRead().catch(() => null),
                    readings(built).catch(unchecked("contract lengths", {changedFails: false})),
                    coming(),
                    // only before week 1 does the draft matter
                    dates.then(({kickoffs: times}) => (times.get(1) && nowSeconds() >= times.get(1) ? null : exp("draftResults").catch(unchecked("the draft"))))
                ]);
                const now = nowSeconds();
                const phase = homePhase({
                    now,
                    week1: timeline.kickoffs.get(1),
                    seasonOver: built.seasonOver,
                    drafted: draftPicked(draft),
                    cutDown: cutDownAt(timeline.calendar, context.season)
                });
                const topic = pageContractTopic(board);
                const cutDown = cutDownAt(timeline.calendar, context.season);
                const owed = phase === "before-cut" || phase === "preseason" ? await lengthsOf(built, cutDown || timeline.kickoffs.get(1)).catch(unchecked("contract lengths", {changedFails: false})) : null;
                return myAlerts({
                    league: built,
                    franchiseId,
                    phase,
                    links: {...links, contracts: topic ? threadHref(topic.id) : boardHref},
                    lineup: live && schedule ? lineupOf({live, schedule, built, franchiseId, now}) : null,
                    groups: pendingGroups(waivers),
                    bidRun: nextBidRun(timeline.calendar, now),
                    trades: tradeOffers(trades, {franchiseId, players: built.players, teams}),
                    readings: lengths || new Map(),
                    coming: upcoming,
                    cutDown,
                    lengths: owed,
                    now
                }).map((alert) => (alert.action === "lengths"
                    ? {...alert, due: phase === "before-cut" ? (cutDown ? `by ${dayText(cutDown)}` : "before the season") : null, unread: owed.unread.length ? dayText(owed.unread[owed.unread.length - 1]) : null}
                    : alert));
            },
            render: withLate((alerts, body) => {
                panels.alerts.querySelector(".fuad-alert-count").textContent = alerts.length ? `${alerts.length} to do` : "";
                body.innerHTML = alerts.length
                    ? alertRows(alerts)
                    : `<div class="fuad-all-clear"><span class="fuad-mark fuad-tone-accent" aria-hidden="true">${CHECK}</span><span class="fuad-muted">All clear.</span></div>`;
                const lengthsAlert = alerts.find((alert) => alert.action === "lengths");
                const button = body.querySelector('[data-action="lengths"]');
                if (button && lengthsAlert) {
                    button.addEventListener("click", () => openLengths(lengthsAlert, button).catch((error) => console.warn("[fuad] couldn't open the lengths form:", error)));
                }
            })
        });
    } else if (loggedIn) {
        const commish = franchiseId === "0000";
        alertsShown = drawPanel(panels.alerts, {
            heading: "My alerts",
            // the auction's and rookie draft's results, from the league's sheet (ui/load-form.js)
            actions: commish ? '<button type="button" class="fuad-text-button fuad-load-open">Load auction or rookie draft</button>' : "",
            what: "my alerts",
            load: () => [],
            refreshes,
            render: withLate((alerts, body) => {
                body.innerHTML = `${alerts.length ? alertRows(alerts) : ""}<p class="fuad-muted fuad-empty">Alerts are for members’ teams.</p>`;
            })
        });
        if (commish) {
            panels.alerts.addEventListener("click", (event) => {
                const button = event.target.closest(".fuad-load-open");
                if (button) {
                    Promise.all([league(), import("./load-form.js")])
                        .then(([built, form]) => form.openLoadForm({context, built, opener: button, dataBase}))
                        .catch((error) => console.warn("[fuad] couldn't open Load results:", error));
                }
            });
        }
    }
    // after My alerts first draws, and each time Home is shown again
    Promise.resolve(alertsShown).then(checkRun);
    refreshes.push(checkRun);

    const leagueShown = drawPanel(panels.league, {
        heading: "League alerts",
        actions: `<a href="${esc(`${base}/options?L=${encodeURIComponent(context.leagueId)}&O=26`)}">Rules</a>`,
        what: "league alerts",
        key: `fuad.home.league.${context.season}.${franchiseId || "guest"}`,
        rows: 2,
        refreshes,
        load: async () => leagueAlerts(await league(), member ? franchiseId : null, {now: nowSeconds(), cutDown: cutDownAt((await dates.catch(() => ({}))).calendar, context.season)})
            .map((alert) => ({team: alert.franchise.teamName, franchiseId: alert.franchise.franchiseId, text: alert.text, figure: alert.figure, tone: alert.tone})),
        render: (alerts, body) => {
            body.innerHTML = `${alerts.length
                ? `<ul class="fuad-rows">${alerts.map((alert) => `<li><a class="fuad-league-alert" href="${esc(links.team(alert.franchiseId))}">
                    <span class="fuad-row-text"><span class="fuad-row-title">${esc(alert.team)}</span><span class="fuad-meta">${esc(alert.text)}</span></span>
                    <span class="fuad-figure fuad-text-${esc(alert.tone)}">${esc(alert.figure)}</span></a></li>`).join("")}</ul>`
                : '<p class="fuad-muted fuad-empty">All clear.</p>'}${betaLine({inBeta, beta})}`;
        }
    });

    if (panels.chat) {
        drawChat(panels.chat, {context, franchiseId, teams, refreshes});
    }
    drawBoard(panels.board, {context, franchiseId, loggedIn, boardTopicsRead, boardHref, threadHref, refreshes});

    const allMoves = mflPage(/^transactions$/i);
    const allBids = mflPage(/^processed waivers$/i) || `${base}/processed_waivers?L=${context.leagueId}`;
    const rows = moveRows({context, players: () => league().then((built) => built.players), teams, teamHref: links.team, withBids: loggedIn});
    rows.listen(panels.recent);
    drawPanel(panels.recent, {
        heading: "Recent moves",
        actions: [allMoves && `<a href="${esc(allMoves)}">All moves</a>`, loggedIn && `<a href="${esc(allBids)}">All bids</a>`].filter(Boolean).join(""),
        what: "recent moves",
        key: `fuad.home.recent.${context.season}`,
        rows: 5,
        refreshes,
        load: async () => {
            const built = await league();
            return recentMoves(built.raw.transactions, {players: built.players, franchises: built.franchises});
        },
        render: (moves, body) => {
            body.innerHTML = moves.length ? rows.markup(moves) : '<p class="fuad-muted fuad-empty">No moves yet.</p>';
            rows.fill(body, moves);
        }
    });

    drawPanel(panels.coming, {
        heading: "Coming up",
        what: "coming up",
        key: `fuad.home.dates.${context.season}.${loggedIn ? "member" : "guest"}`,
        refreshes,
        // every date, a to-do close by in My alerts too, so a date never depends on My alerts loading
        load: () => comingOf(shownDates),
        render: (list, body) => {
            body.innerHTML = list.length
                ? `<ul class="fuad-rows">${list.map((date) => `<li class="fuad-date"><span class="fuad-row-text"><span class="fuad-row-title">${esc(date.what)}</span>${date.detail ? `<span class="fuad-meta">${esc(date.detail)}</span>` : ""}</span><span class="fuad-meta">${esc(date.when)}</span></li>`).join("")}</ul>`
                : '<p class="fuad-muted fuad-empty">Nothing on the calendar.</p>';
        }
    });

    // shown again: what's built from MFL's answers is built anew, and every panel loads again
    onBack({
        showing: () => document.documentElement.classList.contains("fuad-home-on"),
        section: "Home",
        refresh: () => {
            if (league.renew) {
                league.renew();
            }
            readDates();
            refreshes.forEach((run) => run());
        }
    });

    // drawPanel resolves to null when the load failed with nothing cached
    return {root, shown: leagueShown.then((value) => value !== null, () => false)};
}

// The daily job's last scheduled run, kept a week but used for RUN_CHECKED, and not asked for again
// for an hour after a read that failed: GitHub's API answers 60 requests an hour to a browser
// without a login, and only the commissioner's asks
export const RUN_KEY = "fuad.home.dailyRun";
const RUN_FAILED_KEY = "fuad.home.dailyRunFailed";
const HOUR = 60 * 60 * 1000;
const RUN_CHECKED = 6 * HOUR;
const RUN_KEPT = 7 * 24 * HOUR;
const GITHUB_TIMEOUT = 20 * 1000;

async function lastRunOf(repo) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GITHUB_TIMEOUT);
    try {
        // eslint-disable-next-line no-restricted-syntax -- GitHub's API, not MFL (REVIEW.md: Accepted decisions)
        const response = await fetch(runsUrl(repo), {signal: controller.signal});
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const lastRun = readLastRun(await response.json());
        if (!lastRun) {
            throw new Error("GitHub's list of runs has changed");
        }
        return lastRun;
    } finally {
        clearTimeout(timer);
    }
}

// the viewer's starters this week from MFL's live scoring, and the week's NFL kickoffs by team
function lineupOf({live, schedule, built, franchiseId, now}) {
    const entry = asArray(live.matchup).flatMap((matchup) => asArray(matchup.franchise)).concat(asArray(live.franchise))
        .find((franchise) => franchise.id === franchiseId);
    if (!entry) {
        return null;
    }
    const starters = asArray(entry.players && entry.players.player).filter((player) => player.status === "starter")
        .map((player) => built.players.get(player.id)).filter(Boolean);
    const kickoffs = new Map();
    for (const matchup of asArray(schedule.matchup)) {
        for (const team of asArray(matchup.team)) {
            kickoffs.set(team.id, Number(matchup.kickoff));
        }
    }
    return {problems: lineupProblems({starters, kickoffs, now}), starters: starters.length, required: Number((built.raw.league.starters || {}).count) || 0};
}
