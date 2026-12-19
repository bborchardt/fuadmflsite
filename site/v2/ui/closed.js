// A line in place of Lineup or a move's screen when it can't be used: on a season the league has
// renewed from, or Lineup once its season is over (asked before MFL's page or the screen's reads,
// so a finished season's site doesn't draw MFL's refusals), and a move whose right the commissioner
// has taken from the teams (MFL's refusal, read from its page).

import {esc} from "./html.js";
import {leagueSettings, newerSeason, seasonEnded} from "./context.js";

export const closedNote = (markup) => `<section class="fuad-panel fuad-closed-note"><span>${markup}</span></section>`;

// the newer season's home page: MFL's own address for it, or one made on this host
function seasonHome(context, newer) {
    return /^https:\/\/[^/]*myfantasyleague\.com\//.test(newer.url) ? newer.url
        : `${window.location.origin}/${newer.year}/home/${encodeURIComponent(context.leagueId)}`;
}

// `screen`: "Lineup" or "Moves". The note's markup, or null to draw the screen: a read that fails
// counts as open, the screen going on as ever. The league export is the one the header reads as the
// page loads (pageFetch shares it), kept a day; Lineup's season end is the facts' last copy, not waited for.
export async function seasonClosed(context, screen) {
    const league = await leagueSettings(context).catch(() => null);
    const newer = newerSeason(league, context.season);
    if (newer) {
        const done = screen === "Lineup" ? "Lineups are set" : "Moves are made";
        return closedNote(`The ${esc(context.season)} season is over. ${done} on the <a href="${esc(seasonHome(context, newer))}">${esc(newer.year)} site</a>.`);
    }
    if (screen === "Lineup" && seasonEnded(context)) {
        return closedNote(`The ${esc(context.season)} season is over.`);
    }
    return null;
}
