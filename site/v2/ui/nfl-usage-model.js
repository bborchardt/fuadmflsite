// The usage stats the NFL data hub publishes (jobs/nfl-usage.mjs): where they are, how they read, and
// the popup's rows from them. The file holds counts; shares are worked out here, a week's from the
// week's counts and the season's from the season's totals. No DOM or fetching.

import {NFL_DATA} from "./nfl-contracts-model.js";
import {scoreStats} from "./live-scoring.js";

// versioned: a change readers of this one can't take publishes usage/v2.json beside it
export const USAGE_FILE = "usage/v1.json";
export const USAGE_URL = `${NFL_DATA}${USAGE_FILE}`;

// nflverse's team codes where MFL's differ
const MFL_TEAM = {GB: "GBP", JAX: "JAC", KC: "KCC", LA: "LAR", LV: "LVR", NE: "NEP", NO: "NOS", SF: "SFO", TB: "TBB"};

const isCount = (value) => typeof value === "number" && Number.isFinite(value);
const COUNTS = ["snaps", "tgt", "ay", "car", "rzTgt", "rzCar", "att", "rzAtt", "glCar", "thirdDown", "deep", "ezTgt"];
const TEAM_COUNTS = ["plays", "dropbacks", "snaps", "tgt", "ay", "car", "rzTgt", "rzCar"];
const figure = (value) => Array.isArray(value) && isCount(value[0]) && (value.length === 1 || value.length === 3 && Number.isInteger(value[1]) && Number.isInteger(value[2]));
const pair = (value) => Array.isArray(value) && value.length === 2 && value.every(isCount);

const wholeWeek = (week) => Boolean(week) && Number.isInteger(week.week) && typeof week.team === "string"
    && COUNTS.every((field) => week[field] === undefined || isCount(week[field]))
    && (week.exp === undefined || Boolean(week.exp) && typeof week.exp === "object" && Object.values(week.exp).every(isCount));
const wholeFigures = (figures) => Boolean(figures) && typeof figures === "object"
    && Object.entries(figures).every(([stat, value]) => (/^(passTds|tds|yards)$/.test(stat) ? pair(value) : figure(value)));
const wholePlayer = (player) => Boolean(player) && Array.isArray(player.weeks) && player.weeks.every(wholeWeek)
    && (player.depth === undefined || typeof player.depth === "string")
    && (player.advanced === undefined || Boolean(player.advanced) && typeof player.advanced === "object"
        && Object.entries(player.advanced).every(([year, figures]) => /^\d{4}$/.test(year) && wholeFigures(figures)));
const wholeTeam = (team) => Boolean(team) && Boolean(team.weeks) && typeof team.weeks === "object"
    && Object.entries(team.weeks).every(([week, line]) => /^\d+$/.test(week) && Boolean(line) && TEAM_COUNTS.every((field) => isCount(line[field])));

// {season, lastWeek, teams: Map(team → Map(week → counts)), players: Map(mflId → player)}, or null for a
// file not as the job writes it: one with no player whole, or a team that isn't. A player not whole
// is left out, so one odd row costs his section, not everyone's.
export function readUsage(json) {
    const {season, teams, players} = json && typeof json === "object" ? json : {};
    if (!Number.isInteger(season) || !teams || typeof teams !== "object" || !players || typeof players !== "object" || Array.isArray(players)
        || !Object.values(teams).every(wholeTeam)) {
        return null;
    }
    const read = new Map(Object.entries(players).filter(([, player]) => wholePlayer(player)));
    if (!read.size) {
        return null;
    }
    const teamWeeks = new Map(Object.entries(teams).map(([team, {weeks}]) => [team, new Map(Object.entries(weeks).map(([week, line]) => [Number(week), line]))]));
    const lastWeek = Math.max(0, ...[...teamWeeks.values()].flatMap((weeks) => [...weeks.keys()]));
    return {season, lastWeek, teams: teamWeeks, players: read};
}

