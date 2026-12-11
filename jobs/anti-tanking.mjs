// The anti-tanking check (docs/design.md: Anti-tanking): once a regular season week's games are over
// and its backups have gone in (backup-starters.mjs), each team that lost is checked for a starter on
// bye, or one who didn't play: after being on the NFL injury report the day before his game (the
// reports injury-reports.mjs keeps), or with no designation on the one kept, which may have come before
// that day's final report, or with none kept, for the commissioner to check; or off his team's game-day
// roster (injured reserve, released), which no report lists. Each is an item, with the line to post on
// the board if the loss shouldn't count (lib/tanking.js); the rule's backup exception is theirs to
// judge, so the team's backups at the position are listed. Each week is checked once, recorded in
// league-data; its items stand on the issue for a week.

import {existsSync, readFileSync, readdirSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {leagueStamp} from "./injury-reports.mjs";
import {firstOpenBackupWeek, loadNflverse, mflTeam, weekFinder, weekStatuses} from "./backup-starters.mjs";

// how long a week's items stand on the issue
export const ITEMS_DAYS = 7;
const DAY = 86400;

// nflverse's status for a starter off his team's game-day roster, whom no injury report lists: what
// the item says, and the post's reason
const OFF_ROSTER = {
    RES: ["was on the NFL's reserve list that week (injured reserve or the like)", "who was on a reserve list"],
    DEV: ["was on {team}'s practice squad that week", "who was on the practice squad"],
    CUT: ["had been released by {team}", "who had been released"],
    RET: ["had retired", "who had retired"]
};
const OTHER_OFF = ["wasn't on {team}'s active roster that week", "who wasn't on an active roster"];

const recordFile = ({dataDir}) => join(dataDir, "anti-tanking.json");

// "Sat Nov 21", of a league date as 2026-11-21
const dayLabel = (date) => {
    const day = new Date(`${date}T12:00:00Z`);
    const part = (options) => day.toLocaleDateString("en-US", {timeZone: "UTC", ...options});
    return `${part({weekday: "short"})} ${part({month: "short"})} ${day.getUTCDate()}`;
};
// "3:05pm", of a kept report's league time as 1505
const timeLabel = (hhmm) => {
    const hour = Number(hhmm.slice(0, 2));
    return `${hour % 12 || 12}:${hhmm.slice(2)}${hour < 12 ? "am" : "pm"}`;
};
// the league date before a league date
const dateBefore = (date) => new Date(Date.parse(`${date}T12:00:00Z`) - DAY * 1000).toISOString().slice(0, 10);
// 105.3, 110: a score as MFL shows it, without its trailing zeros
const score = (value) => String(Number(value));

// The kept reports' days, from their names (injury-reports.mjs: 2026-11-21-0714.json), and a lookup
// of the last one kept on the day before a kickoff (seconds): {day, time (league, 0714), statuses:
// player id → status}, null when no report was kept that day. `read` reads a report's file by its name.
export function dayBeforeReports(names, read, timeZone) {
    const last = new Map();
    for (const name of names.filter((each) => /^\d{4}-\d{2}-\d{2}-\d{4}\.json$/.test(each)).sort()) {
        last.set(name.slice(0, 10), name);
    }
    const reports = new Map();
    return (kickoff) => {
        const day = dateBefore(leagueStamp(new Date(kickoff * 1000), timeZone).slice(0, 10));
        if (!last.has(day)) {
            return null;
        }
        if (!reports.has(day)) {
            const {injury} = JSON.parse(read(last.get(day)));
            reports.set(day, {day, time: last.get(day).slice(11, 15), statuses: new Map(injury.map((entry) => [entry.id, entry.status]))});
        }
        return reports.get(day);
    };
}

// Each player's NFL team in a week, by MFL id, from nflverse's weekly rosters: that week's row, else
// the nearest week's before it, else after (a team on bye has no rows that week); undefined with none,
// as MFL's team is today's, not that week's.
export function weekTeams(rosterRows, idRows, week) {
    const mflId = new Map(idRows.filter((row) => row.mfl_id && row.gsis_id).map((row) => [row.gsis_id, row.mfl_id]));
    const best = new Map();
    for (const row of rosterRows) {
        const id = mflId.get(row.gsis_id);
        const distance = Number(row.week) - week;
        // before the week (or in it) ranks ahead of after: -0.5 for each week after
        const rank = distance <= 0 ? -distance : distance + 0.5;
        if (id && !(best.has(id) && best.get(id).rank <= rank)) {
            best.set(id, {rank, team: mflTeam(row.team)});
        }
    }
    return (id) => (best.get(id) || {}).team;
}

// The week's violations: [{key, text}], and what couldn't be checked: [reason].
// `matchups`: MFL's weekly results for the week; `names`: team id → name; `players`: MFL's players by
// id ({name, position, team}); `rosters`: team id → the ids on its active roster that week; `kickoffs`:
// NFL team → its game's kickoff (seconds), no entry on a bye; `teamOf`: weekTeams' lookup; `statuses`:
// nflverse's game-day status by player id ({status, team}); `unreported`: the NFL teams whose inactive
// list nflverse doesn't have; `dayBefore`: dayBeforeReports' lookup; `zone`: the league's ("CT").
export function weekViolations({week, matchups, names, players, rosters, kickoffs, teamOf, statuses, unreported = new Set(), dayBefore, zone}, {displayName, tankingLine, asArray}) {
    const found = [];
    const unchecked = [];
    const player = (id) => players.get(id) || {name: id, position: "", team: ""};
    const nameOf = (id) => displayName(player(id).name);
    // a team's defense, which nflverse doesn't list, is always its team's
    const nflTeam = (id) => (player(id).position === "Def" ? player(id).team : (statuses.get(id) || {}).team || teamOf(id));
    for (const matchup of asArray(matchups)) {
        const sides = asArray(matchup.franchise);
        for (const side of sides.filter((each) => each.result === "L")) {
            const team = names.get(side.id) || side.id;
            const other = sides.find((each) => each !== side);
            const lost = `${team} lost ${score(side.score)}–${score(other ? other.score : 0)}`;
            const starters = String(side.starters || "").split(",").filter(Boolean);
            const flag = (id, what, why, when = "If the loss doesn't count") => found.push({
                key: `Anti-tanking: week ${week} ${side.id} ${id}`,
                text: `Anti-tanking, week ${week}: ${lost}. ${what} ${when}, post as Commissioner in the Tanking topic: ${tankingLine({week, team, player: nameOf(id), why})}`
            });
            for (const id of starters) {
                // MFL's team is today's: a player traded or released since isn't on his new team's bye
                if (!nflTeam(id)) {
                    unchecked.push(`${team}'s ${nameOf(id)}: his NFL team that week isn't known`);
                    continue;
                }
                const kickoff = kickoffs.get(nflTeam(id));
                if (kickoff === undefined) {
                    flag(id, `${nameOf(id)} was on bye.`, "who was on bye");
                    continue;
                }
                // a team's defense plays whenever its team does
                if (player(id).position === "Def") {
                    continue;
                }
                if (unreported.has(nflTeam(id))) {
                    unchecked.push(`${team}'s ${nameOf(id)}: nflverse has no week ${week} inactive list for ${nflTeam(id)}`);
                    continue;
                }
                const status = statuses.get(id);
                if (!status) {
                    unchecked.push(`${team}'s ${nameOf(id)}: nflverse has no week ${week} status for him`);
                    continue;
                }
                if (status.status === "ACT") {
                    continue;
                }
                const position = player(id).position;
                const backups = (rosters.get(side.id) || []).filter((each) => !starters.includes(each) && player(each).position === position).map((each) => {
                    const theirs = kickoffs.get(nflTeam(each));
                    const theirReport = theirs === undefined ? null : dayBefore(theirs);
                    const how = !nflTeam(each) ? "not known" : theirs === undefined ? "on bye"
                        : theirReport ? theirReport.statuses.get(each) || "not on the report" : "not known";
                    return `${nameOf(each)} (${how})`;
                });
                const backupsLine = `Backups at ${position}: ${backups.join(", ") || "none"}.`;
                if (status.status !== "INA") {
                    const [what, reason] = OFF_ROSTER[status.status] || OTHER_OFF;
                    flag(id, `${nameOf(id)} ${what.replace("{team}", status.team)} and didn't play. ${backupsLine}`, `${reason} and didn't play`);
                    continue;
                }
                const report = dayBefore(kickoff);
                const designation = report && report.statuses.get(id);
                const why = "who was on the injury report the day before the game and didn't play";
                const kept = report && `${dayLabel(report.day)}, kept ${timeLabel(report.time)} ${zone}`;
                if (designation) {
                    flag(id, `${nameOf(id)} was ${designation} on the day-before report (${kept}) and didn't play. ${backupsLine}`, why);
                    continue;
                }
                // a game-day decision, which the rule excuses, unless the report kept came before that day's
                // final one: the run's time is GitHub's, often hours late, so the commissioner checks
                const unclear = report
                    ? `${nameOf(id)} didn't play and wasn't on the day-before report (${kept}): check whether he was on that day's final report.`
                    : `${nameOf(id)} didn't play, and no injury report was kept the day before his game: check whether he was on the final report.`;
                flag(id, `${unclear} ${backupsLine}`, why, "If he was on it and the loss doesn't count");
            }
        }
    }
    return {found, unchecked};
}

// Whether league-data changed. `backupsOpenFrom`: the first week whose backups are still to go in
// (backup-starters.mjs), which waits.
export async function run(ctx, {playerNames, built}, backupsOpenFrom, {nflverse = loadNflverse} = {}) {
    const {lib, dryRun, now, season, host, leagueId, dataDir, dataIsThisLeagues, log, choreLog, forCommissioner, warning, needsAttention, fetchFrom, nflSchedule} = ctx;
    const {GAME_HOURS, asArray, displayName} = lib.mfl;
    const {tankingApplies, tankingLine} = lib.tanking;
    const {WEEK_RESULTS, WEEK_ROSTERS} = lib.shapes;
    const {TIME_ZONE, ZONE} = lib.zone;
    // a league without the rule, or whose draft order a loss doesn't change (all-play's), has nothing to post
    if (!tankingApplies()) {
        return false;
    }
    // the injury reports kept are this league's
    if (!dataIsThisLeagues) {
        log("Anti-tanking: not checked, as the injury reports kept are another league's.");
        return false;
    }
    if (!built.weeks || built.seasonOver === null) {
        log("Anti-tanking: not checked, as the season's weeks aren't known.");
        return false;
    }
    const file = recordFile(ctx);
    const all = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    const record = all[season] || null;
    const checked = new Set(record ? record.checked : []);
    // the first week the season's reports let it check (checkWeeks), kept so a season with none asks MFL nothing again
    let from = record ? record.from : undefined;
    const items = record ? [...record.items] : [];
    const lastRegular = built.weeks.playoffsStart - 1;
    // with the backups going in, a week waits for them to be recorded, even when the chore didn't run
    // (not logged in), whose first open week then reads as none
    const backupsFrom = ctx.apply.backups && !ctx.backupsOff ? Math.min(backupsOpenFrom, firstOpenBackupWeek(ctx)) : backupsOpenFrom;
    const dir = join(dataDir, "injuries", String(season));
    const kept = existsSync(dir) ? readdirSync(dir).filter((name) => /^\d{4}-\d{2}-\d{2}-\d{4}\.json$/.test(name)).sort() : [];
    if (!kept.length) {
        log("Anti-tanking: no NFL injury report has been kept this season, so no week is checked yet.");
        return false;
    }
    // the weeks not yet checked, in turn, so a later one waits for an earlier; none asked of MFL once
    // the regular season's last is checked
    const checkWeeks = async () => {
        const schedule = nflSchedule;
        const kickoffsOf = async (week) => (await schedule(week)).map((game) => Number(game.kickoff)).filter((seconds) => seconds > 0);
        if (!(await kickoffsOf(1)).length) {
            log("Anti-tanking: MFL has no NFL schedule for the season yet.");
            return false;
        }
        const weekOf = weekFinder(kickoffsOf, built.weeks.championship);
        const current = await weekOf(now.getTime() / 1000) || built.weeks.championship + 1;
        // the first week checked is the first whose earliest game was a day or more after the first report
        // was kept: an earlier one's games have no report from the day before
        const firstKept = Date.parse(JSON.parse(readFileSync(join(dir, kept[0]), "utf8")).taken) / 1000;
        let first = await weekOf(firstKept) || built.weeks.championship + 1;
        if (first <= built.weeks.championship && Math.min(...await kickoffsOf(first)) < firstKept + DAY) {
            first++;
        }
        from = first;
        const dayBefore = dayBeforeReports(kept, (name) => readFileSync(join(dir, name), "utf8"), TIME_ZONE);
        const names = new Map([...built.franchises.values()].map((franchise) => [franchise.franchiseId, franchise.teamName]));
        let files = null;
        for (let week = first; week <= lastRegular && week < current; week++) {
            if (checked.has(week)) {
                continue;
            }
            const games = await schedule(week);
            // MFL leaves out an empty list: a past week without games isn't one without byes
            if (!games.length) {
                throw new Error(`MFL's NFL schedule for week ${week} has no games`);
            }
            const end = Math.max(...games.map((game) => Number(game.kickoff))) + GAME_HOURS * 3600;
            // each week in turn: a later one waits for this one
            if (!(end * 1000 < now.getTime())) {
                log(`Anti-tanking: week ${week}'s games aren't over yet.`);
                break;
            }
            if (week >= backupsFrom) {
                log(`Anti-tanking: week ${week} waits for its backup starters.`);
                break;
            }
            files = files || await nflverse(season);
            const {statuses, reported} = weekStatuses(files.rosters, files.ids, week);
            const kickoffs = new Map(games.flatMap((game) => asArray(game.team).map((team) => [team.id, Number(game.kickoff)])));
            const unreported = new Set([...kickoffs.keys()].filter((team) => !reported.has(team)));
            // a game never played (cancelled) never gets a list: after four days the week goes on without it
            const days = Math.floor((now.getTime() / 1000 - end) / DAY);
            if (unreported.size && days <= 4) {
                log(`Anti-tanking: nflverse doesn't have week ${week}'s inactive players for ${[...unreported].join(", ")} yet; the week waits.`);
                break;
            }
            if (unreported.size) {
                warning(`Anti-tanking: nflverse has no week ${week} inactive players for ${[...unreported].join(", ")}, ${days} days after its games; their starters weren't checked.`);
            }
            const matchups = (await fetchFrom(host, "weeklyResults", {L: leagueId, W: week}, "weeklyResults", season, WEEK_RESULTS)).matchup;
            // a finished week always has matchups: none is MFL not having them, not a week without losses
            if (!asArray(matchups).length) {
                throw new Error(`MFL's week ${week} results have no matchups`);
            }
            const rosters = new Map(asArray((await fetchFrom(host, "rosters", {L: leagueId, W: week}, "rosters", season, WEEK_ROSTERS)).franchise)
                .map((team) => [team.id, asArray(team.player).filter((entry) => !entry.status || entry.status === "ROSTER").map((entry) => entry.id)]));
            const {found, unchecked} = weekViolations({week, matchups, names, players: playerNames, rosters, kickoffs, teamOf: weekTeams(files.rosters, files.ids, week), statuses, unreported, dayBefore, zone: ZONE},
                {displayName, tankingLine, asArray});
            for (const reason of unchecked) {
                choreLog(`Anti-tanking: week ${week}: ${reason}, so it wasn't checked.`);
            }
            items.push(...found.map((item) => ({...item, week, at: now.toISOString()})));
            choreLog(`Anti-tanking: checked week ${week}: ${found.length ? `${found.length} for the commissioner` : "nothing found"}.`);
            checked.add(week);
        }
    };
    // a week's items stand for a week, whether posted or passed over: those found before are listed
    // first, so a check that fails doesn't take them off the issue
    const standing = (list) => list.filter((each) => now.getTime() - Date.parse(each.at) < ITEMS_DAYS * DAY * 1000)
        .forEach((item) => forCommissioner(item.text, item.key));
    const before = items.length;
    standing(items);
    // the weeks checked before one fails are listed and kept all the same: a chore that throws has
    // its record left uncommitted
    let failure = null;
    try {
        if (!checked.has(lastRegular) && !(from > lastRegular) && await checkWeeks() === false) {
            return false;
        }
    } catch (error) {
        failure = error;
    }
    standing(items.slice(before));
    const next = {from, checked: [...checked].sort((a, b) => a - b), items};
    if (dryRun || (!record && !checked.size && !(from > lastRegular)) || JSON.stringify(next) === JSON.stringify(record)) {
        if (failure) {
            throw failure;
        }
        return false;
    }
    all[season] = next;
    writeFileSync(file, JSON.stringify(all, null, 2) + "\n");
    if (failure) {
        needsAttention(`Anti-tanking: ${failure.message}`);
    }
    return true;
}
