// The member's watch list, MFL's own (My Watch List): read with MFL's `myWatchList` export and
// changed with its import (ADD or REMOVE), from the member's own page. Read once a page and shared
// by the player popup, which changes it, and the Watching chips in Moves › Add and Rosters › Players,
// which hear of a change through the window's `fuad-watch` event.

import {exportUrl, httpStatus} from "../lib/mfl.js";
import {mflSend, pageFetch} from "./page-fetch.js";

// the Watching chips' star (filled by fuad.css when pressed)
export const STAR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z"></path></svg>';

let loading = null;
// changes MFL hasn't answered yet, player id → {on: whether he'll be watched, done: resolves when MFL
// answers, to the error if it refused}
const pending = new Map();

// The ids in MFL's answer: a list of players or one (`{"id": …}` or a bare id), or the ids as one
// comma-separated string, as the import takes them; none when the list is empty or the section missing
export function watchedIds(body) {
    const section = body && body.myWatchList;
    const players = section && typeof section === "object" ? section.player : section;
    return new Set([].concat(players || []).flatMap((player) => String(player && typeof player === "object" ? player.id : player).split(","))
        .map((id) => id.trim()).filter(Boolean));
}

// the player ids on the list
export function watchList({season, leagueId}) {
    if (!loading) {
        loading = pageFetch(exportUrl(window.location.origin, season, "myWatchList", {L: leagueId}), {cache: "no-store"})
            .then(async (response) => {
                if (!response.ok) {
                    throw Object.assign(new Error(httpStatus(response)), {status: response.status});
                }
                const body = await response.json();
                if (body.error) {
                    throw new Error(`MFL said "${typeof body.error === "object" ? body.error.$t || JSON.stringify(body.error) : body.error}"`);
                }
                return watchedIds(body);
            })
            .catch((error) => {
                loading = null;
                throw error;
            });
    }
    return loading;
}

// whether a player is watched, counting a change MFL hasn't answered yet; `done`, when one is waiting,
// resolves once MFL answers it, to the error if it refused
export function watchState(list, playerId) {
    const change = pending.get(String(playerId));
    return change ? {on: change.on, done: change.done} : {on: list.has(String(playerId)), done: null};
}

// puts a player on the list or takes him off; throws if MFL doesn't say OK. A change to MFL, so sent
// as a move is (mflSend): not held after MFL's 429 nor timed, as one cut off may still be made.
export function setWatched(context, playerId, on) {
    const id = String(playerId);
    const change = {on, done: null};
    const sent = send(context, id, on).finally(() => {
        if (pending.get(id) === change) {
            pending.delete(id);
        }
    });
    change.done = sent.then(() => null, (error) => error);
    pending.set(id, change);
    return sent;
}

async function send({season, leagueId}, id, on) {
    const response = await mflSend(`${window.location.origin}/${season}/import`, {
        method: "POST",
        credentials: "include",
        headers: {"Content-Type": "application/x-www-form-urlencoded"},
        body: new URLSearchParams({TYPE: "myWatchList", L: leagueId, [on ? "ADD" : "REMOVE"]: id})
    // the list's own, kept here (`pending`); nothing else changes
    }, {changes: false});
    const answer = await response.text();
    if (!response.ok || !/<status\b[^>]*>\s*OK\s*<\/status>/i.test(answer)) {
        throw Object.assign(new Error(`MFL didn't update the watch list: ${(/<error>([^<]*)<\/error>/.exec(answer) || [])[1] || httpStatus(response)}`), {status: response.status});
    }
    const list = await watchList({season, leagueId});
    list[on ? "add" : "delete"](id);
    window.dispatchEvent(new CustomEvent("fuad-watch", {detail: {playerId: id, on}}));
}

// `redraw` now, or once the player popup closes: redrawing under it would take away the row it opened
// from, and with it where focus and a phone's scroll return to. Each redraw runs once however many
// changes asked for it.
const waiting = new Set();
let watcher = null;
export function whenPopupClosed(redraw) {
    const layer = document.querySelector(".fuad-popup-layer");
    if (!layer || layer.hidden) {
        redraw();
        return;
    }
    waiting.add(redraw);
    if (!watcher) {
        watcher = new MutationObserver(() => {
            if (layer.hidden) {
                watcher.disconnect();
                watcher = null;
                const due = [...waiting];
                waiting.clear();
                due.forEach((run) => run());
            }
        });
        watcher.observe(layer, {attributes: true, attributeFilter: ["hidden"]});
    }
}
