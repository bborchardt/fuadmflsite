// League › Winners' Accounting (ui/accounting.js): Summary, the league's and each team's total, and
// Detailed, every entry by them, a list on phones and a card each on desktop. The league has no page.

import {esc} from "./html.js";
import {dateText, ledger} from "./format.js";

const nameOf = (row, teamHref) => (row.league ? esc(row.name) : `<a href="${esc(teamHref(row.id))}">${esc(row.name)}</a>`);
const muted = (amount) => (amount > 0 ? "" : " fuad-muted");
const entriesText = (count) => (count ? `${count} ${count === 1 ? "entry" : "entries"}` : "No entries");
const entryMarkup = (entry, tag = "li") => `<${tag} class="fuad-account-entry">
    <span class="fuad-row-text"><span>${esc(entry.description || "—")}</span>${entry.at === null ? "" : `<span class="fuad-meta">${esc(dateText(entry.at))}</span>`}</span>
    <span class="fuad-account-amount">${esc(ledger(entry.amount))}</span>
</${tag}>`;

export function summaryMarkup(rows, {viewer, teamHref}) {
    const mine = (row) => (row.id === viewer ? " fuad-row-mine" : "");
    const phone = `<ul class="fuad-rows fuad-phone-only">${rows.map((row) => `<li class="fuad-won${mine(row)}">
        <span class="fuad-row-text"><span class="fuad-row-title">${nameOf(row, teamHref)}</span><span class="fuad-meta">${row.league ? "The pot · " : ""}${entriesText(row.entries.length)}</span></span>
        <span class="fuad-won-total${muted(row.total)}">${esc(ledger(row.total))}</span>
    </li>`).join("")}</ul>`;
    const desktop = `<div class="fuad-table-scroll fuad-desktop-only"><table class="fuad-table">
        <thead><tr><th scope="col">Team</th><th scope="col" class="fuad-num">Entries</th><th scope="col" class="fuad-num">Credits</th><th scope="col" class="fuad-num">Debits</th><th scope="col" class="fuad-num">Total</th></tr></thead>
        <tbody>${rows.map((row) => `<tr${row.id === viewer ? ' class="fuad-row-mine"' : ""}>
            <th scope="row" class="fuad-team">${nameOf(row, teamHref)}</th>
            <td class="fuad-num">${row.entries.length || "—"}</td>
            <td class="fuad-num">${row.credit ? esc(ledger(row.credit)) : "—"}</td>
            <td class="fuad-num">${row.debit ? esc(ledger(row.debit)) : "—"}</td>
            <td class="fuad-num fuad-strong${muted(row.total)}">${esc(ledger(row.total))}</td>
        </tr>`).join("")}</tbody>
    </table></div>`;
    return phone + desktop;
}

export function detailedMarkup(rows, {viewer, teamHref}) {
    const phone = `<ul class="fuad-rows fuad-account-list fuad-phone-only">${rows.map((row) => `<li class="fuad-won${row.id === viewer ? " fuad-row-mine" : ""}">
        <span class="fuad-row-text"><span class="fuad-row-title">${nameOf(row, teamHref)}</span>${row.entries.length ? "" : '<span class="fuad-meta">No entries</span>'}</span>
        <span class="fuad-won-total${muted(row.total)}">${esc(ledger(row.total))}</span>
    </li>${row.entries.map((entry) => entryMarkup(entry)).join("")}`).join("")}</ul>`;
    const desktop = `<div class="fuad-account-cards fuad-desktop-only">${rows.map((row) => `<section class="fuad-account-card${row.id === viewer ? " fuad-row-mine" : ""}">
        <div class="fuad-account-card-head"><span class="fuad-row-title">${nameOf(row, teamHref)}</span><span class="fuad-won-total${muted(row.total)}">${esc(ledger(row.total))}</span></div>
        ${row.entries.length ? row.entries.map((entry) => entryMarkup(entry, "div")).join("") : '<span class="fuad-meta">No entries</span>'}
    </section>`).join("")}</div>`;
    return phone + desktop;
}
