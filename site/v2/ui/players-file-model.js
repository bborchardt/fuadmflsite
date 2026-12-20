// Rosters › Players' download: the players listed, in the list's order, as a CSV file a spreadsheet
// opens. Stats shown gives the Stats table's columns; any other Show the desktop's whole table, as a
// phone's Points, Value and Contract each show only two of its columns. Figures are plain numbers
// (no $, commas or "yrs") so a spreadsheet sorts and sums them; what isn't known is an empty cell.

const known = (value) => typeof value === "number" && Number.isFinite(value);
const plain = (value, digits = 0) => (known(value) ? value.toFixed(digits) : "");
// a name a member typed (a team's), which a spreadsheet would run as a formula if it starts with one
// of these, kept as text by a leading quote; figures aren't, so "+1.5" stays a number
const text = (value) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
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

// a cell with a comma, quote or line break quoted, its quotes doubled
const cell = (value) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

// the file's text: a byte order mark, which has Excel read it as UTF-8 (a name's accent or curly
// apostrophe), and Windows line endings, as Excel writes them
export function playersCsv(players, layout) {
    const columns = columnsOf(layout);
    const lines = [columns.map(([heading]) => heading), ...players.map((player) => columns.map(([, of]) => of(player)))];
    return `\ufeff${lines.map((line) => line.map((value) => cell(String(value))).join(",")).join("\r\n")}\r\n`;
}

// "fuad-players-2026-week-15.csv", "fuad-players-stats-wr-2026-week-15.csv"; before the season,
// the season alone. `wordmark` is the league's (settings), `set` the Stats table's ("All", "WR")
export function playersFileName({wordmark, season, week, before, set = null}) {
    const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const parts = [slug(wordmark) || "league", "players", ...(set ? ["stats", ...(set === "All" ? [] : [slug(set)])] : []), season, ...(before ? [] : ["week", week])];
    return `${parts.join("-")}.csv`;
}

// how many the download's label counts ("Download these 855 players")
export const downloadLabel = (count) => `Download ${count === 1 ? "this player" : `these ${count} players`}`;
