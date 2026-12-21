// Moves › Add: MFL's Add/Drop page with v2's controls over it, on MFL's page or on the home page
// (`drawAddHere`, from MFL's page as read). A move fills MFL's form as MFL's picker would (add-form.js)
// and posts it, then is read back from MFL (the pending claims, or the roster) before the page reloads,
// or on the home page is read afresh, to show it. Claims are reordered and removed with
// MFL's own links and edited through MFL's edit page; a copy is a new claim through the same form,
// so its comment line goes with it. An immediate add's length is posted to the board once MFL has
// made the add. MFL's form stays in the page underneath; anything v2 can't read leaves MFL's page.

import {listProjection, weekFeed} from "./projections.js";
import {atMost, pageChanged, placeholders} from "./panel.js";
import {relayoutWhenTurned} from "./turned.js";
import {openDialog, replaceEntry} from "./dialog.js";
import {
    Refused, WIDE, failedLine, freshPending, leaveFlash, limitsApply, loadData, moveOutcome, movesPhase, readBack, refusal, rosterStatuses, send,
    loadFailed, sendMove, takeFlash
} from "./moves.js";
import {mflConfirm, mflFetch} from "./page-fetch.js";
import {httpStatus} from "../lib/mfl.js";
import {postToContractTopic} from "./lengths-form.js";
import {CONTRACT_WINDOW_TEXT} from "../lib/adds.js";
import {topAdds} from "./top-adds.js";
import {watchList, whenPopupClosed} from "./watch.js";
import {loadValues} from "./nfl-values.js";
import {laterSeason, leagueSettings} from "./context.js";
import {closedNote, seasonClosed} from "./closed.js";
import {
    addBlock,
    addsClosed,
    banner,
    bidsLeft,
    claimKey,
    commentLines,
    findClaim,
    freeAgencyOver,
    fullNameLines,
    groupViews,
    isLengthLine,
    lengthLine,
    lineFor,
    maxBid,
    rewriteComment,
    yearsIn
} from "./add-model.js";
import {RIGHT_CLOSED, firstLast, readRightsRefusal, surname, teamState} from "./moves-model.js";
import {addFields, addPageProblem, readAddPage} from "./add-form.js";
import {askedPlayer} from "./nav.js";
import {drawHere, markSaving} from "./here.js";
import {
    bannerMarkup, controlSelector, deskHome, dialogMarkup, dropList, freeAgentList, freeAgentRowsMarkup, loadingMarkup, moveChecks, phoneHome, phonePlayers, phoneTitle, reviewForm
} from "./add-view.js";

const FLASH_KEY = "fuad.addFlash";

// ---- MFL's page ----

// MFL opens the form between a table's rows, so its fields belong to it without being inside it
// MFL's own links in its claims table, by what they do and the claim they name (ROUND_ADD_BID_DROP)
function claimLink(source, action, key) {
    return [...source.querySelectorAll("#waiver_request_list a[href]")].find((a) => {
        const value = new URL(a.getAttribute("href"), source.baseURI || window.location.href).searchParams.get(action);
        return value === key;
    }) || null;
}

// ---- data ----

const hasClaim = (groups, round, claim) => groups.some((group) => group.round === round
    && group.claims.some((other) => other.add === claim.add && other.bid === claim.bid && (other.drop || null) === (claim.drop || null)));

// A move whose result couldn't be read back (moveOutcome's "unread")
class Unchecked extends Error {
    constructor(what) {
        super(`Move sent, but couldn’t be confirmed. Reload the page to check your ${what}.`);
    }
}

// Throws unless a move was made: `what` MFL holds that couldn't be read ("bids"), or why it wasn't
async function confirm(sent, read, shows, what) {
    const outcome = moveOutcome(sent, await readBack(read, shows), shows);
    if (outcome === "unread") {
        throw new Unchecked(what);
    }
    if (outcome !== "made") {
        throw outcome;
    }
}

// MFL's edit page for a group, read and posted with one claim's bid and drop and the group's comment;
// MFL's answer. `read`: mflConfirm where a move has just been made, so finishing it isn't held
// (moves.js), mflFetch where this is the first thing asked, held as any first read is. What fails
// before the post is `sent: false`.
async function saveGroup(context, franchiseId, round, change, {read = mflConfirm} = {}) {
    const {season, leagueId} = context;
    const url = `${window.location.origin}/${season}/options?L=${encodeURIComponent(leagueId)}&O=255&F=${encodeURIComponent(franchiseId)}&ROUND=${round}`;
    const page = await read(url, {credentials: "include", cache: "no-store"}).catch((error) => {
        throw Object.assign(error, {sent: false});
    });
    if (!page.ok) {
        throw Object.assign(new Error(`MFL answered ${httpStatus(page)}`), {status: page.status, sent: false});
    }
    const doc = new DOMParser().parseFromString(await page.text(), "text/html");
    const form = doc.querySelector("form[name=editwr]");
    const comment = form && form.querySelector("textarea[name=comment]");
    if (!form || !comment) {
        throw Object.assign(new Error("MFL's edit page couldn't be read"), {sent: false});
    }
    const fields = new URLSearchParams(new FormData(form));
    if (change.claim) {
        // the claims in MFL's order, each row headed with the player to add ("Fehoko, Simi ARI WR")
        const rows = [...form.querySelectorAll("tr[id^=row_amount_]")];
        const at = rows.findIndex((row) => row.cells[0] && `${row.cells[0].textContent.trim()} `.startsWith(`${change.claim.mflName} `)
            && Number((row.querySelector("input[name^=amount_]") || {}).value) === change.claim.bid);
        const drop = at >= 0 && form.querySelector(`select[name=drop_${at}]`);
        if (!drop || ![...drop.options].some((option) => option.value === (change.drop || "0000"))) {
            throw new Error("MFL's edit page doesn't list that claim");
        }
        fields.set(`amount_${at}`, String(change.bid));
        fields.set(`drop_${at}`, change.drop || "0000");
    }
    fields.set("comment", change.comment(comment.value));
    fields.set("SAVE", (form.querySelector("input[name=SAVE]") || {value: "Save Waiver Request"}).value);
    return send(new URL(form.getAttribute("action") || "options", url).href, {method: "POST", body: fields});
}

