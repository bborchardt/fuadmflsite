// The player popup's NFL contract section (ui/nfl-contracts.js loads it)

import {esc} from "./html.js";
import {millions} from "./format.js";

// the deal, its cap hits from `season` on, and OverTheCap's page
export function contractSection(contract, season) {
    const hits = contract.capHits.filter(([year]) => year >= season);
    const deal = [`${contract.years} yr`, millions(contract.value), `${millions(contract.apy)}/yr`].join(" · ");
    const terms = [contract.guaranteed > 0 ? `${millions(contract.guaranteed)} guaranteed` : "No guarantees", `signed ${contract.signed}`].join(" · ");
    return `
    <section class="fuad-nfl" aria-labelledby="fuad-popup-nfl">
        <h3 id="fuad-popup-nfl" class="fuad-label fuad-popup-subhead"><span>NFL contract</span><span class="fuad-popup-sum">${esc(contract.team)}</span></h3>
        <div class="fuad-nfl-body">
            <p class="fuad-nfl-deal">${esc(deal)}</p>
            <p class="fuad-meta">${esc(terms)}</p>
            ${hits.length ? `<dl class="fuad-nfl-caps" aria-label="Cap hit by season">${hits.map(([year, amount]) => `<div><dt>${year}</dt><dd>${esc(millions(amount))}</dd></div>`).join("")}</dl>` : ""}
            ${contract.page ? `<a class="fuad-nfl-link" href="https://overthecap.com/player/${esc(contract.page)}/" target="_blank" rel="noopener">OverTheCap ›</a>` : ""}
        </div>
    </section>`;
}
