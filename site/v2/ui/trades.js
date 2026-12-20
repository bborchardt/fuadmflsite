// Moves › Trades: MFL's Trades page (`options?O=05`) and its proposal page (`O=05&FRANCHISE=<mine>,
// <theirs>`) with v2's screens over them. Answers post MFL's own answer form, Withdraw follows its
// revoke link, and a proposal posts its proposal form, each in place, then `pendingTrades` is read
// back before the page shows the result. MFL's forms stay in the page underneath; anything v2
// can't read leaves MFL's page. Both are also on the home page (`#moves-trades`, a proposal
// `#moves-trades/<theirs>`; drawTradesHere), drawn from MFL's page fetched there, where a move reads the
// list afresh rather than reload.

import {API_BASE, exportUrl, fetchExport} from "../lib/mfl.js";
import {TRADE_DEADLINE_WEEK} from "../lib/rules.js";
import {kickoffAt, laterSeason, leagueSettings} from "./context.js";
import {closedNote, seasonClosed} from "./closed.js";
import {loadValues} from "./nfl-values.js";
import {pageFetch} from "./page-fetch.js";
import {strict, unlessChanged} from "./checked.js";
import {atMost, pageChanged, placeholders} from "./panel.js";
import {
    Refused, WIDE, failedLine, freshTrades, freshTradesMade, leaveFlash, limitsApply, loadData, loadFailed, movesPhase, readBack, refusal, rosterIds, sendMove, takeFlash
} from "./moves.js";
import {
    answerFields, zoneSeconds, deadlineWeek, findOffer, offersOf, proposalFields, readProposal, readTradesPage, teamKickoffs, tradeMade
} from "./trades-model.js";
import {
    closedMarkup, controlSelector, deskProposal, expiryOptions, listMarkup, loadingMarkup, phoneProposal, proposalCheck, stepTitle
} from "./trades-view.js";
import {replaceEntry} from "./dialog.js";
import {drawHere, markSaving} from "./here.js";
import {askedProposal, proposalHref} from "./nav.js";
import {RIGHT_CLOSED, readRightsRefusal} from "./moves-model.js";

const FLASH_KEY = "fuad.tradesFlash";

const now = () => Math.floor(Date.now() / 1000);
// a line ending in a team's name: "Offer sent to Smooth City Styles!" takes no second stop
const stop = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);

// The week's games and the deadline, from the NFL schedule (kept a day): the kickoffs of this week
// and next, each NFL team's this week, and the deadline's kickoff. Asked for with the moves' data,
// which none of it needs: the calendar, for the deadline's week, is the read Moves makes (pageFetch
// shares it).
async function loadGames(context) {
    const week = Number(window.liveScoringWeek) || 0;
    const schedule = (w) => fetchExport(exportUrl(API_BASE, context.season, "nflSchedule", {W: w}), "nflSchedule", {fetchImpl: pageFetch, check: strict}).catch(unlessChanged(null));
    const calendar = fetchExport(exportUrl(window.location.origin, context.season, "calendar", {L: context.leagueId}), "calendar", {fetchImpl: pageFetch, check: strict}).catch(unlessChanged(null));
    const [thisWeek, nextWeek, deadline] = await Promise.all([
        week ? schedule(week) : null,
        week ? schedule(week + 1) : null,
        calendar.then((found) => kickoffAt(context.season, deadlineWeek(found, TRADE_DEADLINE_WEEK))).catch(() => null)
    ]);
    const teams = teamKickoffs(thisWeek);
    return {teams, all: [...teams.values(), ...teamKickoffs(nextWeek).values()], deadline};
}

// what Trades reads besides MFL's page: the data, then the games. A schedule MFL changed fails it once
// the data is in; if the data fails first, that's the failure
async function tradeReads(context, franchiseId) {
    const games = loadGames(context);
    games.catch(() => {});
    const data = await loadData(context, franchiseId, {more: ["pendingTrades"]});
    return {data, games: await games};
}

