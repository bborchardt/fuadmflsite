// League › Winners' Accounting: every entry in MFL's accounting for a season, read from its export:
// the league-wide ones (franchise 0000, the pot Winners splits) and each team's.

import {asArray} from "../lib/mfl.js";
import {cents} from "../lib/payouts.js";
import {asText, csvText, known, plain} from "./csv-model.js";
import {isoDate} from "./format.js";

// a number MFL gave, else NaN, shown as "—" (lenient's null for one that won't read included)
const numberOf = (value) => (value === null || value === undefined || value === "" ? NaN : Number(value));

// `names`: the season's teams by id. The league (`league: true`) first, then each team, best total
// first and a total not known last; each with its entries in the order they were made and its credits,
// debits and total. A team MFL's accounting names that the season's teams don't is shown by its id.
export function accountRows(accounting, names) {
    const league = {id: "0000", name: "League", league: true, entries: []};
    const teams = new Map([...names].map(([id, name]) => [id, {id, name, entries: []}]));
    teams.set("0000", league);
    for (const entry of asArray(accounting && accounting.entry)) {
        const id = entry.franchise_id;
        if (!id) {
            continue;
        }
        if (!teams.has(id)) {
            teams.set(id, {id, name: `Team ${id}`, entries: []});
        }
        const at = numberOf(entry.timestamp);
        teams.get(id).entries.push({description: entry.description || "", amount: numberOf(entry.amount), at: Number.isFinite(at) ? at : null});
    }
    const rows = [...teams.values()].map((team) => {
        // an entry without a time goes last, in MFL's order
        const entries = team.entries.map((entry, index) => ({entry, index}))
            .sort((a, b) => (a.entry.at ?? Infinity) - (b.entry.at ?? Infinity) || a.index - b.index).map(({entry}) => entry);
        const sum = (list) => cents(list.reduce((total, entry) => total + entry.amount, 0));
        const credit = sum(entries.filter((entry) => !(entry.amount < 0)));
        const debit = sum(entries.filter((entry) => entry.amount < 0));
        return {...team, entries, credit, debit, total: cents(credit + debit)};
    });
    const rank = (row) => (row.league ? Infinity : Number.isFinite(row.total) ? row.total : -Infinity);
    return rows.sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
}

// the download (ui/csv-model.js) of what's shown of accountRows' `rows`: Summary, each one's totals;
// Detailed, every entry, a debit negative
export function accountingCsv(rows, mode) {
    const money = (value) => plain(value, 2);
    if (mode === "detailed") {
        return csvText([["Team", "Date", "Description", "Amount"],
            ...rows.flatMap((row) => row.entries.map((entry) => [asText(row.name), known(entry.at) ? isoDate(entry.at) : "", asText(entry.description), money(entry.amount)]))]);
    }
    return csvText([["Team", "Entries", "Credits", "Debits", "Total"],
        ...rows.map((row) => [asText(row.name), row.entries.length, money(row.credit), money(row.debit), money(row.total)])]);
}

export const accountingLabel = (mode) => (mode === "detailed" ? "Download every entry" : "Download the summary");