const percent = (part, whole) => (whole > 0 ? `${Math.round(part / whole * 100)}%` : "—");
const withShare = (part, whole) => (whole > 0 ? `${part} · ${Math.round(part / whole * 100)}%` : String(part));
const fixed = (value, places) => (Number.isFinite(value) ? value.toFixed(places) : "—");

// a row's figure from a player's counts and his team's, `mine` and `team` each a week's or the season's
const share = (field, teamField = field) => (mine, team) => withShare(mine[field] || 0, team[teamField] || 0);
const total = (field) => (mine) => String(mine[field] || 0);
const snapRate = (mine, team) => percent(mine.snaps || 0, team.snaps || 0);
const airShare = (mine, team) => percent(mine.ay || 0, team.ay || 0);
// 1.5 × target share + 0.7 × air yards share
const wopr = (mine, team) => (team.tgt > 0 && team.ay > 0 ? fixed(1.5 * (mine.tgt || 0) / team.tgt + 0.7 * (mine.ay || 0) / team.ay, 2) : "—");
const adot = (mine) => (mine.tgt > 0 ? fixed((mine.ay || 0) / mine.tgt, 1) : "—");
const rzTouches = (mine, team) => withShare((mine.rzTgt || 0) + (mine.rzCar || 0), (team.rzTgt || 0) + (team.rzCar || 0));

const USAGE_ROWS = {
    QB: [["Snap %", snapRate], ["Pass att", total("att")], ["Carries · share", share("car")], ["RZ pass att", total("rzAtt")], ["RZ carries", total("rzCar")]],
    RB: [["Snap %", snapRate], ["Carries · share", share("car")], ["Targets · share", share("tgt")], ["RZ touches · share", rzTouches],
        ["Goal-line carries", total("glCar")], ["3rd-down touches", total("thirdDown")]],
    WR: [["Snap %", snapRate], ["Targets · share", share("tgt")], ["Air yards share", airShare], ["WOPR", wopr], ["aDOT", adot],
        ["Deep targets", total("deep")], ["RZ targets · share", share("rzTgt")], ["End-zone targets", total("ezTgt")]]
};
USAGE_ROWS.TE = USAGE_ROWS.WR;

// whether the popup shows stats for a player at `position` (MFL's: QB, RB, WR, TE; not kickers or defenses)
export const statsPosition = (position) => Object.prototype.hasOwnProperty.call(USAGE_ROWS, position);

const sum = (lines, fields) => Object.fromEntries(fields.map((field) => [field, lines.reduce((all, line) => all + (line[field] || 0), 0)]));

// The Usage view: {weeks: [1…the season's last], rows: [{label, cells: [text, or null for a week he
// didn't play], season}]}, or null for a player with no weeks. The season's figure is his totals over
// his teams' totals for the weeks he played.
export function usageTable(player, read, position) {
    if (!player.weeks.length || !statsPosition(position)) {
        return null;
    }
    const byWeek = new Map(player.weeks.map((week) => [week.week, week]));
    const teamOf = (week) => (read.teams.get(week.team) || new Map()).get(week.week) || {};
    const weeks = Array.from({length: read.lastWeek}, (_, index) => index + 1);
    const mine = sum(player.weeks, COUNTS);
    const team = sum(player.weeks.map(teamOf), TEAM_COUNTS);
    return {
        weeks,
        rows: USAGE_ROWS[position].map(([label, cell]) => ({
            label,
            cells: weeks.map((number) => (byWeek.has(number) ? cell(byWeek.get(number), teamOf(byWeek.get(number))) : null)),
            season: cell(mine, team)
        }))
    };
}

// "WR1", and his team's plays a game and pass rate this season: {depth, team, plays, passRate}; the
// team is his latest week's, in MFL's code, or null with no weeks
export function teamLine(player, read) {
    const latest = player.weeks[player.weeks.length - 1];
    const weeks = latest ? [...(read.teams.get(latest.team) || new Map()).values()] : [];
    if (!weeks.length) {
        return {depth: player.depth || null, team: null};
    }
    const {plays, dropbacks} = sum(weeks, ["plays", "dropbacks"]);
    return {
        depth: player.depth || null,
        team: MFL_TEAM[latest.team] || latest.team,
        plays: (plays / weeks.length).toFixed(1),
        passRate: percent(dropbacks, plays)
    };
}

