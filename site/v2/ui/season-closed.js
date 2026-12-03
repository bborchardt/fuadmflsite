// Moves on a past season's site: once the league has a site for the next season, MFL locks this
// one's moves. Its Add, IR and Trades pages refuse at once; its Drop page takes the move and refuses
// it then. Each of the four screens says so instead, with a link to itself on the next season's site.

import {MflError, exportUrl, fetchExport} from "../lib/mfl.js";
import {esc} from "./html.js";
import {pageFetch} from "./page-fetch.js";
import {placeholders} from "./panel.js";
import {strict} from "./checked.js";
import {cached} from "./store.js";
import {seasonFacts} from "./context.js";

const DAY = 24 * 60 * 60 * 1000;
const key = (season) => `fuad.laterSite.${season}`;

// Whether the league has a site for the season after `season`. Only a season whose championship week
// has ended can (the season's facts, which the header has read), so in season nothing is asked.
// After it, MFL is asked once a day: it answers 404, or an error, for a season with no site, as the
// daily job finds (jobs/daily.mjs leagueSeason). A member's moves can't make the next site, so a
// write doesn't make the answer stale. One that can't be told counts as none, so the screens draw as
// ever and MFL's page has the last word. `asking()` is called before MFL is asked.
export async function laterSeasonSite(context, asking = () => {}) {
    const facts = await seasonFacts(context).catch(() => null);
    if (!(facts && facts.seasonEnd && Date.now() >= facts.seasonEnd)) {
        return false;
    }
    try {
        return await cached(key(context.season), DAY, async () => {
            asking();
            try {
                await fetchExport(exportUrl(window.location.origin, Number(context.season) + 1, "league", {L: context.leagueId}), "league", {fetchImpl: pageFetch, check: strict});
                return true;
            } catch (error) {
                if (error instanceof MflError && (error.status === 404 || /MFL said/.test(error.message))) {
                    return false;
                }
                throw error;
            }
        }, {changedByWrites: false});
    } catch (error) {
        return false;
    }
}

// `href`: the screen on the next season's site
export function closedMarkup(season, href) {
    const next = Number(season) + 1;
    return `<section class="fuad-panel"><p class="fuad-empty">The ${esc(season)} season is over. Moves are made on the <a href="${esc(href)}">${next} site</a>.</p></section>`;
}

// On a past season's site, draws that its moves are made on the next one's; whether it did. While MFL
// is asked, the screen's placeholders. `page(season)` is the screen's address on MFL for a season.
export async function seasonClosed(context, {mount, show, page}) {
    const closed = await laterSeasonSite(context, () => {
        mount.innerHTML = `<section class="fuad-panel">${placeholders(8)}</section>`;
        show();
    });
    if (closed) {
        mount.innerHTML = closedMarkup(context.season, page(Number(context.season) + 1));
        show();
    }
    return closed;
}
