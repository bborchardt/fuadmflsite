// Players' trade values as HTML (ui/nfl-values.js loads them): the popup's tiles, and the credit
// beside them wherever they show

import {esc} from "./html.js";
import {askedDay, trendText, valueText} from "./format.js";

// FantasyCalc's terms: its name, linked, beside the values wherever they show. `format` adds the
// league format the values are for, where a member is likeliest to compare them with its site's
export const valuesCredit = (values, {format = ""} = {}) => `<p class="fuad-meta fuad-values-credit">Values: <a href="https://fantasycalc.com" target="_blank" rel="noopener">FantasyCalc</a>, ${esc(askedDay(values.asked))}${format ? ` (${esc(format)})` : ""}</p>`;

// under a team's values (team-values-model.js): what they're from, FantasyCalc credited as above
export const teamValuesCredit = (values) => `<p class="fuad-meta fuad-values-credit">Values from <a href="https://fantasycalc.com" target="_blank" rel="noopener">FantasyCalc</a> (${esc(askedDay(values.asked))}). Current year = redraft, future years = dynasty.</p>`;

// under League › Power's dynasty value (dynasty-model.js)
export const dynastyCredit = (values) => `<p class="fuad-meta fuad-values-credit">Dynasty values from <a href="https://fantasycalc.com" target="_blank" rel="noopener">FantasyCalc</a> (${esc(askedDay(values.asked))})</p>`;

const tile = (label, value, trend) => `<div class="fuad-tile"><span class="fuad-label">${esc(label)}</span><span class="fuad-tile-value">${esc(valueText(value))}</span>${trend ? `<span class="fuad-meta">${esc(trend)}</span>` : ""}</div>`;

// the player popup's two values, each with its 30-day trend, and the credit
export function valueSection(player, values) {
    return `<section class="fuad-tiles fuad-value-tiles" aria-label="Trade value">${tile("Redraft value", player.redraft, trendText(player.redraftTrend))}${tile("Dynasty value", player.dynasty, trendText(player.dynastyTrend))}</section>
    ${valuesCredit(values)}`;
}
