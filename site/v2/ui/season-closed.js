// Moves on a past season's site: once the league has a site for the next season, MFL locks this
// one's moves. Its Add, IR and Trades pages refuse at once; its Drop page takes the move and refuses
// it then. Each of the four screens says so instead, with a link to itself on the next season's site.

import {MflError, exportUrl, fetchExport} from "../lib/mfl.js";
import {esc} from "./html.js";
import {pageFetch} from "./page-fetch.js";
import {placeholders} from "./panel.js";
import {strict} from "./checked.js";
import {cached, saved} from "./store.js";
import {factsKey, seasonFacts} from "./context.js";
import {viewer} from "./page-fetch.js";

const DAY = 24 * 60 * 60 * 1000;
const key = (season) => `fuad.laterSite.${season}`;

const over = (facts) => Boolean(facts && facts.seasonEnd && Date.now() >= facts.seasonEnd);

// Whether the league has a site for the season after `season`. Only a season whose championship week
// has ended can (the season's facts), so in season, with its end stored, nothing is waited for or
// asked. After it, MFL is asked once a day: it answers 404, or an error, for a season with no site,
// as the daily job finds (jobs/daily.mjs leagueSeason), and that's kept; a member's moves can't make
// the next site, so a write doesn't make the answer stale. A read that fails is a no not kept, so the
// screens draw as ever and MFL's page has the last word. `asking()` is called before anything is
// waited for.
export async function laterSeasonSite(context, asking = () => {}) {
    const stored = saved(factsKey(context.season, viewer()));
    if (stored && stored.value && stored.value.seasonEnd && !over(stored.value)) {
        return false;
    }
    asking();
    const facts = await seasonFacts(context).catch(() => null);
    if (!over(facts)) {
        return false;
    }
    try {
        return await cached(key(context.season), DAY, async () => {
            try {
                await fetchExport(exportUrl(window.location.origin, Number(context.season) + 1, "league", {L: context.leagueId}), "league", {fetchImpl: pageFetch, check: strict});
                return true;
            } catch (error) {
                // an error MFL answered: one of its own (no status), or a 404
                if (error instanceof MflError && (error.status === 404 || (error.status === undefined && !error.cutOff && /MFL said/.test(error.message)))) {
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

// On a past season's site, draws that its moves are made on the next one's; whether it did. While
// anything is waited for, the screen's placeholders. `page(season)` is the screen's address on MFL for a season.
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
