// Moves › IR: MFL's Injured Reserve page with v2's lists over it. Boxes pick moves to IR and
// activations, Pick a drop shows while activating needs one, and Save posts MFL's one form for them
// together, then reads the roster back before the page reloads to show it. MFL's form stays in the
// page underneath; anything v2 can't read leaves MFL's page. On the home page (`#moves-ir`,
// drawIRHere) it's drawn from MFL's page fetched there, and a save reads that page afresh rather than
// reload.

import {API_BASE, exportUrl, fetchExport} from "../lib/mfl.js";
import {pageFetch} from "./page-fetch.js";
import {strict, unlessChanged} from "./checked.js";
import {pageChanged, placeholders} from "./panel.js";
import {Refused, WIDE, failedLine, leaveFlash, limitsApply, loadData, loadFailed, readBack, refusal, rosterStatuses, send, takeFlash} from "./moves.js";
import {RIGHT_CLOSED, readRightsRefusal, teamState} from "./moves-model.js";
import {checkIR, dropChoices, injuryReport, irBlockText, irPageProblem, irFields, irGroups, movesText, readIRPage, rosterFromPage, savedMoves} from "./ir-model.js";
import {controlSelector, irMarkup, loadingMarkup, moveCount} from "./ir-view.js";
import {replaceEntry} from "./dialog.js";
import {drawHere, markSaving} from "./here.js";
import {closedNote, seasonClosed} from "./closed.js";
import {askedPlayer} from "./nav.js";

const FLASH_KEY = "fuad.irFlash";

// what IR reads besides MFL's page: the data, and today's report of who the NFL lists on IR and when
// he's expected back
function irReads(context, franchiseId) {
    return Promise.all([
        loadData(context, franchiseId),
        fetchExport(exportUrl(API_BASE, context.season, "injuries"), "injuries", {fetchImpl: pageFetch, check: strict}).catch(unlessChanged(null))
    ]);
}

