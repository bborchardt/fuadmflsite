// The downloads of Rosters › Draft, All moves and League › Winners' Accounting: what each shows, as a
// CSV file (ui/csv.js). Players' is ui/players-file-model.js.

import {asText, csvText, known, plain} from "./csv.js";
import {isoDate} from "./format.js";
import {drafted, scaleAt} from "./rosters-model.js";

const money = (value) => plain(value, 2);
const dayOf = (seconds) => (known(seconds) ? isoDate(seconds) : "");

// `board`: rosters-model.js draftBoard's. Before the draft, each pick's team, the team it came from
// and what the scale pays there (`baselines`: rules.js rookieBaselines; null, not known); after it,
// who was taken and their salary now
export function draftCsv(board, {before, baselines}) {
    const picks = board.flatMap((round) => round.picks.map((pick) => ({round: round.round, pick})));
    if (before && !drafted(board)) {
        return csvText([["Round", "Pick", "Overall", "Team", "From", "Salary low", "Salary high"],
            ...picks.map(({round, pick}) => {
                const values = baselines ? scaleAt(pick.overall, baselines) : [];
                return [round, pick.number, pick.overall, asText(pick.teamName), asText(pick.from),
                    values.length ? Math.min(...values) : "", values.length ? Math.max(...values) : ""];
            })]);
    }
    return csvText([["Round", "Pick", "Overall", "Team", "Player", "Position", "Salary"],
        ...picks.map(({round, pick}) => [round, pick.number, pick.overall, asText(pick.teamName),
            pick.player ? asText(pick.player.name) : "", pick.player ? asText(pick.player.position) : "", plain(pick.salary)])]);
}

// `moves`: home-model.js recentMoves', newest first, as listed
export const movesCsv = (moves) => csvText([["Date", "Kind", "Team", "Move"],
    ...moves.map((move) => [dayOf(move.at), move.kind || "", asText(move.team), asText(move.what)])]);

export const movesLabel = (count) => `Download ${count === 1 ? "this move" : `these ${count} moves`}`;

// `rows`: accounting-model.js accountRows'. Summary, each one's totals; Detailed, every entry
export function accountingCsv(rows, mode) {
    if (mode === "detailed") {
        return csvText([["Team", "Date", "Description", "Amount"],
            ...rows.flatMap((row) => row.entries.map((entry) => [asText(row.name), dayOf(entry.at), asText(entry.description), money(entry.amount)]))]);
    }
    return csvText([["Team", "Entries", "Credits", "Debits", "Total"],
        ...rows.map((row) => [asText(row.name), row.entries.length, money(row.credit), money(row.debit), money(row.total)])]);
}

export const accountingLabel = (mode) => (mode === "detailed" ? "Download every entry" : "Download the summary");
