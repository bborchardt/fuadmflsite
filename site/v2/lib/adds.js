// Adds waiting for a contract length. Shared by League Alerts and the daily job.

import settings from "./settings.js";
import {asArray, transactionSides} from "./mfl.js";

// league rule: a free agent or waiver add's length must be posted within this long of the add
export const CONTRACT_WINDOW_HOURS = settings.contracts.postWithinHours;
// "the hour", or "2 hours": how long an add's length has, for "due within …"
export const CONTRACT_WINDOW_TEXT = CONTRACT_WINDOW_HOURS === 1 ? "the hour" : `${CONTRACT_WINDOW_HOURS} hours`;

export function contractDeadline(add) {
    return add.added + CONTRACT_WINDOW_HOURS * 3600;
}

export function windowClosed(add, now) {
    return now >= contractDeadline(add);
}

const ADD_TYPES = new Set(["FREE_AGENT", "WAIVER", "BBID_WAIVER"]);
// who a move brings to a team, or takes off one: a trade's players count as added on both sides
function moves(transaction) {
    const {added, dropped, gave} = transactionSides(transaction);
    return transaction.type === "TRADE" ? {added: [...gave.franchise1, ...gave.franchise2], dropped: []} : {added, dropped};
}

// 0 years and last moved by the team's own add: that leaves out RFAs after the rollover, drafted
// rookies and players the commissioner loaded.
export function pendingAdds({rosters, transactions, players}) {
    const latest = new Map();
    for (const transaction of transactions) {
        const {added, dropped} = moves(transaction);
        for (const id of [...added, ...dropped]) {
            const seen = latest.get(id);
            if (!seen || Number(transaction.timestamp) >= Number(seen.timestamp)) {
                latest.set(id, transaction);
            }
        }
    }
    const pending = [];
    for (const franchise of asArray(rosters.franchise)) {
        for (const entry of asArray(franchise.player)) {
            const transaction = latest.get(entry.id);
            if (parseFloat(entry.contractYear) !== 0 || !transaction || !ADD_TYPES.has(transaction.type)
                || transaction.franchise !== franchise.id || !moves(transaction).added.includes(entry.id)) {
                continue;
            }
            pending.push({
                playerId: entry.id,
                name: (players.get(entry.id) || {name: `Player ${entry.id}`}).name,
                franchiseId: franchise.id,
                // the salary exactly as MFL has it, so writing the years leaves it unchanged
                salary: entry.salary,
                type: transaction.type,
                added: Number(transaction.timestamp)
            });
        }
    }
    return pending;
}