// `source`, `mount`, `standAside`, `flash`, `again` and `reads`: on the home page (here.js drawHere)
export async function drawIR({context, franchiseId, dropHref, source = document, mount: given = null, standAside: leave = null, flash: left = null, again = null, reads = null}) {
    // on the home page there's no MFL page under it to fall back on: its failures leave for MFL's
    const body = given ? null : document.querySelector(".pagebody");
    if (!given && !body) {
        return;
    }
    const mount = given || document.createElement("div");
    mount.id = "fuad-ir";
    const show = () => {
        if (!given) {
            body.prepend(mount);
            document.documentElement.classList.add("fuad-ir-on");
        }
    };
    const standAside = leave || (() => {
        mount.remove();
        document.documentElement.classList.remove("fuad-ir-on");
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
    const page = readIRPage(source, franchiseId);
    // the teams' IR right taken away: a line saying IR is closed; not the page v2 knows (MFL changed
    // it), or another team's: MFL's own page, restyled
    if (!page) {
        const form = [...source.querySelectorAll("form")].find((node) => /\/ir$/.test(node.getAttribute("action") || "") && node.elements.FRANCHISE_ID);
        if (!form && readRightsRefusal(source, "Injured Reserve")) {
            mount.innerHTML = closedNote(RIGHT_CLOSED["Injured Reserve"]);
            show();
            return;
        }
        if (!form || form.elements.FRANCHISE_ID.value === franchiseId) {
            pageChanged("Injured Reserve page", irPageProblem(source));
        }
        standAside();
        return;
    }
    mount.innerHTML = `<section class="fuad-panel">${placeholders(8)}</section>`;
    show();

    const wide = window.matchMedia(WIDE);
    const flash = given ? left || {} : takeFlash(FLASH_KEY);
    const state = {
        data: null, report: null, busy: false,
        toIR: new Set(), activate: new Set(), drop: null,
        done: flash.done, error: flash.error || ""
    };

    const team = () => teamState(state.data.league, franchiseId, state.data.groups);
    const limits = () => limitsApply(state.data);
    const groups = () => irGroups(state.data.league, page, state.report);
    // a player who must come off IR is in every save while his box is open (bylaw 11.1; MFL takes no
    // lineup until he is)
    const musts = () => groups().onIR.filter((row) => row.must);
    const moves = () => {
        const activate = new Set(state.activate);
        musts().filter((row) => !row.off).forEach((row) => activate.add(row.player.playerId));
        return {toIR: [...state.toIR], activate: [...activate]};
    };
    const check = () => {
        const {toIR, activate} = moves();
        const needsDrop = checkIR(team(), {toIR, activate, limits: limits()}).needsDrop;
        // Pick a drop shows only while activating needs one; a drop picked earlier is let go when
        // not, or once it isn't a choice (he's moving to IR, or his penalty no longer fits)
        if (state.drop && (!needsDrop || !dropChoices(team(), page, {toIR, activate, limits: limits()})
            .some((choice) => choice.player.playerId === state.drop && !choice.off))) {
            state.drop = null;
        }
        const drop = state.drop;
        return {...checkIR(team(), {toIR, activate, drop, limits: limits()}), needsDrop, toIR, activate, drop};
    };
    const nameOf = (id) => {
        const player = state.data.league.players.get(id);
        return player ? player.fullName : id;
    };

    // ---- drawing ----

    function render() {
        markSaving(mount, state.busy);
        const active = document.activeElement;
        const acted = active && mount.contains(active) && active.dataset && active.dataset.act ? controlSelector(active.dataset) : null;
        if (!state.data) {
            mount.innerHTML = loadingMarkup(state);
            return;
        }
        mount.innerHTML = irMarkup({state, result: check(), groups: groups(), musts: musts(), team: team(), page, limits: limits(), wide: wide.matches, dropHref});
        const again = acted && mount.querySelector(acted);
        if (again && !again.disabled) {
            again.focus();
        }
    }

    // ---- saving ----

    // Shows the result after MFL's page reloads, or on the home page is read afresh
    function reloadWith(next) {
        if (again) {
            again(next);
            return;
        }
        leaveFlash(FLASH_KEY, next);
        replaceEntry(window.location.pathname + window.location.search);
    }

    // What MFL made of a save: the IR page it answered with, as the roster now stands, else the
    // rosters export, read again a few times while it shows nothing done
    async function readSaved(asked, answered) {
        if (answered) {
            const roster = rosterFromPage(answered);
            if (savedMoves(roster, asked).done.length) {
                return roster;
            }
        }
        return readBack(() => rosterStatuses(context, franchiseId), (roster) => !savedMoves(roster, asked).missed.length);
    }

    async function save() {
        const result = check();
        if (state.busy || irBlockText(result) || !moveCount(result)) {
            return;
        }
        const asked = {toIR: result.toIR, activate: result.activate, drop: result.drop};
        state.busy = true;
        state.error = "";
        state.done = null;
        render();
        let answer = "";
        let sent = false;
        try {
            answer = await send(page.form.action, {method: "POST", body: irFields(page.form, {franchiseId, ...asked})});
            sent = true;
        } catch (error) {
            console.warn("[fuad] couldn't save IR moves:", error);
        }
        const answered = sent ? readIRPage(new DOMParser().parseFromString(answer, "text/html"), franchiseId) : null;
        // MFL's reason, unless it answered with the IR page itself, whose marks aren't one
        const refused = new Refused(sent && !answered ? refusal(answer) : null);
        const roster = await readSaved(asked, answered);
        if (roster) {
            const {done, missed} = savedMoves(roster, asked);
            if (done.length) {
                reloadWith({
                    done: `Saved: ${movesText(done, nameOf)}.`,
                    error: missed.length ? failedLine(movesText(missed, nameOf, {undone: true}), refused) : ""
                });
                return;
            }
        }
        state.error = !roster && sent ? "Move sent, but couldn’t be confirmed. Reload the page to check your roster." : failedLine("save your IR moves", refused);
        state.busy = false;
        render();
        const again = mount.querySelector("[data-act=save]");
        if (again && !again.disabled) {
            again.focus();
        }
    }

    // ---- events ----

    // what each control does (its data-act)
    const onClick = {
        save: () => save(),
        player: (target) => {
            if (window.fuadOpenPlayer) {
                window.fuadOpenPlayer(target.dataset.id, {opener: target});
            }
        }
    };

    mount.addEventListener("click", (event) => {
        const target = event.target.closest("[data-act]");
        if (!target || target.disabled || !mount.contains(target) || !onClick[target.dataset.act]) {
            return;
        }
        onClick[target.dataset.act](target);
    });

    // the boxes and Pick a drop's choices; none while a save is in flight
    const tick = (set) => (target) => {
        if (target.checked) {
            set.add(target.dataset.id);
        } else {
            set.delete(target.dataset.id);
        }
    };
    const onChange = {
        toIR: tick(state.toIR),
        activate: tick(state.activate),
        drop: (target) => {
            state.drop = target.dataset.id;
        }
    };

    mount.addEventListener("change", (event) => {
        const target = event.target;
        const act = target.dataset && target.dataset.act;
        if (state.busy || !onChange[act]) {
            return;
        }
        onChange[act](target);
        state.error = "";
        state.done = null;
        render();
    });
    wide.addEventListener("change", function relayout() {
        // a drawing on the home page that a newer one has replaced
        if (given && !mount.isConnected) {
            wide.removeEventListener("change", relayout);
        } else if (state.data) {
            render();
        }
    });

    async function load() {
        render();
        try {
            const [data, injuries] = await (reads || irReads(context, franchiseId));
            if (!data.league.franchises.get(franchiseId)) {
                throw new Error("your team isn't in the rosters");
            }
            state.data = data;
            state.report = injuryReport(injuries);
        } catch (error) {
            loadFailed("IR", error, body, standAside);
            return;
        }
        // Rosters' popup IR opens with him ticked (`#player-<id>`, `#moves-ir/player-<id>`)
        const asked = askedPlayer(given ? "moves-ir" : null);
        if (asked && state.data) {
            const row = groups().canGo.find((entry) => entry.player.playerId === asked);
            if (row && !row.off) {
                state.toIR.add(asked);
            }
        }
        render();
        const ticked = asked && mount.querySelector(`[data-id="${asked}"][data-act=toIR]`);
        if (ticked) {
            ticked.scrollIntoView({block: "center"});
            ticked.focus({preventScroll: true});
        }
    }
    load();
    return {standAside};
}

// Moves › IR on the home page (`#moves-ir`), as a screen that writes (here.js)
export function drawIRHere({context, franchiseId, dropHref}) {
    return drawHere({
        id: "fuad-ir", on: "fuad-ir-on", tap: "Moves/IR", what: "your IR moves",
        url: `${window.location.origin}/${context.season}/options?L=${encodeURIComponent(context.leagueId)}&O=18`,
        reads: () => irReads(context, franchiseId),
        closed: () => seasonClosed(context, "Moves"),
        draw: ({source, mount, standAside, flash, again, reads}) => drawIR({context, franchiseId, dropHref, source, mount, standAside, flash, again, reads})
    });
}