const signed = (places) => (value) => `${value > 0 ? "+" : ""}${value.toFixed(places)}`;
const places = (count) => (value) => value.toFixed(count);
const percentOf = (count) => (value) => `${value.toFixed(count)}%`;
const tdPair = ([expected, actual]) => `${expected.toFixed(1)} / ${actual}`;
const yardPair = ([expected, actual]) => `${Math.round(expected)} / ${Math.round(actual)}`;

const ADVANCED_ROWS = {
    QB: [["epa", "EPA per dropback", places(2)], ["cpoe", "CPOE", places(1)], ["adot", "aDOT", places(1)], ["timeToThrow", "Time to throw", places(2)],
        ["aggressiveness", "Aggressiveness", places(1)], ["pressure", "Pressure %", percentOf(1)], ["badThrow", "Bad throw %", percentOf(1)],
        ["passTds", "Exp pass TDs / TDs", tdPair]],
    RB: [["ryoe", "RYOE per carry", signed(2)], ["yacPerCarry", "Yards after contact per carry", places(1)], ["brokenTackles", "Broken tackles", places(0)],
        ["rushEpa", "EPA per carry", places(2)], ["eightBox", "8+ in the box %", percentOf(0)], ["tds", "Exp TDs / TDs", tdPair], ["yards", "Exp yards / yards", yardPair]],
    WR: [["separation", "Separation", places(1)], ["yacOverExpected", "YAC over expected", signed(1)], ["racr", "RACR", places(2)],
        ["targetEpa", "EPA per target", places(2)], ["drop", "Drop %", percentOf(1)], ["brokenTackles", "Broken tackles", places(0)],
        ["catchable", "Catchable target %", percentOf(0)], ["contested", "Contested target %", percentOf(0)],
        ["tds", "Exp TDs / TDs", tdPair], ["yards", "Exp yards / yards", yardPair]]
};
ADVANCED_ROWS.TE = ADVANCED_ROWS.WR;

const PAIRS = new Set(["passTds", "tds", "yards"]);

// The Advanced view: {years: [season, season - 1], rows: [{label, cells: [{text, rank: [place, of] or
// null}, or null]}]}, a row for each figure he has in either season; null for a player with none
export function advancedTable(player, season, position) {
    if (!player.advanced || !statsPosition(position)) {
        return null;
    }
    const years = [season, season - 1];
    const rows = ADVANCED_ROWS[position].map(([stat, label, format]) => ({
        label,
        cells: years.map((year) => {
            const value = (player.advanced[year] || {})[stat];
            if (!value) {
                return null;
            }
            return PAIRS.has(stat) ? {text: format(value), rank: null} : {text: format(value[0]), rank: value.length === 3 ? [value[1], value[2]] : null};
        })
    })).filter((row) => row.cells.some(Boolean));
    return rows.length ? {years, rows} : null;
}

// MFL's scoring codes for the hub's expected stats
const EXPECTED = {passYds: "PY", passTd: "#P", int: "IN", pass2: "P2", rushYds: "RY", rushTd: "#R", rush2: "R2", rec: "CC", recYds: "CY", recTd: "#C", rec2: "C2"};

// a week's expected stats scored by the league's rules (live-scoring.js readRules), as its points are
export function expectedPoints(expected, position, rules) {
    const stats = {};
    for (const [field, value] of Object.entries(expected)) {
        if (EXPECTED[field]) {
            stats[EXPECTED[field]] = value;
        }
    }
    return scoreStats(stats, position, rules);
}

// ---- Players › Stats ----

