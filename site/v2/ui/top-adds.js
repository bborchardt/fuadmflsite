// MFL's most added players across its leagues (`topAdds`, from its API host, which only answers it
// there: on a league's own host it refuses), for Moves › Add's % Added column: player id → percent
// added. Asked for all it has (about 150, down to 1%); page-fetch.js keeps the answer 3 hours.

import {API_BASE, MflError, asArray, exportUrl, fetchExport} from "../lib/mfl.js";
import {lenient} from "./checked.js";
import {pageChanged} from "./panel.js";
import {pageFetch} from "./page-fetch.js";

// null with no players: MFL always lists some, so none is a change, not "none added"
export function topAddsPercent(section) {
    const players = asArray(section && section.player);
    if (!players.length) {
        return null;
    }
    // a player whose percent MFL left out (lenient's null) is left out too, shown as a dash
    return new Map(players.filter((player) => player.percent !== null).map((player) => [String(player.id), Number(player.percent)]));
}

export async function topAdds(season) {
    const found = topAddsPercent(await fetchExport(exportUrl(API_BASE, season, "topAdds", {COUNT: 1000}), "topAdds", {fetchImpl: pageFetch, check: lenient}));
    if (!found) {
        pageChanged("topAdds export", "no players");
        throw Object.assign(new MflError("topAdds", "MFL's export has changed: no players"), {changed: true});
    }
    return found;
}
