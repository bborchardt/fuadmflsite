// The NFL injury report as each run finds it, kept in league-data (injuries/<season>/<date>-<time>.json)
// through the regular season, for the anti-tanking rule's game-day exception (docs/design.md:
// Anti-tanking): what a starter's status was the day before his game. MFL keeps one report a week,
// taken the Monday after its Sunday games, so the days between are had only by keeping them.

import {existsSync, mkdirSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";

// so the day before week 1's first game, a Thursday's, is kept too
export const BEFORE_WEEK_1_DAYS = 7;

export const reportPath = (season, stamp) => join("injuries", String(season), `${stamp}.json`);

// when it was taken in the league's zone, as 2026-12-08-1432: a game's "day before" is the league's
export function leagueStamp(now, timeZone) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"})
        .formatToParts(now).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}`;
}

// when it was taken, MFL's time for the report, and each player's status and details, a player a line
// so two runs' reports compare line by line
export function keptReport(report, now, asArray) {
    const injuries = asArray(report.injury)
        .map(({id, status, details}) => ({id: String(id), status: String(status), ...(details ? {details: String(details)} : {})}))
        .sort((a, b) => a.id.localeCompare(b.id, "en", {numeric: true}));
    return `{"taken":${JSON.stringify(now.toISOString())},"timestamp":${JSON.stringify(String(report.timestamp || ""))},"injury":[\n`
        + injuries.map((injury) => JSON.stringify(injury)).join(",\n")
        + "\n]}\n";
}

// whether it wrote one. `state`: the league chores' (league-state.mjs), null when they couldn't read
// the league. Each run keeps its own, none replaced: a run is late in the day by hours on no fixed
// schedule, so which is a day's last word, and a day with none, are for the check to see.
export function run(ctx, state) {
    const {lib, dryRun, now, season, dataDir, dataIsThisLeagues, log, warning} = ctx;
    const {asArray} = lib.mfl;
    const {MIN_INJURY_REPORT} = lib.league;
    const {TIME_ZONE} = lib.zone;
    const {default: settings} = lib.settings;
    // a dry run of another league leaves this one's reports alone; a league without the rule needs none
    if (!dataIsThisLeagues || !settings.antiTanking) {
        return false;
    }
    // the league chores' failure is flagged already
    if (!state) {
        log("The league couldn't be read, so today's NFL injury report wasn't kept.");
        return false;
    }
    const {started, week1Kickoff, tankingOver, seasonOver} = state.built;
    // league-state.mjs sets seasonOver to null when the season's phase can't be told, and flags it
    if (seasonOver === null) {
        log("Where the season is couldn't be told, so today's NFL injury report wasn't kept.");
        return false;
    }
    const soon = Boolean(week1Kickoff) && now >= new Date(week1Kickoff.getTime() - BEFORE_WEEK_1_DAYS * 86400000);
    if (tankingOver || !(started || soon)) {
        return false;
    }
    const report = state.injuries;
    // as league.js's IR check: a short report didn't load properly
    if (!report || asArray(report.injury).length < MIN_INJURY_REPORT) {
        warning("Today's NFL injury report couldn't be had, so the anti-tanking check will have no report for today.");
        return false;
    }
    const path = reportPath(season, leagueStamp(now, TIME_ZONE));
    const file = join(dataDir, path);
    const text = keptReport(report, now, asArray);
    if (dryRun) {
        log(`Dry run: would keep today's NFL injury report as ${path}.`);
        return false;
    }
    // a run the same minute (a rerun by hand) found the same report; the first stays
    if (existsSync(file)) {
        return false;
    }
    mkdirSync(dirname(file), {recursive: true});
    writeFileSync(file, text);
    // the run's log, not the chore log the commissioner reads, which a report a day would crowd
    log(`Kept today's NFL injury report as ${path}.`);
    return true;
}