// a figure for a column: "—" for one he hasn't
const shown = (format) => (value) => (value === null ? "—" : format(value));
const whole = shown((value) => String(Math.round(value)));
const share100 = shown((value) => `${Math.round(value)}%`);
const tenths = shown((value) => value.toFixed(1));
const hundredths = shown((value) => value.toFixed(2));
const signedTenths = shown(signed(1));
const signedHundredths = shown(signed(2));
const percentTenths = shown(percentOf(1));
const ofTeam = (part, whole_) => (whole_ > 0 ? part / whole_ * 100 : null);

// the figures each advanced one is ranked against, as the hub has it (jobs/nfl-usage.mjs MEASURES): a
// receiver's broken tackles are his catches', an RB's his carries'
export const MEASURE = {
    epa: "pass", cpoe: "pass", passAdot: "pass", timeToThrow: "pass", aggressiveness: "pass", pressure: "pass", badThrow: "pass",
    ryoe: "rush", yacPerCarry: "rush", rushEpa: "rush", eightBox: "rush",
    separation: "catch", yacOverExpected: "catch", racr: "catch", targetEpa: "catch", drop: "catch", catchable: "catch", contested: "catch"
};
// the hub ranks a figure only for a player over its minimum, and always ranks these, which every
// player with the plays has (from the play-by-play): ranked on any, he's over the minimum
const ALWAYS_RANKED = {pass: ["epa"], rush: ["rushEpa"], catch: ["racr", "targetEpa"]};

// The season's figures, as numbers (null for one he hasn't), for Players' Stats columns and sorts, and
// the advanced ones he's under the minimum for, which a column dims and sorts last. Expected points
// are the season's, scored by the league's rules; null without them.
export function seasonFigures(player, read, position, rules) {
    const teamOf = (week) => (read.teams.get(week.team) || new Map()).get(week.week) || {};
    const mine = sum(player.weeks, COUNTS);
    const team = sum(player.weeks.map(teamOf), TEAM_COUNTS);
    const advanced = (player.advanced || {})[read.season] || {};
    const value = (stat) => (advanced[stat] ? advanced[stat][0] : null);
    const ranked = (measure) => ALWAYS_RANKED[measure].some((stat) => (advanced[stat] || []).length === 3);
    const figures = {
        expPts: rules ? player.weeks.reduce((all, week) => all + (week.exp ? expectedPoints(week.exp, position, rules) : 0), 0) : null,
        snap: ofTeam(mine.snaps, team.snaps), att: mine.att, tgt: mine.tgt, tgtShare: ofTeam(mine.tgt, team.tgt), car: mine.car,
        carShare: ofTeam(mine.car, team.car), airShare: ofTeam(mine.ay, team.ay),
        wopr: team.tgt > 0 && team.ay > 0 ? 1.5 * mine.tgt / team.tgt + 0.7 * mine.ay / team.ay : null,
        adot: mine.tgt > 0 ? mine.ay / mine.tgt : null, deep: mine.deep, rzTgt: mine.rzTgt, rzTgtShare: ofTeam(mine.rzTgt, team.rzTgt),
        rzTouches: mine.rzTgt + mine.rzCar, rzTouchShare: ofTeam(mine.rzTgt + mine.rzCar, team.rzTgt + team.rzCar),
        rzAtt: mine.rzAtt, rzCar: mine.rzCar, glCar: mine.glCar, ezTgt: mine.ezTgt, thirdDown: mine.thirdDown,
        brokenTackles: value("brokenTackles"),
        expPassTds: advanced.passTds ? advanced.passTds[0] : null, passTds: advanced.passTds ? advanced.passTds[1] : null,
        expTds: advanced.tds ? advanced.tds[0] : null, tds: advanced.tds ? advanced.tds[1] : null,
        expYards: advanced.yards ? advanced.yards[0] : null, yards: advanced.yards ? advanced.yards[1] : null
    };
    const below = new Set();
    for (const [stat, measure] of Object.entries(MEASURE)) {
        figures[stat] = value(stat === "passAdot" ? "adot" : stat);
        if (!ranked(measure)) {
            below.add(stat);
        }
    }
    if (!ranked(position === "RB" ? "rush" : "catch")) {
        below.add("brokenTackles");
    }
    return {figures, below};
}