// `listHref`: the member's Trades list (nav.js), where a move's outcome is shown. `source`, `mount`,
// `standAside`, `flash`, `again` and `reads`: on the home page (here.js drawHere), the list only
export async function drawTrades({context, franchiseId, addHref, teamHref, listHref = null, source = document, mount: given = null, standAside: leave = null, flash: left = null, again = null, reads = null}) {
    // on the home page there's no MFL page under it to fall back on: its failures leave for MFL's
    const body = given ? null : document.querySelector(".pagebody");
    if (!given && !body) {
        return;
    }
    const mount = given || document.createElement("div");
    mount.id = "fuad-trades";
    const show = () => {
        if (!given) {
            body.prepend(mount);
            document.documentElement.classList.add("fuad-trades-on");
        }
    };
    const standAside = leave || (() => {
        mount.remove();
        document.documentElement.classList.remove("fuad-trades-on", "fuad-trades-barred");
        if (window.fuadDetour) {
            window.fuadDetour(null);
        }
    });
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
    // on the home page, the proposal the # names (nav.js askedProposal)
    const here = given ? askedProposal(window.location.hash) : null;
    const proposal = !given || here ? readProposal(source, franchiseId) : null;
    const page = readTradesPage(source);
    const asked = given ? here && here.partner : new URLSearchParams(window.location.search).get("FRANCHISE");
    // not the page v2 knows (MFL changed it, or another team's): MFL's own page, restyled
    if (!page) {
        pageChanged("Trades page");
        standAside();
        return;
    }
    // the teams' trading right taken away
    if (readRightsRefusal(source, "Trading")) {
        mount.innerHTML = closedNote(RIGHT_CLOSED.Trading);
        show();
        return;
    }
    if (asked ? !proposal : !page.partners.length && !page.closed) {
        standAside();
        return;
    }
    mount.innerHTML = `<section class="fuad-panel">${placeholders(8)}</section>`;
    show();

    const wide = window.matchMedia(WIDE);
    // what a move left: on the home page from its fresh read, or from a proposal sent on MFL's page,
    // left again for MFL's Trades page should the home page give way to it
    const flash = left || takeFlash(FLASH_KEY);
    const giveWay = () => {
        if (given && (flash.done || flash.error || flash.note)) {
            leaveFlash(FLASH_KEY, flash);
        }
        standAside();
    };
    const listUrl = `${window.location.origin}/${context.season}/options?L=${encodeURIComponent(context.leagueId)}&O=05`;
    // a move on MFL's own Trades page reloads it, where the home page gave way to it; a proposal
    // returns to the member's list
    const list = (proposal && listHref) || listUrl;
    // a proposal: on the home page a page under its list, else MFL's
    const proposeUrl = (partner, then = "") => proposalHref(given ? listHref : listUrl, {franchiseId, partner, then});
    const state = {
        data: null, games: null, busy: null,
        done: flash.done || "", error: flash.error || "", note: flash.note || "", stillOpen: flash.stillOpen || null,
        // the list: each offer's answer, comment and failure; which offer asks "Withdraw?"
        answer: {}, comment: {}, failure: {}, asking: null,
        // the proposal
        give: new Set(), get: new Set(), show: "contract", step: "give", editing: false, depth: 0, expires: null, expKey: null, message: "", counter: null
    };

    const names = () => new Map([...state.data.league.franchises.values()].map((team) => [team.franchiseId, String(team.teamName || "").trim()]));
    const phase = () => movesPhase(state.data.facts);
    const pastDeadline = () => phase() === "season" && state.games.deadline && now() >= state.games.deadline;
    const closed = () => page.closed || pastDeadline();

    // ---- what's drawn: the state, and what trades-view.js reads with it ----

    function view() {
        return {
            state, franchiseId, season: context.season, names: names(), positions: state.data.positions, proposal, partners: page.partners, now: now(), phase: phase(),
            limits: limitsApply(state.data, now() * 1000), closed: closed(), pastDeadline: Boolean(pastDeadline()), wide: wide.matches, addHref, listUrl: list, proposeUrl, teamHref, values
        };
    }

    // the players' and picks' trade values (ui/nfl-values.js), on the league's newest season only, as
    // they're today's. Asked once the data is in, so the league's seasons come from the export
    // loadData just kept (moves.js), and only for a league with values, not asking MFL again.
    let values = null;
    let askedValues = null;
    function askValues() {
        if (askedValues) {
            return askedValues;
        }
        askedValues = loadValues().then((read) => read && leagueSettings(context).then((league) => (laterSeason(league, context.season) ? null : read))).then((found) => {
            values = found || null;
            if (values && state.data && shown()) {
                render();
            }
        }, (error) => console.warn("[fuad] couldn't load the players' values:", error));
        return askedValues;
    }
    const nameOf = (id) => names().get(id) || "another team";
    const offers = () => offersOf(state.data.fresh.pendingTrades, franchiseId);

    // whether this drawing is the Trades page the member sees: on the home page one left (another view,
    // the list for a proposal, another proposal) stays drawn, hidden, and mustn't touch the frame's
    // bar, the page's padding or Back's steps
    const shown = () => {
        if (!given) {
            return true;
        }
        const asked = askedProposal(window.location.hash);
        return mount.isConnected && document.documentElement.classList.contains("fuad-trades-on")
            && (proposal ? Boolean(asked) && asked.partner === proposal.partner : !asked);
    };
    const detour = (screen) => {
        if (window.fuadDetour && shown()) {
            window.fuadDetour(screen);
        }
    };

    // the values only where they'd show: an open proposal, or an offer made to the member
    const valuesWanted = () => Boolean(state.data && (proposal ? !closed() : offers().some((offer) => offer.received)));
    function render() {
        if (valuesWanted()) {
            askValues();
        }
        markSaving(mount, Boolean(state.busy));
        const active = document.activeElement;
        const acted = active && mount.contains(active) && active.dataset && active.dataset.act ? controlSelector(active.dataset) : null;
        const caret = active && active.tagName === "TEXTAREA" ? [active.selectionStart, active.selectionEnd] : null;
        if (shown()) {
            document.documentElement.classList.toggle("fuad-trades-barred", Boolean(proposal && state.data && !wide.matches && state.step !== "review"));
        }
        if (!state.data) {
            mount.innerHTML = loadingMarkup(state);
            return;
        }
        const v = view();
        if (!proposal) {
            // the list after a proposal on the home page: its steps' bar goes
            if (given) {
                detour(null);
            }
            mount.innerHTML = listMarkup(v);
        } else if (v.closed) {
            mount.innerHTML = closedMarkup(v);
        } else if (wide.matches) {
            detour(null);
            mount.innerHTML = deskProposal(v);
        } else {
            detour({title: stepTitle(state)});
            mount.innerHTML = phoneProposal(v);
        }
        const again = acted && mount.querySelector(acted);
        if (again && !again.disabled) {
            again.focus({preventScroll: true});
            if (caret && again.setSelectionRange) {
                again.setSelectionRange(...caret);
            }
        }
    }

    // ---- moves ----

    // Back to the proposal page's own entry first, so Back from the result leaves it rather than
    // landing on a finished proposal's steps; on the home page, the list read afresh
    const reloadList = (next) => {
        if (again && proposal && shown()) {
            // on the home page as on MFL's: back to the proposal's first entry, which becomes the list
            const toList = () => {
                const rest = {...(window.history.state || {})};
                delete rest.fuadTrade;
                window.history.replaceState(Object.keys(rest).length ? rest : null, "", listHref);
                if (window.fuadDetour) {
                    window.fuadDetour(null);
                }
                again(next);
            };
            // a popup open over the step is an entry of its own too (dialog.js replaceEntry)
            const steps = state.depth + (window.history.state && window.history.state.fuadDialog ? 1 : 0);
            if (steps > 0) {
                window.addEventListener("popstate", toList, {once: true});
                window.history.go(-steps);
            } else {
                toList();
            }
            return;
        }
        if (again) {
            again(next);
            return;
        }
        leaveFlash(FLASH_KEY, next);
        replaceEntry(list, proposal ? state.depth : 0);
    };

    // the member's pending trades, fresh, to confirm a move; null when they can't be read
    const readOffers = () => freshTrades(context).then((found) => offersOf(found, franchiseId)).catch(() => null);

    // after a move MFL's trades don't show: if they changed anyway, the page reloads to show them
    // `what` names the move for its failure line: "accept the offer from Kings"
    function failed(error, {after, offerId = null, what}) {
        console.warn("[fuad] trade move failed:", error);
        const ids = (list) => list.map((offer) => offer.id).sort().join();
        if (after && ids(after) !== ids(offers())) {
            reloadList({error: failedLine(what, error, {changed: true})});
            return;
        }
        // with the trades unread there's no telling whether MFL made it: its answer to a move it made
        // can be its Trades page, whose header warnings aren't a refusal
        const message = after ? failedLine(what, error) : "Move sent, but couldn’t be confirmed. Reload the page to check your trades.";
        state.busy = null;
        if (offerId) {
            state.failure[offerId] = message;
        } else {
            state.error = message;
        }
        render();
    }

    const answerUrl = (offerId) => {
        const form = page.answers.get(offerId);
        return form ? form.action : `${window.location.origin}/${context.season}/trade_response`;
    };

    async function answer(offer, action) {
        if (state.busy) {
            return;
        }
        state.busy = offer.id;
        state.failure[offer.id] = "";
        state.done = "";
        render();
        const partnerName = nameOf(offer.partner);
        const {answer: reply, error} = await sendMove(answerUrl(offer.id), () => ({method: "POST", body: answerFields(page.answers.get(offer.id), {tradeId: offer.id, leagueId: context.leagueId, action, comment: state.comment[offer.id] || ""})}));
        const after = await readOffers();
        if (!after || after.some((other) => other.id === offer.id)) {
            failed(error || new Refused(refusal(reply)), {after, offerId: offer.id, what: `${action === "accept" ? "accept" : "reject"} the offer from ${partnerName}`});
            return;
        }
        if (action !== "accept") {
            reloadList({done: stop(`Offer from ${partnerName} rejected`)});
            return;
        }
        // gone from the pending trades but not on the roster: it expired or was withdrawn. The roster
        // is read again a few times while it lacks them, as it can lag a move
        const players = offer.get.filter((id) => state.data.league.players.has(id));
        const roster = await readBack(() => rosterIds(context, franchiseId), (found) => players.every((id) => found.includes(id)));
        if (!roster) {
            reloadList({note: "Move sent, but couldn’t be confirmed. Review current trades below."});
        } else if (!players.every((id) => roster.includes(id))) {
            reloadList({error: failedLine(`accept the offer from ${partnerName}`, new Refused("it’s no longer open"))});
        } else {
            reloadList({done: stop(`Trade with ${partnerName} accepted`)});
        }
    }

    async function withdraw(offer) {
        if (state.busy) {
            return;
        }
        state.busy = offer.id;
        state.failure[offer.id] = "";
        state.done = "";
        render();
        const href = page.revokes.get(offer.id) || `${window.location.origin}/${context.season}/trade_response?L=${encodeURIComponent(context.leagueId)}&TRADE_ID=${encodeURIComponent(offer.id)}&ACTION=revoke`;
        const {answer: reply, error} = await sendMove(href, () => ({method: "GET"}));
        const after = await readOffers();
        if (!after || after.some((other) => other.id === offer.id)) {
            failed(error || new Refused(refusal(reply)), {after, offerId: offer.id, what: `withdraw your offer to ${nameOf(offer.partner)}`});
            return;
        }
        // gone from the pending trades, but the other team may have accepted it before: then the league's
        // trades have it. One made a moment ago may not be listed yet, so for an offer that brings the
        // member players, the roster having them and not those given says so too. The roster alone
        // can't: what was given may have gone in another offer of the same players.
        const players = state.data.league.players;
        const give = offer.give.filter((id) => players.has(id));
        const get = offer.get.filter((id) => players.has(id));
        const made = await freshTradesMade(context, offer.made).then((found) => tradeMade(found, offer, franchiseId)).catch((error) => {
            console.warn("[fuad] couldn't read the league's trades:", error);
            return null;
        });
        // one read at a time, as MFL asks
        const roster = !made && get.length ? await rosterIds(context, franchiseId).catch(() => null) : null;
        const arrived = Boolean(roster) && give.every((id) => !roster.includes(id)) && get.every((id) => roster.includes(id));
        if (made === null && !roster) {
            reloadList({note: "Move sent, but couldn’t be confirmed. Review current trades below."});
        } else if (made || arrived) {
            reloadList({error: failedLine(`withdraw your offer to ${nameOf(offer.partner)}`, new Refused("they accepted it first"))});
        } else {
            reloadList({done: stop(`Offer to ${nameOf(offer.partner)} withdrawn`)});
        }
    }

    // A counter sends the new offer first, then answers the original with MFL's counter (which
    // rejects it), so a failure can only leave the original open
    async function propose() {
        const check = proposalCheck(view());
        if (state.busy || check.blocked || check.empty || !state.expires || state.expires <= now()) {
            return;
        }
        state.busy = "send";
        state.error = "";
        render();
        const known = new Set(offers().map((offer) => offer.id));
        const {answer: reply, error} = await sendMove(proposal.form.action, () => ({method: "POST", body: proposalFields(proposal.form, {
            mine: franchiseId, partner: proposal.partner, give: check.give, get: check.get, expires: state.expires, message: state.message
        })}));
        const after = await readOffers();
        const made = after && findOffer(after.filter((offer) => !known.has(offer.id)), {partner: proposal.partner, give: check.give, get: check.get});
        if (!made) {
            failed(error || new Refused(refusal(reply)), {after, what: `send your ${state.counter ? "counter" : "offer"} to ${check.partnerName}`});
            return;
        }
        if (!state.counter) {
            reloadList({done: stop(`Offer sent to ${check.partnerName}`)});
            return;
        }
        const counter = state.counter;
        await sendMove(answerUrl(counter), () => ({method: "POST", body: answerFields(page.answers.get(counter), {tradeId: counter, leagueId: context.leagueId, action: "counter_proposal"})}));
        const left = await readOffers();
        if (!left || left.some((offer) => offer.id === counter)) {
            console.warn("[fuad] the countered offer may still be open");
            reloadList({done: stop(`Counter sent to ${check.partnerName}`), stillOpen: counter});
            return;
        }
        reloadList({done: stop(`Counter sent to ${check.partnerName}`)});
    }

    // ---- phone steps: each a history entry, so Back returns to the one before ----

    function goStep(step, {editing = false} = {}) {
        const depth = state.depth + 1;
        window.history.pushState({fuadTrade: {step, editing, depth}}, "");
        state.step = step;
        state.editing = editing;
        state.depth = depth;
        render();
        window.scrollTo(0, 0);
    }

    // the proposal's only: the list has no steps, and on the home page is drawn again on each arrival
    if (proposal) {
        window.addEventListener("popstate", function step(event) {
            // a drawing on the home page that a newer one has replaced
            if (given && !mount.isConnected) {
                window.removeEventListener("popstate", step);
                return;
            }
            if (!shown()) {
                return;
            }
            const entry = (event.state && event.state.fuadTrade) || {step: "give", editing: false, depth: 0};
            // Back that only closed a dialog over this step
            if ((entry.depth || 0) === state.depth && entry.step === state.step && entry.editing === state.editing) {
                return;
            }
            state.step = entry.step;
            state.editing = entry.editing;
            state.depth = entry.depth || 0;
            if (state.data) {
                render();
            }
        });
    }

    // ---- events ----

    // what each control does (its data-act), given the control and the offer it names
    const onClick = {
        player: (target) => {
            if (window.fuadOpenPlayer) {
                window.fuadOpenPlayer(target.dataset.id, {opener: target});
            }
        },
        answer: (target, offer) => {
            if (state.busy) {
                return;
            }
            const {id, answer: picked} = target.dataset;
            if (picked === "counter") {
                window.location.assign(proposeUrl(offer().partner, `counter-${encodeURIComponent(id)}`));
                return;
            }
            state.answer[id] = state.answer[id] === picked ? null : picked;
            state.failure[id] = "";
            render();
        },
        "send-answer": (target, offer) => answer(offer(), state.answer[target.dataset.id]),
        "reject-now": (target, offer) => answer(offer(), "reject"),
        ask: (target) => {
            state.asking = target.dataset.id;
            render();
        },
        keep: () => {
            state.asking = null;
            render();
        },
        // a phone's, or an upright iPad's, Contract or Value columns
        show: (target) => {
            state.show = target.dataset.show;
            render();
        },
        withdraw: (target, offer) => withdraw(offer()),
        next: () => {
            if (state.editing) {
                window.history.back();
            } else {
                goStep(state.step === "give" ? "get" : "review");
            }
        },
        edit: (target) => goStep(target.dataset.step, {editing: true}),
        back: () => {
            // the screen just left, or the Trades list when this page was opened directly
            if (document.referrer.startsWith(window.location.origin)) {
                window.history.back();
            } else {
                window.location.assign(list);
            }
        },
        expiry: (target) => {
            const choice = !state.busy && expiryOptions(view()).find((entry) => entry.key === target.dataset.key);
            if (choice) {
                state.expKey = choice.key;
                state.expires = choice.at;
                render();
            }
        },
        send: () => propose()
    };

    mount.addEventListener("click", (event) => {
        const target = event.target.closest("[data-act]");
        if (!target || target.disabled || !mount.contains(target) || !onClick[target.dataset.act]) {
            return;
        }
        onClick[target.dataset.act](target, () => offers().find((entry) => entry.id === target.dataset.id));
    });

    // the boxes and the expiry's date and hour
    const onChange = {
        tick: (target) => {
            const set = target.dataset.side === "give" ? state.give : state.get;
            if (target.checked) {
                set.add(target.dataset.id);
            } else {
                set.delete(target.dataset.id);
            }
            state.error = "";
            render();
        },
        date: () => pickTime(),
        hour: () => pickTime()
    };

    function pickTime() {
        const date = mount.querySelector("[data-act=date]").value.split("-").map(Number);
        const hour = Number(mount.querySelector("[data-act=hour]").value);
        const at = date.length === 3 ? zoneSeconds({year: date[0], month: date[1] - 1, day: date[2], hour}) : null;
        if (at) {
            state.expires = at;
            state.expKey = null;
        }
        render();
    }

    mount.addEventListener("change", (event) => {
        const act = event.target.dataset && event.target.dataset.act;
        if (onChange[act]) {
            onChange[act](event.target);
        }
    });

    mount.addEventListener("input", (event) => {
        const target = event.target;
        if (target.dataset.act === "comment") {
            state.comment[target.dataset.id] = target.value;
        } else if (target.dataset.act === "message") {
            state.message = target.value;
        }
    });

    wide.addEventListener("change", function relayout() {
        // a drawing on the home page that a newer one has replaced
        if (given && !mount.isConnected) {
            wide.removeEventListener("change", relayout);
        } else if (state.data) {
            render();
        }
    });

    // the proposal opens pre-filled: a counter with the offer, seen from the member's side; a player
    // from Rosters' popup (`#player-<id>`) ticked
    function prefill() {
        const hash = window.location.hash;
        const mineIds = new Set(proposal.mine.map((item) => item.id));
        const theirIds = new Set(proposal.theirs.map((item) => item.id));
        const counter = here ? here.counter : (hash.match(/^#counter-(\d+)$/) || [])[1];
        const offer = counter && offers().find((entry) => entry.id === counter && entry.received && entry.partner === proposal.partner);
        if (offer) {
            state.counter = offer.id;
            offer.give.filter((id) => mineIds.has(id)).forEach((id) => state.give.add(id));
            offer.get.filter((id) => theirIds.has(id)).forEach((id) => state.get.add(id));
        }
        const player = here ? here.player : (hash.match(/^#player-(\d+)$/) || [])[1];
        if (player && theirIds.has(player)) {
            state.get.add(player);
        } else if (player && mineIds.has(player)) {
            state.give.add(player);
        }
        const choices = expiryOptions(view());
        // the safer default in season: closed before Sunday's games; otherwise MFL's 7 days
        const first = choices.find((choice) => choice.key === "sunday") || choices.find((choice) => choice.key === "week");
        if (first) {
            state.expKey = first.key;
            state.expires = first.at;
        }
        if (!given) {
            window.history.replaceState({fuadTrade: {step: "give", editing: false, depth: 0}}, "");
            return;
        }
        // on the home page a proposal starts afresh at its first step: shown again from a later step's
        // entry, back to its first; the player comes out of the address, a counter stays in it
        const at = (window.history.state && window.history.state.fuadTrade && window.history.state.fuadTrade.depth) || 0;
        if (at > 0) {
            window.history.go(-at);
            return;
        }
        window.history.replaceState({...window.history.state, fuadTrade: {step: "give", editing: false, depth: 0}}, "",
            proposeUrl(proposal.partner, here.counter ? `counter-${here.counter}` : ""));
    }

    async function load() {
        render();
        // a proposal's values' file asked for beside MFL's reads, as a proposal shows them; the list's
        // only once it's known to have an offer made to the member
        if (proposal) {
            loadValues();
        }
        try {
            // the screens read both, so neither is kept until both are in: a redraw meanwhile (Back,
            // a phone turned) still shows the placeholder
            const {data, games} = await (reads || tradeReads(context, franchiseId));
            if (!data.league.franchises.get(franchiseId) || (proposal && !data.league.franchises.get(proposal.partner))) {
                throw new Error("the teams aren't in the rosters");
            }
            state.games = games;
            state.data = data;
        } catch (error) {
            loadFailed("Trades", error, body, giveWay);
            return;
        }
        // prefilled first, so a drawing as the values come in is the proposal as it starts
        if (proposal && !state.expires) {
            prefill();
        }
        // drawn with the values where they're wanted, so their columns don't arrive after and move the
        // sides, but not held up long for them (atMost)
        if (valuesWanted()) {
            await atMost(askValues());
        }
        render();
    }
    load();
    return {standAside};
}

// Moves › Trades on the home page (`#moves-trades`, a proposal `#moves-trades/<theirs>`), as a screen
// that writes (here.js); a proposal's counter goes with MFL's page as its #, should the view give way
export function drawTradesHere({context, franchiseId, addHref, teamHref, listHref}) {
    const listUrl = `${window.location.origin}/${context.season}/options?L=${encodeURIComponent(context.leagueId)}&O=05`;
    return drawHere({
        id: "fuad-trades", on: "fuad-trades-on", tap: "Moves/Trades", what: "your trades",
        url: () => {
            const asked = askedProposal(window.location.hash);
            return asked ? proposalHref(listUrl, {franchiseId, partner: asked.partner, then: asked.counter ? `counter-${asked.counter}` : ""}) : listUrl;
        },
        // a proposal's phone steps show their name in the frame's bar (render), until the view is left
        leave: () => {
            document.documentElement.classList.remove("fuad-trades-barred");
            if (window.fuadDetour) {
                window.fuadDetour(null);
            }
        },
        reads: () => tradeReads(context, franchiseId),
        closed: () => seasonClosed(context, "Moves"),
        draw: ({source, mount, standAside, flash, again, reads}) => drawTrades({context, franchiseId, addHref, teamHref, listHref, source, mount, standAside, flash, again, reads})
    });
}
