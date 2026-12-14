// MFL's player list, which every section reads: one request a page, kept a day in the browser as
// [id, name, position, team, status] rows, about half the size of the export's objects (status
// "R" for a rookie of the export's season, else ""). Where it's only shown,
// a copy up to two days old draws the page at once and is asked for again behind it; Moves' checks and
// Home, whose forms write to MFL, wait for a fresh one.

import {API_BASE, asArray, exportUrl, fetchExport} from "../lib/mfl.js";
import {cached, cachedOrStale} from "./store.js";
import {mflFetch} from "./page-fetch.js";
import {strict} from "./checked.js";

const DAY = 24 * 60 * 60 * 1000;
const SHOWN_FOR = 2 * DAY;
export const PLAYERS_KEY = "fuad.playerList2";

export const playerRows = (players) => asArray(players && players.player).map((player) => [player.id, player.name, player.position, player.team, player.status === "R" ? "R" : ""]);

// a failed request is forgotten, so the next asks again
const loads = new Map();
function load(season) {
    if (!loads.has(season)) {
        loads.set(season, fetchExport(exportUrl(API_BASE, season, "players"), "players", {fetchImpl: mflFetch, check: strict}).then(playerRows).catch((error) => {
            loads.delete(season);
            throw error;
        }));
    }
    return loads.get(season);
}

// the export's shape, {player: [{id, name, position, team, status?}]}, status only for a rookie as MFL gives it
export async function playerList(season, {fresh = false} = {}) {
    const key = `${PLAYERS_KEY}.${season}`;
    // kept as long as the stale read below shows it, whichever read saved it
    const rows = await (fresh ? cached(key, DAY, () => load(season), {keptFor: SHOWN_FOR}) : cachedOrStale(key, DAY, SHOWN_FOR, () => load(season)));
    return {player: rows.map(([id, name, position, team, status]) => (status ? {id, name, position, team, status} : {id, name, position, team}))};
}