// Players' Stats columns: [key, heading, format, first direction (1: lowest first)]; with a position
// picked its usage and advanced figures, else the usage every position has
const COLUMN = {
    snap: ["Snap %", share100], att: ["Pass att", whole], tgt: ["Targets", whole], tgtShare: ["Target share", share100], car: ["Carries", whole],
    carShare: ["Carry share", share100], airShare: ["Air yards share", share100], wopr: ["WOPR", hundredths], adot: ["aDOT", tenths],
    deep: ["Deep targets", whole], rzTgt: ["RZ targets", whole], rzTgtShare: ["RZ target share", share100], rzTouches: ["RZ touches", whole],
    rzTouchShare: ["RZ touch share", share100], rzAtt: ["RZ pass att", whole], rzCar: ["RZ carries", whole], glCar: ["Goal-line carries", whole],
    ezTgt: ["End-zone targets", whole], thirdDown: ["3rd-down touches", whole],
    epa: ["EPA per dropback", hundredths], cpoe: ["CPOE", tenths], passAdot: ["aDOT", tenths], timeToThrow: ["Time to throw", hundredths],
    aggressiveness: ["Aggressiveness", tenths], pressure: ["Pressure %", percentTenths, 1], badThrow: ["Bad throw %", percentTenths, 1],
    ryoe: ["RYOE per carry", signedHundredths], yacPerCarry: ["Yards after contact per carry", tenths], brokenTackles: ["Broken tackles", whole],
    rushEpa: ["EPA per carry", hundredths], eightBox: ["8+ in the box %", share100],
    separation: ["Separation", tenths], yacOverExpected: ["YAC over expected", signedTenths], racr: ["RACR", hundredths],
    targetEpa: ["EPA per target", hundredths], drop: ["Drop %", percentTenths, 1], catchable: ["Catchable target %", share100],
    contested: ["Contested target %", share100],
    expPassTds: ["Exp pass TDs", tenths], passTds: ["Pass TDs", whole], expTds: ["Exp TDs", tenths], tds: ["TDs", whole],
    expYards: ["Exp yards", whole], yards: ["Yards", whole]
};
const STATS_SETS = {
    All: {usage: ["snap", "att", "tgt", "car", "deep", "rzTouches", "glCar", "ezTgt", "thirdDown"], advanced: []},
    QB: {usage: ["snap", "att", "car", "carShare", "rzAtt", "rzCar", "glCar"],
        advanced: ["epa", "cpoe", "passAdot", "timeToThrow", "aggressiveness", "pressure", "badThrow", "expPassTds", "passTds"]},
    RB: {usage: ["snap", "car", "carShare", "tgt", "tgtShare", "rzTouches", "rzTouchShare", "glCar", "thirdDown"],
        advanced: ["ryoe", "yacPerCarry", "brokenTackles", "rushEpa", "eightBox", "expTds", "tds", "expYards", "yards"]},
    WR: {usage: ["snap", "tgt", "tgtShare", "airShare", "wopr", "adot", "deep", "rzTgt", "rzTgtShare", "ezTgt"],
        advanced: ["separation", "yacOverExpected", "racr", "targetEpa", "drop", "brokenTackles", "catchable", "contested", "expTds", "tds", "expYards", "yards"]}
};
STATS_SETS.TE = STATS_SETS.WR;

const column = (key) => ({key, label: COLUMN[key][0], format: COLUMN[key][1], first: COLUMN[key][2] || -1});

// the columns for the positions picked: {set: "WR", or "All" for none or several, usage, advanced}
export function statsColumns(positions) {
    const set = positions.length === 1 && statsPosition(positions[0]) ? positions[0] : "All";
    return {set, usage: STATS_SETS[set].usage.map(column), advanced: STATS_SETS[set].advanced.map(column)};
}

// every Stats column's first sort direction, by key, Exp pts's with them
export const STATS_DIRECTION = {expPts: -1, ...Object.fromEntries(Object.keys(COLUMN).map((key) => [key, column(key).first]))};
