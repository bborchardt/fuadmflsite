// Rosters › Players' download: the players listed, in the list's order, as a CSV file a spreadsheet
// opens. Stats shown gives the Stats table's columns; any other Show the desktop's whole table, as a
// phone's Points, Value and Contract each show only two of its columns (ui/csv-model.js: its figures).

import {asText as text, csvText, fileName, known, plain} from "./csv-model.js";

const years = (player) => (player.fa ? "" : player.rfa ? "RFA" : player.years > 0 ? String(player.years) : player.lengthDue ? "length due" : "RFA");

// each column's heading and cell, by the table's key; `layout` is playerLayout's (rosters-view.js)
function columnsOf(layout) {
    const lead = [
        ["Player", (player) => text(player.name)],
        ["Position", (player) => text(player.position)],
        ["NFL team", (player) => text(player.nfl)]
    ];
    const team = ["Team", (player) => (player.fa ? "Free agent" : text(player.ownerName))];
    const label = (key) => (layout.columns.find(([each]) => each === key) || [])[1];
    const has = (key) => layout.columns.some(([each]) => each === key);
    const projected = has("projected") ? [["Proj", (player) => plain(player.projected, 1)]] : [];
    const points = [label("points"), (player) => plain(player.points, 1)];
    if (layout.stats) {
        const {formats} = layout.stats;
        const figureOf = (player, key) => (player.stats ? player.stats.figures[key] : null);
        const figures = layout.columns.filter(([key]) => key === "expPts" || formats.has(key)).map(([key, heading]) => [heading, (player) => {
            const value = figureOf(player, key);
            if (!known(value)) {
                return "";
            }
            return key === "expPts" ? value.toFixed(1) : formats.get(key)(value).replace(/,/g, "");
        }]);
        return [...lead, team, ...projected, points, ...figures];
    }
    const values = layout.values ? [["Redraft value", (player) => plain(player.redraft)], ["Dynasty value", (player) => plain(player.dynasty)]] : [];
    return [...lead, ["Bye", (player) => String(player.bye || "")], team,
        ["Salary", (player) => (player.fa || player.salary === null ? "" : plain(player.salary))], ["Years left", years],
        ...projected, points, ...values];
}

export function playersCsv(players, layout) {
    const columns = columnsOf(layout);
    return csvText([columns.map(([heading]) => heading), ...players.map((player) => columns.map(([, of]) => of(player)))]);
}

// "fuad-players-2026-week-15.csv", "fuad-players-stats-wr-2026-week-15.csv"; before the season,
// the season alone. `wordmark` is the league's (settings), `set` the Stats table's ("All", "WR")
export function playersFileName({wordmark, season, week, before, set = null}) {
    return fileName(wordmark, "players", ...(set ? ["stats", set === "All" ? "" : set] : []), season, ...(before ? [] : ["week", week]));
}

// how many the download's label counts ("Download these 855 players")
export const downloadLabel = (count) => `Download ${count === 1 ? "this player" : `these ${count} players`}`;
