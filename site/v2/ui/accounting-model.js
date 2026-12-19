// League › Winners' Accounting: every team's entries in MFL's accounting for a season, read from its
// export. The league-wide entries (franchise 0000) are the pot, which Winners shows.

import {asArray} from "../lib/mfl.js";
import {cents} from "../lib/payouts.js";

// a number MFL gave, else NaN, shown as "—" (lenient's null for one that won't read included)
const numberOf = (value) => (value === null || value === undefined || value === "" ? NaN : Number(value));

// `names`: the season's teams by id. Each team, with its entries in the order they were made and its
// credits, debits and total; best total first, a total not known last. A team MFL's accounting names
// that the season's teams don't is shown by its id.
export function accountRows(accounting, names) {
    const teams = new Map([...names].map(([id, name]) => [id, {id, name, entries: []}]));
    for (const entry of asArray(accounting && accounting.entry)) {
        const id = entry.franchise_id;
        if (!id || id === "0000") {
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
    const rank = (row) => (Number.isFinite(row.total) ? row.total : -Infinity);
    return rows.sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
}
