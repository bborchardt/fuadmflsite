// The player popup's stats as HTML (ui/nfl-usage.js loads them): Usage, each week's in a table that
// scrolls sideways with the stat names and the season pinned, and Advanced, this season beside last
// with his place at his position under each figure.

import {esc} from "./html.js";
import {ordinal} from "./format.js";

const usageView = (table) => `
    <div class="fuad-stats-scroll" data-stats-view="usage">
        <table class="fuad-stats-usage">
            <thead><tr><td></td>${table.weeks.map((week) => `<th scope="col">Wk ${week}</th>`).join("")}<th scope="col" class="fuad-stats-season">Season</th></tr></thead>
            <tbody>${table.rows.map((row) => `<tr><th scope="row">${esc(row.label)}</th>${row.cells.map((cell) => (cell === null ? '<td class="fuad-faint">—</td>' : `<td>${esc(cell)}</td>`)).join("")}<td class="fuad-stats-season">${esc(row.season)}</td></tr>`).join("")}</tbody>
        </table>
    </div>`;

const advancedCell = (cell, now) => {
    if (!cell) {
        return `<td class="fuad-faint${now ? " fuad-stats-now" : ""}">—</td>`;
    }
    const rank = cell.rank ? `<span class="fuad-stats-rank">${esc(ordinal(cell.rank[0]))} of ${cell.rank[1]}</span>` : "";
    return `<td${now ? ' class="fuad-stats-now"' : ""}>${esc(cell.text)}${rank}</td>`;
};

const advancedView = (table, hidden) => `
    <div class="fuad-stats-advanced" data-stats-view="advanced"${hidden ? " hidden" : ""}>
        <table>
            <thead><tr><td></td>${table.years.map((year) => `<th scope="col">${year}</th>`).join("")}</tr></thead>
            <tbody>${table.rows.map((row) => `<tr><th scope="row">${esc(row.label)}</th>${row.cells.map((cell, index) => advancedCell(cell, index === 0)).join("")}</tr>`).join("")}</tbody>
        </table>
    </div>`;

const topLine = (line) => {
    const parts = [
        line.depth ? `<strong>${esc(line.depth)}</strong> on the depth chart` : "",
        line.team ? `${esc(line.team)} ${esc(line.plays)} plays a game, ${esc(line.passRate)} passes` : ""
    ].filter(Boolean);
    return parts.length ? `<p class="fuad-stats-top">${parts.join(" · ")}</p>` : "";
};

// the section, or "" with neither view; Usage first when he has both
export function statsSection({season, line, usage, advanced}) {
    if (!usage && !advanced) {
        return "";
    }
    const both = usage && advanced;
    return `
    <section class="fuad-stats" aria-labelledby="fuad-popup-stats">
        <h3 id="fuad-popup-stats" class="fuad-label fuad-popup-subhead"><span>${esc(season)} stats</span></h3>
        ${topLine(line)}
        ${both ? `<div class="fuad-switch-options fuad-stats-switch" role="group" aria-label="Stats">
            <button type="button" aria-pressed="true" data-stats-show="usage">Usage</button>
            <button type="button" aria-pressed="false" data-stats-show="advanced">Advanced</button>
        </div>` : ""}
        ${usage ? usageView(usage) : ""}${advanced ? advancedView(advanced, Boolean(usage)) : ""}
        <p class="fuad-meta fuad-stats-credit">Stats: <a href="https://github.com/nflverse/nflverse-data" target="_blank" rel="noopener">nflverse</a>, Next Gen Stats, PFR, FTN · Exp: <a href="https://github.com/ffverse/ffopportunity" target="_blank" rel="noopener">ffverse</a></p>
    </section>`;
}

// The section's switch, and the Usage table scrolled to the latest weeks. A switch keeps the buttons
// where they were on screen: the views differ in height, so scrolled down, a shorter one would pull
// the popup up under the finger. Where it can't scroll that far, the section is padded below instead.
export function wireStats(section, scroller = section.closest(".fuad-popup-layer")) {
    const scroll = section.querySelector(".fuad-stats-scroll");
    if (scroll) {
        scroll.scrollLeft = scroll.scrollWidth;
    }
    section.querySelectorAll("[data-stats-show]").forEach((button) => {
        button.addEventListener("click", () => {
            const before = button.getBoundingClientRect().top;
            section.style.minHeight = "";
            section.querySelectorAll("[data-stats-show]").forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
            section.querySelectorAll("[data-stats-view]").forEach((view) => {
                view.hidden = view.dataset.statsView !== button.dataset.statsShow;
            });
            if (!scroller) {
                return;
            }
            const moved = () => button.getBoundingClientRect().top - before;
            scroller.scrollTop += moved();
            const short = moved();
            if (short > 0) {
                section.style.minHeight = `${section.offsetHeight + short}px`;
                scroller.scrollTop += moved();
            }
        });
    });
}
