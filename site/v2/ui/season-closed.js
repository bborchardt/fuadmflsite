// Moves on a past season's site: once the league has a site for the next season, MFL locks this
// one's moves. Its Add, IR and Trades pages refuse at once; its Drop page takes the move and refuses
// it then. Each of the four screens says so instead, with a link to itself on the next season's site.

import {MflError, exportUrl, fetchExport} from "../lib/mfl.js";
import {esc} from "./html.js";
import {pageFetch} from "./page-fetch.js";
import {placeholders} from "./panel.js";
import {strict} from "./checked.js";
import {cached} from "./store.js";

const DAY = 24 * 60 * 60 * 1000;

// Whether the league has a site for the season after `season`, asked once a day: MFL answers 404 for a
// season with no site, as the daily job finds (jobs/daily.mjs leagueSeason). One that can't be told
// counts as none, so the screens draw as ever and MFL's page has the last word.
export async function laterSeasonSite({season, leagueId}) {
    try {
        return await cached(`fuad.laterSite.${season}`, DAY, async () => {
            try {
                await fetchExport(exportUrl(window.location.origin, Number(season) + 1, "league", {L: leagueId}), "league", {fetchImpl: pageFetch, check: strict});
                return true;
            } catch (error) {
                if (error instanceof MflError && error.status === 404) {
                    return false;
                }
                throw error;
            }
        });
    } catch (error) {
        return false;
    }
}

// `href`: the screen on the next season's site
export function closedMarkup(season, href) {
    const next = Number(season) + 1;
    return `<section class="fuad-panel"><p class="fuad-empty">The ${esc(season)} season is over. Moves are made on the <a href="${esc(href)}">${next} site</a>.</p></section>`;
}

// Draws the screen's placeholders, then, on a past season's site, that its moves are made on the next
// one's; whether it did. `page(season)` is the screen's address on MFL for a season.
export async function seasonClosed(context, {mount, show, page}) {
    mount.innerHTML = `<section class="fuad-panel">${placeholders(8)}</section>`;
    show();
    if (!(await laterSeasonSite(context))) {
        return false;
    }
    mount.innerHTML = closedMarkup(context.season, page(Number(context.season) + 1));
    return true;
}