// what Add reads besides MFL's page: the data, and the week's projections, as Scores has them
// (ui/projections.js), so the list is sorted by them as it first shows
function addReads(context, franchiseId) {
    return Promise.all([loadData(context, franchiseId), weekFeed(context, Number(window.liveScoringWeek))]);
}

// `source`, `mount`, `standAside`, `flash`, `again` and `reads`: on the home page (here.js drawHere)
export async function drawAdd({context, franchiseId, source = document, mount: given = null, standAside: leave = null, flash: left = null, again = null, reads = null}) {
    // on the home page there's no MFL page under it to fall back on: its failures leave for MFL's
    const body = given ? null : document.querySelector(".pagebody");
    if (!given && !body) {
        return;
    }
    // the drawing this one replaces closes its dialog, which holds the page's scroll and focus, and
    // takes its layer away
    if (given) {
        window.dispatchEvent(new CustomEvent("fuad-add-left"));
    }
    const mount = given || document.createElement("div");
    mount.id = "fuad-add";
    relayoutWhenTurned(mount, ".fuad-add-claim");
    const show = () => {
        if (!given) {
            body.prepend(mount);
            document.documentElement.classList.add("fuad-add-on");
        }
    };
    const standAside = leave || (() => {
        mount.remove();
        document.documentElement.classList.remove("fuad-add-on");
    });
    // whether this drawing is the Add the member sees: on the home page one left stays drawn, hidden,
    // and mustn't touch the frame's bar or Back's steps
    const shown = () => !given || (mount.isConnected && document.documentElement.classList.contains("fuad-add-on"));
    const detour = (screen) => {
        if (window.fuadDetour && shown()) {
            window.fuadDetour(screen);
        }
    };
    // logged out MFL shows its login screen instead (and its page, should it ever be served); the
    // commissioner's view stays MFL's
    if (!franchiseId || franchiseId === "0000") {
        standAside();
        return;
    }
    // on MFL's own page; on the home page drawHere asks before reading it
    const note = given ? null : await seasonClosed(context, "Moves");
    if (note) {
        mount.innerHTML = note;
        show();
        return;
    }
    // MFL's answer to an add made on its own form (docs/mfl.md: Forms) has no form or lists
    if (!given && /Transaction Completed/i.test(document.body.textContent)) {
        standAside();
        return;
    }
    // MFL's Add/Drop page itself, should its form name no address to post to
    const base = given ? `${window.location.origin}/${context.season}/add_drop?L=${encodeURIComponent(context.leagueId)}` : window.location.href;
    const page = readAddPage(source, base);
    // the teams' add right taken away: a line saying adds are closed; not the page v2 knows (MFL
    // changed it, its picker included): MFL's own page, restyled
    if (!page) {
        if (readRightsRefusal(source, "Player Add")) {
            mount.innerHTML = closedNote(RIGHT_CLOSED["Player Add"]);
            show();
            return;
        }
        pageChanged("Add/Drop page", addPageProblem(source, base));
        standAside();
        return;
    }
    mount.innerHTML = `<section class="fuad-panel">${placeholders(8)}</section>`;
    show();

    const {lists} = page;
    const wide = window.matchMedia(WIDE);
    const flash = given ? left || {} : takeFlash(FLASH_KEY);

    const state = {
        data: null, screen: "home", compose: null, q: "", pos: "ALL", watching: false, sort: "proj", show: "proj",
        open: null, flash: flash.highlight, done: flash.done, error: flash.error || "", busy: false
    };
    const layer = document.createElement("div");
    layer.className = "fuad-layer fuad-add-layer";
    layer.hidden = true;
    document.body.append(layer);
    let closeDialog = null;
    // on the home page, the desktop dialog closes as Add is left (here.js leave)
    if (given) {
        window.addEventListener("fuad-add-left", function left() {
            if (closeDialog) {
                closeDialog({restore: false});
            }
            if (!mount.isConnected) {
                window.removeEventListener("fuad-add-left", left);
                layer.remove();
            }
        });
    }
    // the member's watch list (watch.js), for the Watching chip; a star in the player popup changes it
    let watched = null;
    // the list's first drawing with its data, which waits a moment for the values and the watch list
    // (load): either arriving before it draws with it, not again before it
    let listDrawn = false;
    const watching = watchList(context).then((list) => {
        watched = list;
        if (state.data && listDrawn) {
            render();
        }
    }, (error) => console.warn("[fuad] couldn't load the watch list:", error));
    // the players' trade values (ui/nfl-values.js), on the league's newest season only, as they're
    // today's. The file is asked for with MFL's reads (load); which season's waits on the data, so the
    // league's seasons come from the export loadData just kept (moves.js), not asking MFL again.
    let values = null;
    let askedValues = null;
    function askValues() {
        if (askedValues) {
            return askedValues;
        }
        askedValues = loadValues().then((read) => read && leagueSettings(context).then((league) => (laterSeason(league, context.season) ? null : read))).then((found) => {
            values = found || null;
            if (values && state.data && listDrawn && shown()) {
                render();
            }
        }, (error) => console.warn("[fuad] couldn't load the players' values:", error));
        return askedValues;
    }
    // MFL's most added (top-adds.js), for the % Added column, which shows dashes until they're in;
    // today's, so on the league's newest season only, as the values are
    let added = null;
    function askAdded() {
        leagueSettings(context).then((league) => (laterSeason(league, context.season) ? null : topAdds(context.season))).then((found) => {
            if (!found) {
                return;
            }
            added = found;
            if (state.data && mount.isConnected && shown()) {
                render();
            }
        }, (error) => console.warn("[fuad] couldn't load MFL's most added:", error));
    }
    window.addEventListener("fuad-watch", () => {
        if (state.watching && state.data && mount.isConnected) {
            whenPopupClosed(render);
        }
    });

    // ---- what's drawn: the state, and what add-view.js reads with it ----

    const now = () => Date.now() / 1000;
    const team = () => teamState(state.data.league, franchiseId, state.data.groups);
    // adds close with free agency, though the season runs to week 17's end
    const phase = () => {
        const season = movesPhase(state.data.facts);
        return freeAgencyOver({phase: season, calendar: state.data.calendar, now: now()}) ? "over" : season;
    };
    // whether a bid placed now still has a run to process it
    const runsLeft = () => bidsLeft(movesPhase(state.data.facts), state.data.calendar, now());
    // the checks' phase: in season once the roster limits hold, from the cut-down date (2.5)
    const checks = () => (limitsApply(state.data) ? "season" : phase());
    const names = (id) => {
        const listed = lists.add.find((player) => player.id === id) || lists.drop.find((player) => player.id === id);
        const mflName = state.data.mflNames.get(id) || (listed && listed.mflName) || id;
        return {mflName, name: firstLast(mflName)};
    };
    const views = () => groupViews(team(), state.data.pending, names);
    const rounds = () => state.data.groups.map((group) => group.round);
    const nextRound = () => Math.max(0, ...rounds()) + 1;
    // a new bid's group: a new one; with one group allowed, that one
    const newBidRound = () => (state.data.maxGroups === 1 && rounds().length ? 1 : nextRound());
    const theBanner = () => banner({phase: phase(), freeAgents: lists.add, calendar: state.data.calendar, now: now()});
    const freeAgent = (id) => lists.add.find((player) => player.id === id);
    const claimOf = (key) => findClaim(views(), key);

    function view() {
        return {
            state, team: team(), phase: checks(), banner: theBanner(), groups: views(), rounds: rounds(), nextRound: nextRound(), maxGroups: state.data.maxGroups, positions: state.data.positions, lists, names,
            wide: wide.matches, watched, values, added, runsLeft: runsLeft(), now: now(), franchiseId, canMove: (action, key) => Boolean(claimLink(source, action, key))
        };
    }

    // ---- render ----

    let opened = false;
    let keepCompose = false;

    function render() {
        markSaving(mount, state.busy);
        // a field being typed in keeps its focus and caret
        const active = document.activeElement;
        const ours = active && (mount.contains(active) || layer.contains(active)) && active.dataset;
        const focus = ours && active.dataset.focus ? {key: active.dataset.focus, start: active.selectionStart, end: active.selectionEnd} : null;
        const acted = ours && active.dataset.act ? controlSelector(active.dataset) : null;
        if (!state.data) {
            mount.innerHTML = loadingMarkup(state);
            return;
        }
        if (addsClosed(phase())) {
            mount.innerHTML = bannerMarkup(theBanner());
            return;
        }
        const v = view();
        if (wide.matches) {
            detour(null);
            mount.innerHTML = deskHome(v);
            if (state.compose) {
                // the dialog's section stays, so the focus trap keeps working across redraws
                if (!layer.firstElementChild) {
                    layer.innerHTML = '<section class="fuad-add-dialog" role="dialog" aria-modal="true" aria-labelledby="fuad-add-dialog-title"></section>';
                }
                layer.firstElementChild.innerHTML = dialogMarkup(v);
                if (layer.hidden) {
                    // the control that opened it is drawn again behind the dialog: focus goes back to
                    // its new copy on close
                    const opener = acted;
                    opened = true;
                    closeDialog = openDialog(layer, {panel: layer.firstElementChild, opener: null, onClose: () => {
                        closeDialog = null;
                        if (state.compose && !state.busy && !keepCompose) {
                            state.compose = null;
                            state.error = "";
                            render();
                        }
                        const again = opener && mount.querySelector(opener);
                        if (again && !keepCompose) {
                            again.focus();
                        }
                    }});
                }
            } else if (closeDialog) {
                closeDialog();
            }
        } else {
            if (closeDialog) {
                closeDialog({restore: false});
            }
            const screen = state.compose || state.screen === "players" ? state.screen : "home";
            const c = state.compose;
            detour(screen === "home" ? null : {
                title: phoneTitle(v, screen),
                onTitle: screen === "drops" && c ? (opener) => window.fuadOpenPlayer && window.fuadOpenPlayer(c.add, {opener}) : null
            });
            mount.innerHTML = screen === "players" ? phonePlayers(v) : screen === "drops" ? `<section class="fuad-panel fuad-add-drops" aria-label="Drop">${dropList(v)}</section>` : screen === "review" ? reviewForm(v, {withPicks: true}) : phoneHome(v);
            mount.dataset.screen = screen;
        }
        const root = wide.matches && state.compose ? layer : mount;
        // a dialog just opened has its own focus; nothing behind it takes it back
        if (opened) {
            opened = false;
        } else if (focus) {
            const field = root.querySelector(`[data-focus="${focus.key}"]`) || mount.querySelector(`[data-focus="${focus.key}"]`);
            if (field) {
                field.focus();
                try {
                    field.setSelectionRange(focus.start, focus.end);
                } catch (error) {
                    // a field type without a caret
                }
            }
        } else if (acted) {
            const again = root.querySelector(acted);
            if (again && !again.disabled) {
                again.focus();
            }
        }
    }

    // ---- moving between the phone's screens: each a history entry, so Back returns ----

    let depth = 0;
    // a step's own address: `#players` on MFL's page; on the home page Add's own, the step in the entry
    const stepUrl = (screen) => (given ? window.location.href : `#${screen}`);
    // `replace`: Rosters' Add lands on the drop step, so Back returns to Rosters
    function go(screen, {replace = false} = {}) {
        if (wide.matches) {
            render();
            return;
        }
        if (screen === state.screen) {
            render();
            return;
        }
        state.screen = screen;
        if (replace) {
            window.history.replaceState({...(window.history.state || {}), fuadAdd: screen, depth}, "", stepUrl(screen));
        } else {
            depth++;
            window.history.pushState({fuadAdd: screen, depth}, "", stepUrl(screen));
        }
        render();
        window.scrollTo(0, 0);
    }

    // on the home page, stepping back to Add's own entry as it starts afresh (below)
    let settling = false;
    window.addEventListener("popstate", function step(event) {
        // a drawing a newer one replaced, or one the member has left
        if (given && !mount.isConnected) {
            window.removeEventListener("popstate", step);
            return;
        }
        if (!shown()) {
            return;
        }
        if (settling) {
            settling = false;
            plain();
            return;
        }
        const entry = event.state && event.state.fuadAdd ? event.state : null;
        // Back that only closed a dialog over this screen
        if ((entry ? entry.depth : 0) === depth && (entry ? entry.fuadAdd : "home") === state.screen) {
            return;
        }
        depth = entry ? entry.depth : 0;
        state.screen = entry ? entry.fuadAdd : "home";
        if (state.screen === "home" || state.screen === "players") {
            if (!state.busy) {
                state.compose = state.screen === "players" ? state.compose : null;
            }
        }
        state.error = "";
        render();
    });

    // a reload on one of the phone's screens starts over at Add; on the home page, so does coming back
    // to one after leaving Add mid-move, a move half made being left behind (docs/design.md)
    if (!given && /^#(players|drops|review)$/.test(window.location.hash)) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    // Add's own entry without a step's mark: the one it lands on may be a step too (Rosters' Add
    // replaces its entry with the drop step)
    function plain() {
        const rest = {...(window.history.state || {})};
        delete rest.fuadAdd;
        delete rest.depth;
        window.history.replaceState(Object.keys(rest).length ? rest : null, "", window.location.href);
        depth = 0;
        state.screen = "home";
    }
    const entry = window.history.state;
    if (given && entry && entry.fuadAdd) {
        if (entry.depth > 0) {
            settling = true;
            window.history.go(-entry.depth);
        } else {
            plain();
        }
    }

    // Shows the result after MFL's page reloads, or on the home page is read afresh: back to Add's own
    // entry first, so Back from it leaves Add rather than landing on a finished move's screens
    function reloadWith(next) {
        if (again) {
            if (!shown()) {
                again(next);
                return;
            }
            const toHome = () => {
                plain();
                detour(null);
                again(next);
            };
            // a popup open over the step is an entry of its own too (dialog.js replaceEntry)
            const steps = (wide.matches ? 0 : depth) + (window.history.state && window.history.state.fuadDialog ? 1 : 0);
            if (steps > 0) {
                window.addEventListener("popstate", toHome, {once: true});
                window.history.go(-steps);
            } else {
                toHome();
            }
            return;
        }
        leaveFlash(FLASH_KEY, next);
        const url = `${window.location.origin}/${context.season}/add_drop?L=${encodeURIComponent(context.leagueId)}`;
        replaceEntry(url, wide.matches ? 0 : depth);
    }

    // ---- composing ----

    function startCompose(add, {round = null, replace = false} = {}) {
        const fa = freeAgent(add);
        if (!fa) {
            return;
        }
        const kind = fa.mark || theBanner().kind === "bids" ? "bid" : "add";
        state.compose = {add, drop: undefined, round: kind === "bid" ? round || newBidRound() : null, bid: "1", years: 1, editing: null, kind};
        state.error = "";
        state.done = null;
        go("drops", {replace});
    }

    // `what` names the move for its failure line: "place your bid on Higbee"
    async function run(what, task, acting = null) {
        // the claim whose move this is (claimAction's), for its button to say so
        state.acting = acting;
        state.busy = true;
        state.error = "";
        render();
        try {
            await task();
        } catch (error) {
            console.warn("[fuad] couldn't make the move:", error);
            // MFL may have made something else (a bid where an add was asked): then the page reloads
            // to show what it holds
            if (!(error instanceof Unchecked) && await mflChanged().catch(() => false)) {
                reloadWith({error: failedLine(what, error, {changed: true})});
                return;
            }
            state.error = error instanceof Unchecked ? error.message : failedLine(what, error);
            state.busy = false;
            if (state.screen === "home" && !wide.matches) {
                state.compose = null;
            }
            render();
        }
    }

    // Whether MFL holds a claim after the move (`sent`, sendMove's) that makes it, or with `gone`
    // removes it: throws when it doesn't, or when that can't be read
    async function claimMade(sent, round, claim, {gone = false} = {}) {
        await confirm(sent, () => freshPending(context), (fresh) => hasClaim(fresh.groups, round, claim) !== gone, "bids");
    }

    async function mflChanged() {
        const [fresh, statuses] = await Promise.all([freshPending(context), rosterStatuses(context, franchiseId)]);
        if (!statuses) {
            throw new Error("MFL's rosters left the team out");
        }
        const ids = [...statuses.keys()].sort();
        const mine = [...state.data.league.players.values()].filter((player) => player.franchise && player.franchise.franchiseId === franchiseId)
            .map((player) => player.playerId).sort();
        return JSON.stringify(fresh.groups) !== JSON.stringify(state.data.groups) || JSON.stringify(ids) !== JSON.stringify(mine);
    }

    // A group's one comment after a claim joins it: the lines it had and the claim's own, checked
    // once MFL has the claim and written through the edit page if MFL didn't keep them all (it may
    // add the new comment as a line, or let it replace the group's). Resolves to whether it holds.
    // `line` may be empty (a copied claim with no line): the group's own lines still have to survive.
    async function ensureLine(round, mflName, line, otherNames) {
        const group = state.data.pending.find((entry) => entry.round === round);
        const before = fullNameLines(commentLines(group ? group.comment : ""), mflName, otherNames).join("\n");
        const expected = commentLines(line ? rewriteComment(before, mflName, line, otherNames) : before);
        const holds = (comment) => expected.every((entry) => commentLines(comment).includes(entry));
        if (!expected.length || holds((await freshPending(context)).comments.get(round))) {
            return true;
        }
        await saveGroup(context, franchiseId, round, {comment: () => expected.join("\n")});
        return holds((await freshPending(context)).comments.get(round));
    }

    async function submit() {
        const c = state.compose;
        const checks = moveChecks(view());
        if (!checks.fits || c.drop === undefined) {
            return;
        }
        // free agency may have closed, or the last bid run passed, while the move was being made
        if (addsClosed(phase()) || (c.kind === "bid" && !runsLeft())) {
            state.error = addsClosed(phase()) ? "Free agency has closed for the season." : "No blind bid runs are left this season.";
            render();
            return;
        }
        const fa = freeAgent(c.add) || {mflName: names(c.add).mflName};
        const who = surname(fa.mflName);
        await run(c.editing ? `change your bid on ${who}` : c.kind === "bid" ? `place your bid on ${who}` : `add ${who}`, async () => {
            if (c.editing) {
                const found = claimOf(c.editing);
                const others = found.group.claims.filter((claim) => claim.key !== c.editing).map((claim) => claim.addMfl);
                const line = c.years ? lengthLine(fa.mflName, c.years, others) : null;
                // the edit's first read, so held after MFL's 429 as Moves' own reads are
                const {answer, error} = await saveGroup(context, franchiseId, c.round, {
                    claim: {mflName: fa.mflName, bid: found.claim.bid}, bid: checks.bid, drop: c.drop || null,
                    comment: (comment) => (line ? rewriteComment(comment, fa.mflName, line, others) : comment)
                }, {read: mflFetch}).then((reply) => ({answer: reply, error: null}), (failed) => ({answer: "", error: failed}));
                // nothing was sent, so there's nothing to read back
                if (error && error.sent === false) {
                    throw error.status === 429 ? new Refused("Server is busy. Try again in a few seconds") : error;
                }
                const claim = {add: c.add, bid: checks.bid, drop: c.drop || null};
                const holds = (fresh) => hasClaim(fresh.groups, c.round, claim) && (!line || lineFor(commentLines(fresh.comments.get(c.round)), fa.mflName, others) === line);
                const fresh = await readBack(() => freshPending(context), holds);
                if (!fresh) {
                    throw new Unchecked("bids");
                }
                if (!holds(fresh)) {
                    // part of what changed was saved (the bid or drop, or the line): MFL's answer is no refusal
                    const keptClaim = hasClaim(fresh.groups, c.round, claim) && (claim.bid !== found.claim.bid || claim.drop !== (found.claim.drop || null));
                    const keptLine = Boolean(line) && line !== found.claim.line && lineFor(commentLines(fresh.comments.get(c.round)), fa.mflName, others) === line;
                    throw error || new Refused(keptClaim || keptLine ? "MFL kept only part of it" : refusal(answer));
                }
                reloadWith({highlight: claimKey(c.round, claim)});
                return;
            }
            if (c.kind === "bid") {
                const view = views().find((group) => group.round === c.round);
                const others = view ? view.claims.map((claim) => claim.addMfl) : [];
                const line = lengthLine(fa.mflName, c.years, others);
                const claim = {add: c.add, bid: checks.bid, drop: c.drop || null};
                const body = addFields(page, {...claim, round: c.round, comment: line});
                await claimMade(await sendMove(page.form.action, () => ({method: "POST", body})), c.round, claim);
                const kept = await ensureLine(c.round, fa.mflName, line, others).catch(() => false);
                reloadWith({highlight: claimKey(c.round, claim), done: kept ? null : {text: `Bid made, but MFL didn’t keep group ${c.round}’s comment as it was: check its lengths with Edit.`, failed: true}});
                return;
            }
            const body = addFields(page, {add: c.add, drop: c.drop || null});
            await confirm(await sendMove(page.form.action, () => ({method: "POST", body})), () => rosterStatuses(context, franchiseId), (found) => found.has(c.add), "roster");
            const dropped = c.drop ? surname(names(c.drop).mflName) : null;
            const made = `${surname(fa.mflName)} added${dropped ? `, ${dropped} dropped.` : "."}`;
            const line = lengthLine(fa.mflName, c.years);
            let done;
            try {
                await postToContractTopic(context, line);
                done = {text: `${made} Posted “${line}”.`};
            } catch (error) {
                console.warn("[fuad] couldn't post the length:", error);
                done = {text: `${made} Couldn’t post the length “${line}”; it’s due within ${CONTRACT_WINDOW_TEXT}.`, failed: true, line};
            }
            reloadWith({done});
        });
    }

    async function claimAction(act, key, round) {
        const found = claimOf(key);
        if (!found) {
            return;
        }
        const {group, claim} = found;
        const who = surname(claim.addMfl);
        // a copied or moved bid would wait for a run that won't come; removing one is always fine
        if (act !== "remove" && !runsLeft()) {
            state.error = "No blind bid runs are left this season.";
            render();
            return;
        }
        await run(act === "remove" ? `remove your bid on ${who}` : act === "copy" ? `copy your bid on ${who} to group ${round}` : `move your bid on ${who}`, async () => {
            if (act === "up" || act === "down") {
                const link = claimLink(source, act === "up" ? "MOVE_UP" : "MOVE_DOWN", key);
                if (!link) {
                    throw new Error("MFL's page has no link for that");
                }
                const sent = await sendMove(link.href, () => ({cache: "no-store"}));
                // the claim's place in its group, as MFL has it
                const at = (groups) => ((groups.find((other) => other.round === group.round) || {claims: []}).claims
                    .findIndex((other) => other.add === claim.add && other.bid === claim.bid && (other.drop || null) === (claim.drop || null)));
                const before = at(state.data.groups);
                await confirm(sent, () => freshPending(context), (fresh) => at(fresh.groups) >= 0 && at(fresh.groups) !== before, "bids");
                reloadWith({highlight: key});
            } else if (act === "remove") {
                const link = claimLink(source, "DELETE", key);
                if (!link) {
                    throw new Error("MFL's page has no link for that");
                }
                await claimMade(await sendMove(link.href, () => ({cache: "no-store"})), group.round, claim, {gone: true});
                const rest = group.claims.filter((other) => other.key !== key);
                // the group's one comment keeps a line per claim: the removed one's goes, unless another
                // claim in the group goes by the same name
                if (rest.length && isLengthLine(claim.line) && !rest.some((other) => surname(other.addMfl).toLowerCase() === surname(claim.addMfl).toLowerCase())) {
                    await saveGroup(context, franchiseId, group.round, {comment: (comment) => rewriteComment(comment, claim.addMfl, null)})
                        .catch((error) => console.warn("[fuad] couldn't tidy the group's comment:", error));
                }
                reloadWith({});
            } else if (act === "copy") {
                const target = views().find((other) => other.round === round);
                const others = target ? target.claims.map((other) => other.addMfl) : [];
                const years = yearsIn(claim.line);
                const line = years ? lengthLine(claim.addMfl, years, others) : claim.line || "";
                const copy = {add: claim.add, bid: claim.bid, drop: claim.drop || null};
                const body = addFields(page, {...copy, round, comment: line});
                await claimMade(await sendMove(page.form.action, () => ({method: "POST", body})), round, copy);
                const kept = await ensureLine(round, claim.addMfl, line, others).catch(() => false);
                reloadWith({highlight: claimKey(round, copy), done: kept ? null : {text: `Copied, but MFL didn’t keep group ${round}’s comment as it was: check its lengths with Edit.`, failed: true}});
            }
        }, {act, key, round: round === undefined ? null : round});
    }

    // ---- events ----

    async function postNow() {
        const line = state.done && state.done.line;
        if (!line || state.busy) {
            return;
        }
        state.acting = null;
        state.busy = true;
        render();
        try {
            // on its own, so its first read is held as any is
            await postToContractTopic(context, line, {read: mflFetch});
            state.done = {text: `Posted “${line}”.`};
        } catch (error) {
            console.warn("[fuad] couldn't post the length:", error);
            state.done = {...state.done, text: `Couldn’t post the length “${line}”; it’s due within ${CONTRACT_WINDOW_TEXT}.`};
        }
        state.busy = false;
        render();
    }

    // what each control does (its data-act), given the control and the move being composed
    const always = {
        popup: (target) => {
            if (window.fuadOpenPlayer && !(wide.matches && state.compose)) {
                window.fuadOpenPlayer(target.dataset.id, {opener: target});
            }
        },
        "post-now": () => postNow()
    };
    // these wait for the data, and for a move in flight
    const actions = {
        start: (target) => {
            state.done = null;
            state.error = "";
            state.pendingRound = target.dataset.round ? Number(target.dataset.round) : null;
            state.compose = null;
            go("players");
        },
        "pick-fa": (target, c) => {
            const id = target.dataset.id;
            if (c && c.changing === "add") {
                const fa = freeAgent(id);
                const kind = fa && (fa.mark || theBanner().kind === "bids") ? "bid" : "add";
                state.compose = {...c, add: id, kind, changing: null, round: kind === "bid" ? c.round || state.pendingRound || newBidRound() : null};
                window.history.back();
                return;
            }
            startCompose(id, {round: state.pendingRound || null});
        },
        "pick-drop": (target, c) => {
            const back = c.changing === "drop";
            state.compose = {...c, drop: target.dataset.id || null, changing: null};
            if (wide.matches) {
                render();
            } else if (back) {
                window.history.back();
            } else {
                go("review");
            }
        },
        "change-add": (target, c) => {
            state.compose = {...c, changing: "add"};
            go("players");
        },
        "change-drop": (target, c) => {
            state.compose = {...c, changing: "drop"};
            go("drops");
        },
        group: (target, c) => {
            state.compose = {...c, round: Number(target.dataset.round)};
            render();
        },
        year: (target, c) => {
            state.compose = {...c, years: Number(target.dataset.n)};
            render();
        },
        "bid-minus": (target, c) => stepBid(c, -1),
        "bid-plus": (target, c) => stepBid(c, 1),
        submit: () => submit(),
        pos: (target) => {
            state.pos = target.dataset.pos;
            render();
        },
        watching: () => {
            state.watching = !state.watching;
            render();
        },
        sort: (target) => {
            state.sort = target.dataset.sort;
            render();
        },
        // a phone's Proj or Value, the list sorted by what it then shows
        show: (target) => {
            state.show = target.dataset.show;
            state.sort = state.show === "value" ? "dynasty" : "proj";
            render();
        },
        toggle: (target) => {
            state.open = state.open === target.dataset.key ? null : target.dataset.key;
            state.flash = null;
            render();
        },
        edit: (target) => {
            const found = claimOf(target.dataset.key);
            if (found) {
                state.done = null;
                state.compose = {add: found.claim.add, drop: found.claim.drop || null, round: found.group.round, bid: String(found.claim.bid),
                    years: yearsIn(found.claim.line), editing: found.claim.key, kind: "bid"};
                state.open = null;
                go("review");
            }
        },
        up: (target) => claimAction("up", target.dataset.key),
        down: (target) => claimAction("down", target.dataset.key),
        remove: (target) => claimAction("remove", target.dataset.key),
        copy: (target) => claimAction("copy", target.dataset.key, Number(target.dataset.round))
    };

    // the stepper keeps a bid between $1 and its max
    function stepBid(c, by) {
        const bid = Math.max(0, parseInt(c.bid, 10) || 0);
        const max = maxBid(team(), {round: c.round, drop: c.drop || null, without: c.editing});
        state.compose = {...c, bid: String(by < 0 ? Math.max(1, bid - 1) : Math.min(Math.max(1, max), bid + 1))};
        render();
    }

    function onClick(event) {
        const target = event.target.closest("[data-act]");
        if (!target || target.disabled || (!mount.contains(target) && !layer.contains(target))) {
            return;
        }
        const act = target.dataset.act;
        if (always[act]) {
            always[act](target);
        } else if (actions[act] && !state.busy && state.data) {
            actions[act](target, state.compose);
        }
    }

    let listFrame = 0;
    function drawList() {
        listFrame = 0;
        const rows = mount.querySelector("[data-fa-list]");
        if (!rows || !state.data) {
            render();
            return;
        }
        const v = view();
        const list = freeAgentList(v);
        rows.innerHTML = freeAgentRowsMarkup(v, list);
        const none = mount.querySelector("[data-fa-none]");
        if (none) {
            none.hidden = list.length > 0;
        }
    }

    function onInput(event) {
        const field = event.target;
        if (!field.dataset || !field.dataset.focus) {
            return;
        }
        if (field.dataset.focus === "q") {
            state.q = field.value;
            // only the list changes, redrawn once a frame however fast the typing: clearing the box
            // back to every free agent took a phone a frame or more
            if (!listFrame) {
                listFrame = window.requestAnimationFrame(drawList);
            }
            return;
        }
        if (field.dataset.focus === "bid" && state.compose) {
            state.compose = {...state.compose, bid: field.value.replace(/[^0-9]/g, "")};
        }
        render();
    }

    mount.addEventListener("click", onClick);
    layer.addEventListener("click", onClick);
    mount.addEventListener("input", onInput);
    layer.addEventListener("input", onInput);
    wide.addEventListener("change", function relayout() {
        if (given && !mount.isConnected) {
            wide.removeEventListener("change", relayout);
            return;
        }
        if (!shown()) {
            return;
        }
        if (!wide.matches && state.compose && state.screen === "home") {
            // a history entry, so Back returns to Add rather than leaving it
            depth++;
            state.screen = "review";
            window.history.pushState({fuadAdd: "review", depth}, "", stepUrl("review"));
        }
        // a phone sorts only by what its Show shows (Proj's % Added too), and says so
        if (!wide.matches) {
            state.sort = state.show !== "value" ? (state.sort === "added" ? "added" : "proj") : ["redraft", "dynasty"].includes(state.sort) ? state.sort : "dynasty";
        }
        // the dialog closes for the phone's screens without dropping the move
        keepCompose = true;
        render();
        keepCompose = false;
    });

    async function load() {
        render();
        // the values' file asked for beside MFL's reads
        loadValues();
        try {
            // MFL's own projection where the feed has none
            const [data, feed] = await (reads || addReads(context, franchiseId));
            if (feed) {
                for (const player of lists.add.concat(lists.drop)) {
                    // none for a week he doesn't play (a bye, no team), as Scores has it
                    const plays = player.nfl && player.nfl !== "FA" && !/^bye$/i.test(player.opp);
                    const points = plays ? listProjection(feed, player.id, player.pos) : null;
                    if (points !== null) {
                        player.proj = points;
                    }
                }
            }
            state.data = data;
            if (!state.data.league.franchises.get(franchiseId)) {
                throw new Error("your team isn't in the rosters");
            }
        } catch (error) {
            // the desktop dialog's layer, empty until a move is composed, goes too
            loadFailed("Add", error, body, () => {
                standAside();
                layer.remove();
            });
            return;
        }
        // the list drawn with the values and the watch list, so its columns and chips don't arrive after
        // and move it, but not held up long for them (atMost)
        await atMost(Promise.all([askValues(), watching]));
        listDrawn = true;
        render();
        askAdded();
        // Rosters' Add opens with its player chosen (`#player-<id>`, on the home page `#moves-add/player-<id>`)
        const asked = askedPlayer(given ? "moves-add" : null);
        if (asked && state.data && !addsClosed(phase())) {
            if (freeAgent(asked) && !freeAgentList(view()).find((row) => row.player.id === asked).off && !addBlock(team(), {phase: checks()})) {
                startCompose(asked, {replace: true});
            }
        }
    }
    load();
    return {standAside};
}

// Add on the home page (`#moves-add`), from MFL's Add/Drop page as read (here.js)
export function drawAddHere({context, franchiseId}) {
    return drawHere({
        id: "fuad-add", on: "fuad-add-on", tap: "Moves/Add", what: "free agents",
        url: `${window.location.origin}/${context.season}/add_drop?L=${encodeURIComponent(context.leagueId)}`,
        leave: () => {
            window.dispatchEvent(new CustomEvent("fuad-add-left"));
            if (window.fuadDetour) {
                window.fuadDetour(null);
            }
        },
        reads: () => addReads(context, franchiseId),
        closed: () => seasonClosed(context, "Moves"),
        draw: ({source, mount, standAside, flash, again, reads}) => drawAdd({context, franchiseId, source, mount, standAside, flash, again, reads})
    });
}
