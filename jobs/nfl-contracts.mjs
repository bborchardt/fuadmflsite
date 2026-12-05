// NFL contracts for v2's player popup, one of the NFL data hub's sources (jobs/nfl-data.mjs,
// docs/design.md: NFL data): OverTheCap's, as nflverse publishes them each day, each matched to MFL's
// player id by DynastyProcess's ids.

import {parquetReadObjects} from "hyparquet";
import {PLAYER_IDS, readCsv} from "./backup-starters.mjs";
import {networkError} from "./network-error.mjs";

export const NAME = "NFL contracts";
// who the hub's page credits, a line each: what, from whom
export const CREDITS = [
    {what: "NFL contracts", by: [["OverTheCap", "https://overthecap.com"], ["nflverse", "https://github.com/nflverse/nflverse-data"]]},
    {what: "Player ids", by: [["DynastyProcess", "https://github.com/dynastyprocess/data"]]}
];
export const NFLVERSE_CONTRACTS = "https://github.com/nflverse/nflverse-data/releases/download/contracts/historical_contracts.parquet";
// the hub's file, versioned as v2 reads it (ui/nfl-contracts-model.js): a change v2's reader can't
// take is written as v2.json beside it
export const CONTRACTS_FILE = "contracts/v1.json";
// every file this source writes, so the hub can tell one it no longer writes from one it couldn't
export const FILES = [CONTRACTS_FILE];
// the positions a fantasy roster holds, as OverTheCap names them
const POSITIONS = new Set(["QB", "RB", "WR", "TE", "K"]);
// as nflverse's file has them (its Parquet schema, read in December 2026: season_history, not the
// data dictionary's cols; year_signed a 32-bit integer, so a Number, not a BigInt)
const COLUMNS = ["position", "team", "is_active", "year_signed", "years", "value", "apy", "guaranteed", "player_page", "gsis_id", "season_history"];
// a week's contracts match about 765 players; far fewer is a file or id list that has changed, not a
// league of free agents
export const MIN_PLAYERS = 300;

const money = (millions) => Math.round(millions * 1000) / 1000;

// {mflId: contract}: each fantasy player's active contract, with its cap hits from the year `from` on.
// Throws on a file or id list whose fields aren't there, or that matches too few players to be the
// one it was, rather than write a file that reads as "no contracts".
export function nflContracts(rows, ids, from) {
    const first = rows[0] || {};
    const missing = COLUMNS.filter((column) => !(column in first));
    if (missing.length) {
        throw new Error(`nflverse's contracts file has changed: no ${missing.join(", ")}`);
    }
    if (!ids.length || !("mfl_id" in ids[0]) || !("gsis_id" in ids[0])) {
        throw new Error("DynastyProcess's player ids have changed: no mfl_id or gsis_id");
    }
    const known = (id) => id && id !== "NA";
    const mflOf = new Map();
    for (const row of ids) {
        if (known(row.mfl_id) && known(row.gsis_id) && !mflOf.has(row.gsis_id)) {
            mflOf.set(row.gsis_id, row.mfl_id);
        }
    }
    const players = new Map();
    for (const row of rows) {
        const id = row.is_active && POSITIONS.has(row.position) && mflOf.get(row.gsis_id);
        // a row without a year or an amount is left out, as v2 would leave it out of the popup
        const guaranteed = row.guaranteed === null || row.guaranteed === undefined ? 0 : row.guaranteed;
        const amounts = [row.value, row.apy, guaranteed];
        if (!id || !(Number(row.years) > 0) || !Number.isInteger(row.year_signed) || !amounts.every((amount) => Number.isFinite(amount) && amount >= 0)) {
            continue;
        }
        // a player with two active rows: his latest, or the larger; two alike but for the team (one
        // team's release not yet recorded) read as both, as OverTheCap writes a move in the season
        const had = players.get(id);
        if (had && (had.signed > Number(row.year_signed) || (had.signed === Number(row.year_signed) && had.value >= money(row.value)))) {
            const alike = had.signed === Number(row.year_signed) && had.value === money(row.value) && had.years === Number(row.years)
                && had.apy === money(row.apy) && had.guaranteed === money(guaranteed);
            if (alike && had.team !== row.team) {
                had.team = [...had.team.split("/"), String(row.team || "")].filter((team, i, all) => team && all.indexOf(team) === i).sort().join("/");
            }
            continue;
        }
        const capHits = (row.season_history || [])
            .filter((year) => year && /^\d{4}$/.test(year.year) && Number(year.year) >= from && Number.isFinite(year.cap_number) && year.cap_number > 0)
            .map((year) => [Number(year.year), money(year.cap_number)]);
        const page = String(row.player_page || "").match(/^https:\/\/overthecap\.com\/player\/([\w-]+\/\d+)\/?$/);
        players.set(id, {
            team: String(row.team || ""), signed: Number(row.year_signed), years: Number(row.years),
            value: money(row.value), apy: money(row.apy), guaranteed: money(guaranteed),
            capHits, page: page ? page[1] : null
        });
    }
    if (players.size < MIN_PLAYERS) {
        throw new Error(`only ${players.size} players' contracts matched MFL's ids, under the ${MIN_PLAYERS} expected: nflverse's contracts or DynastyProcess's ids may have changed`);
    }
    return players;
}

// the file, a player a line, by id, so a day's change is a line's
export function contractsText(from, players) {
    const lines = [...players.keys()].sort().map((id) => `${JSON.stringify(id)}:${JSON.stringify(players.get(id))}`);
    return `{"source":"OverTheCap, via nflverse","capHitsFrom":${from},"players":{\n${lines.join(",\n")}\n}}\n`;
}

async function download(url, fetchImpl) {
    const response = await fetchImpl(url, {signal: AbortSignal.timeout(120000)}).catch((error) => {
        throw new Error(`Couldn't load ${url}: ${networkError(error)}`);
    });
    if (!response.ok) {
        throw new Error(`Couldn't load ${url}: HTTP ${response.status}`);
    }
    return response;
}

const body = (url, response, read) => read(response).catch((error) => {
    throw new Error(`Couldn't load ${url}: ${networkError(error)}`);
});

// The hub's source: {files: {path: text}, summary}. Cap hits from last year on, as a league's
// season may still be last year's (until its renewal), and the popup shows its season's on.
export async function make({now = new Date(), fetchImpl = fetch} = {}) {
    const from = now.getUTCFullYear() - 1;
    const [rows, ids] = await Promise.all([
        download(NFLVERSE_CONTRACTS, fetchImpl).then((response) => body(NFLVERSE_CONTRACTS, response, (each) => each.arrayBuffer()))
            .then((file) => parquetReadObjects({file, columns: COLUMNS})),
        download(PLAYER_IDS, fetchImpl).then((response) => body(PLAYER_IDS, response, (each) => each.text())).then(readCsv)
    ]);
    const players = nflContracts(rows, ids, from);
    return {files: {[CONTRACTS_FILE]: contractsText(from, players)}, summary: `${players.size} players`};
}
