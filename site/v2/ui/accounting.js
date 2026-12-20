// League › Winners' Accounting: MFL's accounting report (`accounting_report`), linked from Winners'
// heading, with v2's page over it, drawn from the accounting export: the league's entries (which MFL's
// report leaves out) and each team's. Summary is each one's total; Detailed every entry, as a list on
// phones and a card each on desktop. MFL's report stays under it, for Basic view.

import {exportUrl, fetchExport} from "../lib/mfl.js";
import {lenient} from "./checked.js";
import {pageFetch} from "./page-fetch.js";
import {drawPanel, pageChanged} from "./panel.js";
import {keepHere, keptHere} from "./kept.js";
import {accountRows} from "./accounting-model.js";
import {detailedMarkup, summaryMarkup} from "./accounting-view.js";
import {downloadButton, fileName, saveFile} from "./csv.js";
import {accountingCsv, accountingLabel} from "./downloads-model.js";
import siteSettings from "../lib/settings.js";

const MINUTE = 60 * 1000;
const MODES = ["summary", "detailed"];

// the season's teams, from the page's `franchiseDatabase` (a past season's report is on that season's
// site). None means MFL has changed the page: drawn without, the teams with no entries would be missing.
function teamNames() {
    const names = new Map(Object.values(window.franchiseDatabase || {}).filter((team) => team && team.id && team.id !== "0000" && team.name)
        .map((team) => [team.id, String(team.name).trim()]));
    if (!names.size) {
        pageChanged("accounting report", "it has no franchiseDatabase");
        throw new Error("MFL's accounting report has no teams");
    }
    return names;
}

export function drawAccounting({context, franchiseId, teamHref}) {
    const body = document.querySelector(".pagebody");
    if (!body) {
        return false;
    }
    const viewer = franchiseId && franchiseId !== "0000" ? franchiseId : null;
    const root = document.createElement("main");
    root.id = "fuad-league";
    root.innerHTML = '<div class="fuad-league-view"><div></div></div>';
    body.prepend(root);
    document.documentElement.classList.add("fuad-accounting-on");
    const mount = root.querySelector(".fuad-league-view > div");

    // Summary or Detailed, as Back left it (ui/kept.js); any other way here starts on Summary
    const kept = keptHere("accounting");
    let mode = kept && MODES.includes(kept.mode) ? kept.mode : "summary";
    let drawn = [];
    const show = () => {
        mount.querySelectorAll("[data-mode]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === mode)));
        const download = mount.querySelector(".fuad-download");
        if (download) {
            download.setAttribute("aria-label", accountingLabel(mode));
            download.title = accountingLabel(mode);
        }
        mount.querySelectorAll("[data-shows]").forEach((part) => {
            part.hidden = part.dataset.shows !== mode;
        });
    };
    mount.addEventListener("click", (event) => {
        // the view shown: Summary's totals or Detailed's entries
        if (event.target.closest(".fuad-download")) {
            saveFile(fileName(siteSettings.wordmark, "accounting", mode === "detailed" ? "detailed" : "", context.season), accountingCsv(drawn, mode));
            return;
        }
        const button = event.target.closest("[data-mode]");
        if (button) {
            mode = button.dataset.mode;
            keepHere("accounting", {mode});
            show();
        }
        // MFL's report is under v2's page: Basic view, when the accounting can't load, stands v2 aside for it
        if (event.target.closest("[data-fuad-basic]")) {
            event.preventDefault();
            root.remove();
            document.documentElement.classList.remove("fuad-accounting-on");
        }
    });
    return drawPanel(mount, {
        heading: "Accounting", what: "the accounting", key: `fuad.accounting.${context.season}`, maxAge: 10 * MINUTE, rows: 10, basic: window.location.href,
        load: async () => {
            const accounting = await fetchExport(exportUrl(window.location.origin, context.season, "accounting", {L: context.leagueId}), "accounting", {fetchImpl: pageFetch, init: {cache: "no-store"}, check: lenient});
            return accountRows(accounting, teamNames());
        },
        render: (rows, part) => {
            const shown = {viewer, teamHref};
            drawn = rows;
            part.innerHTML = `<div class="fuad-account-bar"><div class="fuad-bar-toggles fuad-account-modes" role="group" aria-label="Report">
                    <button type="button" class="fuad-toggle" data-mode="summary">Summary</button><button type="button" class="fuad-toggle" data-mode="detailed">Detailed</button>
                </div>${rows.length ? downloadButton(accountingLabel(mode)) : ""}</div>
                ${rows.length ? `<div data-shows="summary">${summaryMarkup(rows, shown)}</div><div data-shows="detailed">${detailedMarkup(rows, shown)}</div>`
                    : '<p class="fuad-muted fuad-empty">No teams.</p>'}`;
            show();
        }
    });
}
