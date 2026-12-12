// Usage and advanced stats for v2's player popup, one of the NFL data hub's sources (jobs/nfl-data.mjs,
// docs/design.md: NFL data). Counted from nflverse's play-by-play and snap counts, with Next Gen Stats',
// PFR's and FTN's figures and ffverse's expected stats, each matched to MFL's player id by
// DynastyProcess's ids. The file holds counts, not shares: v2 divides a player's by his team's, for a
// week or the season, and scores the expected stats by the league's own rules.

import {parquetReadObjects} from "hyparquet";
import {PLAYER_IDS, readCsv} from "./backup-starters.mjs";
import {networkError} from "./network-error.mjs";

export const NAME = "Usage stats";
export const CREDITS = [
    {what: "Play-by-play, snap counts, Next Gen Stats, PFR's advanced stats, FTN's charting and depth charts", by: [["nflverse", "https://github.com/nflverse/nflverse-data"]]},
    {what: "Expected stats", by: [["ffverse", "https://github.com/ffverse/ffopportunity"]]}
];
export const USAGE_FILE = "usage/v1.json";
export const FILES = [USAGE_FILE];

const NFLVERSE = "https://github.com/nflverse/nflverse-data/releases/download";
export const URLS = {
    pbp: (season) => `${NFLVERSE}/pbp/play_by_play_${season}.parquet`,
    snaps: (season) => `${NFLVERSE}/snap_counts/snap_counts_${season}.parquet`,
    ftn: (season) => `${NFLVERSE}/ftn_charting/ftn_charting_${season}.parquet`,
    depth: (season) => `${NFLVERSE}/depth_charts/depth_charts_${season}.parquet`,
    ngs: (kind) => `${NFLVERSE}/nextgen_stats/ngs_${kind}.parquet`,
    pfr: (kind) => `${NFLVERSE}/pfr_advstats/advstats_season_${kind}.parquet`,
    ep: (season) => `https://github.com/ffverse/ffopportunity/releases/download/latest-data/ep_weekly_${season}.parquet`
};
const COLUMNS = {
    pbp: ["game_id", "play_id", "season_type", "week", "posteam", "play_type", "yardline_100", "down", "pass_attempt", "sack", "complete_pass",
        "yards_gained", "air_yards", "qb_dropback", "epa", "cpoe", "passer_player_id", "receiver_player_id", "rusher_player_id", "two_point_attempt"],
    snaps: ["game_id", "game_type", "week", "pfr_player_id", "team", "offense_snaps"],
    ftn: ["nflverse_game_id", "nflverse_play_id", "is_catchable_ball", "is_contested_ball"],
    depth: ["dt", "gsis_id", "pos_abb", "pos_rank"],
    ngs: {
        passing: ["season", "season_type", "week", "player_gsis_id", "avg_time_to_throw", "aggressiveness"],
        rushing: ["season", "season_type", "week", "player_gsis_id", "rush_yards_over_expected_per_att", "percent_attempts_gte_eight_defenders"],
        receiving: ["season", "season_type", "week", "player_gsis_id", "avg_separation", "avg_yac_above_expectation"]
    },
    pfr: {
        pass: ["season", "pfr_id", "pressure_pct", "bad_throw_pct"],
        rush: ["season", "pfr_id", "yac_att", "brk_tkl"],
        rec: ["season", "pfr_id", "drop_percent", "brk_tkl"]
    },
    ep: ["season", "week", "player_id", "pass_yards_gained_exp", "pass_touchdown_exp", "pass_interception_exp", "pass_two_point_conv_exp",
        "rush_yards_gained_exp", "rush_touchdown_exp", "rush_two_point_conv_exp", "receptions_exp", "rec_yards_gained_exp", "rec_touchdown_exp",
        "rec_two_point_conv_exp", "pass_touchdown", "rush_touchdown", "rec_touchdown", "rush_yards_gained", "rec_yards_gained"]
};
const POSITIONS = new Set(["QB", "RB", "WR", "TE"]);
// the NFL's minimums for its leaderboards, per team game: a figure is ranked among the players at
// its position who meet the one for what it measures
export const MINIMUMS = {pass: 14, rush: 6.25, catch: 1.875};
// figures where fewer is better, ranked from the lowest
const FEWER_BETTER = new Set(["drop", "pressure", "badThrow"]);
// figures with no better or worse (a role or a style, what he faced), shown without a rank
const UNRANKED = new Set(["adot", "timeToThrow", "aggressiveness", "contested", "eightBox"]);
// the week's matched players and the season's ranked ones run to hundreds; far fewer is a file that changed
export const MIN_PLAYERS = 300;

const round = (value, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const known = (id) => id && id !== "NA";

function need(name, rows, columns) {
    const first = rows[0] || {};
    const missing = columns.filter((column) => !(column in first));
    if (!rows.length) {
        // as a season's file may be before its first week is in
        throw Object.assign(new Error(`${name} has changed: no rows`), {empty: true});
    }
    if (missing.length) {
        throw new Error(`${name} has changed: no ${missing.join(", ")}`);
    }
}

// the plays a player's usage is counted from: the regular season's, without two-point tries
function plays(pbp) {
    return pbp.filter((play) => play.season_type === "REG" && play.posteam && Number(play.two_point_attempt) !== 1);
}

// a play's kind, for the counts: a target, a carry, a pass attempt
const isTarget = (play) => play.play_type === "pass" && play.receiver_player_id;
const isCarry = (play) => play.play_type === "run" && play.rusher_player_id;
const isAttempt = (play) => play.play_type === "pass" && Number(play.pass_attempt) === 1 && Number(play.sack) !== 1 && play.passer_player_id;

// {teams, players}: team → week → its counts, gsis → week → his
function counted(rows) {
    const teams = new Map();
    const players = new Map();
    const tally = (map, key, week, team) => {
        if (!map.has(key)) {
            map.set(key, new Map());
        }
        const weeks = map.get(key);
        if (!weeks.has(week)) {
            weeks.set(week, {team, tgt: 0, ay: 0, car: 0, rzTgt: 0, rzCar: 0, att: 0, rzAtt: 0, glCar: 0, thirdDown: 0, deep: 0, ezTgt: 0, plays: 0, dropbacks: 0});
        }
        return weeks.get(week);
    };
    for (const play of rows) {
        const week = Number(play.week);
        const team = tally(teams, play.posteam, week, play.posteam);
        const yardline = play.yardline_100 === null ? Infinity : Number(play.yardline_100);
        const redZone = yardline <= 20;
        const third = Number(play.down) === 3;
        if (play.play_type === "pass" || play.play_type === "run") {
            team.plays += 1;
            team.dropbacks += Number(play.qb_dropback) === 1 ? 1 : 0;
        }
        if (isTarget(play)) {
            const air = Number(play.air_yards) || 0;
            const mine = tally(players, play.receiver_player_id, week, play.posteam);
            for (const each of [team, mine]) {
                each.tgt += 1;
                each.ay += air;
                each.rzTgt += redZone ? 1 : 0;
            }
            mine.deep += air >= 20 ? 1 : 0;
            mine.thirdDown += third ? 1 : 0;
            mine.ezTgt += play.air_yards !== null && air >= yardline ? 1 : 0;
        }
        if (isCarry(play)) {
            const mine = tally(players, play.rusher_player_id, week, play.posteam);
            for (const each of [team, mine]) {
                each.car += 1;
                each.rzCar += redZone ? 1 : 0;
            }
            mine.glCar += yardline <= 5 ? 1 : 0;
            mine.thirdDown += third ? 1 : 0;
        }
        if (isAttempt(play)) {
            const mine = tally(players, play.passer_player_id, week, play.posteam);
            mine.att += 1;
            mine.rzAtt += redZone ? 1 : 0;
        }
    }
    return {teams, players};
}

// {gsis: rank details}: each figure's value, and its rank among those at the position who qualify
function ranked(figures, positionOf, qualifies) {
    const byStat = new Map();
    for (const [id, stats] of figures) {
        for (const [stat, value] of Object.entries(stats)) {
            if (Number.isFinite(value) && !UNRANKED.has(stat) && qualifies(id, stat)) {
                const key = `${positionOf(id)} ${stat}`;
                byStat.set(key, [...byStat.get(key) || [], value]);
            }
        }
    }
    const out = new Map();
    for (const [id, stats] of figures) {
        const shown = {};
        for (const [stat, value] of Object.entries(stats)) {
            if (!Number.isFinite(value)) {
                continue;
            }
            const field = byStat.get(`${positionOf(id)} ${stat}`) || [];
            if (!UNRANKED.has(stat) && qualifies(id, stat) && field.length) {
                const ahead = field.filter((other) => FEWER_BETTER.has(stat) ? other < value : other > value).length;
                shown[stat] = [round(value), ahead + 1, field.length];
            } else {
                shown[stat] = [round(value)];
            }
        }
        out.set(id, shown);
    }
    return out;
}

// which minimum each figure's rank is held to
export const MEASURES = {
    epa: "pass", cpoe: "pass", adot: "pass", timeToThrow: "pass", aggressiveness: "pass", pressure: "pass", badThrow: "pass",
    ryoe: "rush", yacPerCarry: "rush", brokenTackles: "rush", rushEpa: "rush", eightBox: "rush",
    separation: "catch", yacOverExpected: "catch", racr: "catch", targetEpa: "catch", drop: "catch", catchable: "catch", contested: "catch"
};
// the figures each position's players have
const byPosition = {
    QB: ["epa", "cpoe", "adot", "timeToThrow", "aggressiveness", "pressure", "badThrow"],
    RB: ["ryoe", "yacPerCarry", "brokenTackles", "rushEpa", "eightBox"],
    WR: ["separation", "yacOverExpected", "racr", "targetEpa", "drop", "brokenTackles", "catchable", "contested"],
    TE: ["separation", "yacOverExpected", "racr", "targetEpa", "drop", "brokenTackles", "catchable", "contested"]
};

// a season's advanced figures for each player, by gsis id: {gsis: {stat: [value, rank?, of?]}}
export function advanced({pbp, ngs, pfr, ftn, ep, season, positionOf, pfrOf}) {
    const rows = plays(pbp);
    const regular = new Set(rows.map((play) => Number(play.week)));
    // each team's games, by id, with their week
    const games = new Map();
    // the teams he played for each week, for the games he's held to
    const teamsByWeek = new Map();
    const playedFor = (id, play) => {
        const week = Number(play.week);
        const mine = teamsByWeek.get(id) || new Map();
        teamsByWeek.set(id, mine.set(week, (mine.get(week) || new Set()).add(play.posteam)));
    };
    for (const play of rows) {
        games.set(play.posteam, (games.get(play.posteam) || new Map()).set(play.game_id, Number(play.week)));
    }
    const stats = new Map();
    const of = (id) => {
        if (!stats.has(id)) {
            stats.set(id, {att: 0, epaSum: 0, dropbacks: 0, cpoeSum: 0, cpoeN: 0, air: 0, airN: 0, car: 0, rushEpa: 0, rushEpaN: 0, tgt: 0, rec: 0, recYds: 0, tgtAir: 0, tgtEpa: 0, tgtEpaN: 0});
        }
        return stats.get(id);
    };
    for (const play of rows) {
        // nflverse's NA: no EPA, not 0
        const epa = play.epa === null ? NaN : Number(play.epa);
        // a play called back for a penalty (nflverse's no_play) isn't a dropback
        const real = play.play_type === "pass" || play.play_type === "run";
        if (real && Number(play.qb_dropback) === 1) {
            const qb = play.passer_player_id || play.rusher_player_id;
            if (qb) {
                playedFor(qb, play);
            }
            if (qb && Number.isFinite(epa)) {
                const s = of(qb);
                s.dropbacks += 1;
                s.epaSum += epa;
            }
        }
        if (isAttempt(play)) {
            playedFor(play.passer_player_id, play);
            const s = of(play.passer_player_id);
            s.att += 1;
            if (play.cpoe !== null && Number.isFinite(Number(play.cpoe))) {
                s.cpoeSum += Number(play.cpoe);
                s.cpoeN += 1;
            }
            if (play.air_yards !== null) {
                s.air += Number(play.air_yards);
                s.airN += 1;
            }
        }
        if (isCarry(play) && Number(play.qb_dropback) !== 1) {
            const s = of(play.rusher_player_id);
            s.car += 1;
            if (Number.isFinite(epa)) {
                s.rushEpa += epa;
                s.rushEpaN += 1;
            }
            playedFor(play.rusher_player_id, play);
        }
        if (isTarget(play)) {
            const s = of(play.receiver_player_id);
            s.tgt += 1;
            s.tgtAir += Number(play.air_yards) || 0;
            if (Number.isFinite(epa)) {
                s.tgtEpa += epa;
                s.tgtEpaN += 1;
            }
            if (Number(play.complete_pass) === 1) {
                s.rec += 1;
                s.recYds += Number(play.yards_gained) || 0;
            }
            playedFor(play.receiver_player_id, play);
        }
    }
    const ngsOf = (rows, column) => new Map(rows.filter((row) => Number(row.season) === season && row.season_type === "REG" && Number(row.week) === 0)
        .map((row) => [row.player_gsis_id, Number(row[column])]));
    const pfrOfSeason = (rows, column) => new Map(rows.filter((row) => Number(row.season) === season && row[column] !== null).map((row) => [row.pfr_id, Number(row[column])]));
    const timeToThrow = ngsOf(ngs.passing, "avg_time_to_throw");
    const aggressiveness = ngsOf(ngs.passing, "aggressiveness");
    const ryoe = ngsOf(ngs.rushing, "rush_yards_over_expected_per_att");
    const eightBox = ngsOf(ngs.rushing, "percent_attempts_gte_eight_defenders");
    const separation = ngsOf(ngs.receiving, "avg_separation");
    const yacOverExpected = ngsOf(ngs.receiving, "avg_yac_above_expectation");
    const pressure = pfrOfSeason(pfr.pass, "pressure_pct");
    const badThrow = pfrOfSeason(pfr.pass, "bad_throw_pct");
    const yacPerCarry = pfrOfSeason(pfr.rush, "yac_att");
    const rushTackles = pfrOfSeason(pfr.rush, "brk_tkl");
    const drop = pfrOfSeason(pfr.rec, "drop_percent");
    const recTackles = pfrOfSeason(pfr.rec, "brk_tkl");
    // FTN's charting, by the play's target
    const targets = new Map(rows.filter(isTarget).map((play) => [`${play.game_id} ${Number(play.play_id)}`, play.receiver_player_id]));
    const charted = new Map();
    for (const row of ftn) {
        const id = targets.get(`${row.nflverse_game_id} ${Number(row.nflverse_play_id)}`);
        if (id) {
            const c = charted.get(id) || {n: 0, catchable: 0, contested: 0};
            c.n += 1;
            c.catchable += row.is_catchable_ball ? 1 : 0;
            c.contested += row.is_contested_ball ? 1 : 0;
            charted.set(id, c);
        }
    }
    const expected = new Map();
    // ffverse's weeks run into the playoffs
    for (const row of ep.filter((each) => Number(each.season) === season && regular.has(Number(each.week)))) {
        const e = expected.get(row.player_id) || {passTdExp: 0, passTd: 0, tdExp: 0, td: 0, ydsExp: 0, yds: 0};
        e.passTdExp += Number(row.pass_touchdown_exp) || 0;
        e.passTd += Number(row.pass_touchdown) || 0;
        e.tdExp += (Number(row.rush_touchdown_exp) || 0) + (Number(row.rec_touchdown_exp) || 0);
        e.td += (Number(row.rush_touchdown) || 0) + (Number(row.rec_touchdown) || 0);
        e.ydsExp += (Number(row.rush_yards_gained_exp) || 0) + (Number(row.rec_yards_gained_exp) || 0);
        e.yds += (Number(row.rush_yards_gained) || 0) + (Number(row.rec_yards_gained) || 0);
        expected.set(row.player_id, e);
    }
    const figures = new Map();
    for (const [id, s] of stats) {
        const position = positionOf(id);
        if (!POSITIONS.has(position)) {
            continue;
        }
        const pfrId = pfrOf(id);
        const pct = (part, whole) => whole ? part / whole * 100 : NaN;
        const fig = {
            epa: s.dropbacks ? s.epaSum / s.dropbacks : NaN,
            cpoe: s.cpoeN ? s.cpoeSum / s.cpoeN : NaN,
            adot: s.airN ? s.air / s.airN : NaN,
            timeToThrow: timeToThrow.get(id),
            aggressiveness: aggressiveness.get(id),
            pressure: pressure.get(pfrId),
            badThrow: badThrow.get(pfrId),
            ryoe: ryoe.get(id),
            yacPerCarry: yacPerCarry.get(pfrId),
            brokenTackles: position === "RB" ? rushTackles.get(pfrId) : recTackles.get(pfrId),
            rushEpa: s.rushEpaN ? s.rushEpa / s.rushEpaN : NaN,
            eightBox: eightBox.get(id),
            separation: separation.get(id),
            yacOverExpected: yacOverExpected.get(id),
            racr: s.tgtAir > 0 ? s.recYds / s.tgtAir : NaN,
            targetEpa: s.tgtEpaN ? s.tgtEpa / s.tgtEpaN : NaN,
            // PFR's is a fraction
            drop: drop.has(pfrId) ? drop.get(pfrId) * 100 : NaN,
            catchable: charted.has(id) ? pct(charted.get(id).catchable, charted.get(id).n) : NaN,
            contested: charted.has(id) ? pct(charted.get(id).contested, charted.get(id).n) : NaN
        };
        figures.set(id, Object.fromEntries(byPosition[position].map((stat) => [stat, fig[stat]])));
    }
    const qualifies = (id, stat) => {
        const s = stats.get(id);
        // As the NFL's leaderboards: every game his team has played, whether he played or not. A week
        // he played counts each team he played for that week; one he didn't, his latest team's before
        // it (before his first, his first team's).
        const mine = teamsByWeek.get(id) || new Map();
        const weeksPlayed = [...mine.keys()].sort((a, b) => a - b);
        const played = [...regular].reduce((total, week) => {
            const latest = weeksPlayed.filter((each) => each <= week).pop();
            const teams = [...mine.get(latest === undefined ? weeksPlayed[0] : latest) || []];
            const counted = mine.has(week) ? mine.get(week) : teams.slice(latest === undefined ? 0 : -1).slice(0, 1);
            return total + [...counted].reduce((sum, team) => sum + [...games.get(team).values()].filter((each) => each === week).length, 0);
        }, 0);
        // an RB's broken tackles are his rushing ones, a receiver's his receiving ones
        const measure = stat === "brokenTackles" && positionOf(id) !== "RB" ? "catch" : MEASURES[stat];
        const count = {pass: s.att, rush: s.car, catch: s.rec}[measure];
        return played > 0 && count >= MINIMUMS[measure] * played;
    };
    const out = ranked(figures, positionOf, qualifies);
    for (const [id, e] of expected) {
        const position = positionOf(id);
        if (!out.has(id) || !POSITIONS.has(position)) {
            continue;
        }
        Object.assign(out.get(id), position === "QB"
            ? {passTds: [round(e.passTdExp, 1), e.passTd]}
            : {tds: [round(e.tdExp, 1), e.td], yards: [Math.round(e.ydsExp), e.yds]});
    }
    return out;
}

// the week's expected stats, as v2 scores them: {passYds, passTd, int, pass2, rushYds, rushTd, rush2, rec, recYds, recTd, rec2}
function expectedWeek(row) {
    const pick = {passYds: "pass_yards_gained_exp", passTd: "pass_touchdown_exp", int: "pass_interception_exp", pass2: "pass_two_point_conv_exp",
        rushYds: "rush_yards_gained_exp", rushTd: "rush_touchdown_exp", rush2: "rush_two_point_conv_exp",
        rec: "receptions_exp", recYds: "rec_yards_gained_exp", recTd: "rec_touchdown_exp", rec2: "rec_two_point_conv_exp"};
    return Object.fromEntries(Object.entries(pick).map(([key, column]) => [key, round(Number(row[column]) || 0)]).filter(([, value]) => value));
}

// {season, teams, players}: the hub's file before it's written. `ids` DynastyProcess's rows.
export function usage({season, pbp, snaps, ftn, depth, ep, ngs, pfr, last, ids}) {
    need("nflverse's play-by-play", pbp, COLUMNS.pbp);
    need("nflverse's snap counts", snaps, COLUMNS.snaps);
    need("nflverse's depth charts", depth, COLUMNS.depth);
    need("ffverse's expected stats", ep, COLUMNS.ep);
    need("FTN's charting", ftn, COLUMNS.ftn);
    need("last season's play-by-play", last.pbp, COLUMNS.pbp);
    need("last season's FTN charting", last.ftn, COLUMNS.ftn);
    need("last season's expected stats", last.ep, COLUMNS.ep);
    for (const [kind, columns] of Object.entries(COLUMNS.ngs)) {
        need(`Next Gen Stats' ${kind}`, ngs[kind], columns);
    }
    for (const [kind, columns] of Object.entries(COLUMNS.pfr)) {
        need(`PFR's ${kind} stats`, pfr[kind], columns);
    }
    if (!ids.length || !["mfl_id", "gsis_id", "pfr_id", "position"].every((column) => column in ids[0])) {
        throw new Error("DynastyProcess's player ids have changed: no mfl_id, gsis_id, pfr_id or position");
    }
    const mflOf = new Map();
    const pfrOf = new Map();
    const positions = new Map();
    for (const row of ids) {
        if (known(row.mfl_id) && known(row.gsis_id) && !mflOf.has(row.gsis_id)) {
            mflOf.set(row.gsis_id, row.mfl_id);
            positions.set(row.gsis_id, row.position);
            if (known(row.pfr_id)) {
                pfrOf.set(row.gsis_id, row.pfr_id);
            }
        }
    }
    const gsisOfPfr = new Map([...pfrOf].map(([gsis, pfrId]) => [pfrId, gsis]));
    const positionOf = (gsis) => positions.get(gsis);
    const {teams, players} = counted(plays(pbp));
    // snaps: the player's, and the team's most in the game (its every-down players')
    const teamSnaps = new Map();
    const playerSnaps = new Map();
    for (const row of snaps.filter((each) => each.game_type === "REG")) {
        const week = Number(row.week);
        const key = `${row.team} ${week}`;
        teamSnaps.set(key, Math.max(teamSnaps.get(key) || 0, Number(row.offense_snaps) || 0));
        const gsis = gsisOfPfr.get(row.pfr_player_id);
        if (gsis && Number(row.offense_snaps) > 0) {
            playerSnaps.set(`${gsis} ${week}`, {snaps: Number(row.offense_snaps), team: row.team});
        }
    }
    const expected = new Map(ep.filter((row) => Number(row.season) === season).map((row) => [`${row.player_id} ${Number(row.week)}`, expectedWeek(row)]));
    // the newest day's chart, by its date, as a day's teams needn't share a time
    const day = (row) => String(row.dt).slice(0, 10);
    const newest = depth.reduce((latest, row) => day(row) > latest ? day(row) : latest, "");
    const depthOf = new Map();
    for (const row of depth.filter((each) => day(each) === newest && POSITIONS.has(each.pos_abb))) {
        const had = depthOf.get(row.gsis_id);
        if (!had || Number(row.pos_rank) < had[1]) {
            depthOf.set(row.gsis_id, [row.pos_abb, Number(row.pos_rank)]);
        }
    }
    const advancedNow = advanced({pbp, ngs, pfr, ftn, ep, season, positionOf, pfrOf: (id) => pfrOf.get(id)});
    const advancedLast = advanced({...last, ngs, pfr, season: season - 1, positionOf, pfrOf: (id) => pfrOf.get(id)});

    const outTeams = {};
    for (const [team, weeks] of teams) {
        outTeams[team] = {weeks: Object.fromEntries([...weeks].sort(([a], [b]) => a - b).map(([week, t]) => [week, {
            plays: t.plays, dropbacks: t.dropbacks, snaps: teamSnaps.get(`${team} ${week}`) || 0,
            tgt: t.tgt, ay: t.ay, car: t.car, rzTgt: t.rzTgt, rzCar: t.rzCar
        }]))};
    }
    const outPlayers = new Map();
    const weeksOf = new Map();
    const add = (gsis, week, team) => {
        if (!weeksOf.has(gsis)) {
            weeksOf.set(gsis, new Map());
        }
        if (!weeksOf.get(gsis).has(week)) {
            weeksOf.get(gsis).set(week, team);
        }
    };
    for (const [gsis, weeks] of players) {
        for (const [week, c] of weeks) {
            add(gsis, week, c.team);
        }
    }
    for (const [key, s] of playerSnaps) {
        const [gsis, week] = key.split(" ");
        add(gsis, Number(week), s.team);
    }
    for (const [gsis, weeks] of weeksOf) {
        const mfl = mflOf.get(gsis);
        if (!mfl || !POSITIONS.has(positionOf(gsis))) {
            continue;
        }
        const rows = [...weeks].sort(([a], [b]) => a - b).map(([week, team]) => {
            const c = players.has(gsis) && players.get(gsis).get(week);
            const s = playerSnaps.get(`${gsis} ${week}`);
            const row = {week, team, snaps: s ? s.snaps : 0};
            for (const field of ["tgt", "ay", "car", "rzTgt", "rzCar", "att", "rzAtt", "glCar", "thirdDown", "deep", "ezTgt"]) {
                if (c && c[field]) {
                    row[field] = c[field];
                }
            }
            const e = expected.get(`${gsis} ${week}`);
            if (e && Object.keys(e).length) {
                row.exp = e;
            }
            return row;
        });
        const d = depthOf.get(gsis);
        const entry = {weeks: rows};
        if (d) {
            entry.depth = `${d[0]}${d[1]}`;
        }
        const adv = {};
        for (const [year, map] of [[season, advancedNow], [season - 1, advancedLast]]) {
            if (map.has(gsis) && Object.keys(map.get(gsis)).length) {
                adv[year] = map.get(gsis);
            }
        }
        if (Object.keys(adv).length) {
            entry.advanced = adv;
        }
        outPlayers.set(mfl, entry);
    }
    // a player with last season's figures only (hurt all this season) still has them
    for (const [gsis, figures] of advancedLast) {
        const mfl = mflOf.get(gsis);
        if (mfl && !outPlayers.has(mfl) && Object.keys(figures).length) {
            const d = depthOf.get(gsis);
            outPlayers.set(mfl, {weeks: [], ...d ? {depth: `${d[0]}${d[1]}`} : {}, advanced: {[season - 1]: figures}});
        }
    }
    if (outPlayers.size < MIN_PLAYERS) {
        throw new Error(`only ${outPlayers.size} players matched MFL's ids, under the ${MIN_PLAYERS} expected: a file or DynastyProcess's ids may have changed`);
    }
    return {season, teams: outTeams, players: outPlayers};
}

// the file, a player a line, by id, so a day's change is a few lines'
export function usageText({season, teams, players}) {
    const lines = [...players.keys()].sort().map((id) => `${JSON.stringify(id)}:${JSON.stringify(players.get(id))}`);
    const teamLines = Object.keys(teams).sort().map((team) => `${JSON.stringify(team)}:${JSON.stringify(teams[team])}`);
    return `{"source":"nflverse, ffverse","season":${season},"teams":{\n${teamLines.join(",\n")}\n},"players":{\n${lines.join(",\n")}\n}}\n`;
}

async function download(url, fetchImpl) {
    const response = await fetchImpl(url, {signal: AbortSignal.timeout(180000)}).catch((error) => {
        throw new Error(`Couldn't load ${url}: ${networkError(error)}`);
    });
    if (!response.ok) {
        throw Object.assign(new Error(`Couldn't load ${url}: HTTP ${response.status}`), {status: response.status});
    }
    return response.arrayBuffer().catch((error) => {
        throw new Error(`Couldn't load ${url}: ${networkError(error)}`);
    });
}

const parquet = (url, columns, fetchImpl) => download(url, fetchImpl).then((file) => parquetReadObjects({file, columns}));

// the season under way: from September, the year's; before, last year's
export function seasonOf(now) {
    return now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

async function seasonFile(season, fetchImpl) {
    const read = (url, columns) => parquet(url, columns, fetchImpl);
    // a file of the season's own, which in September may not be out yet
    const own = (url, columns) => read(url, columns).catch((error) => {
        throw Object.assign(error, {notYet: error.status === 404});
    });
    // one season's large files at a time, to keep the job's memory down
    const pbp = await own(URLS.pbp(season), COLUMNS.pbp);
    const [snaps, ftn, depth, ep, passing, rushing, receiving, pass, rush, rec, ids] = await Promise.all([
        own(URLS.snaps(season), COLUMNS.snaps), own(URLS.ftn(season), COLUMNS.ftn), own(URLS.depth(season), COLUMNS.depth),
        own(URLS.ep(season), COLUMNS.ep),
        read(URLS.ngs("passing"), COLUMNS.ngs.passing), read(URLS.ngs("rushing"), COLUMNS.ngs.rushing), read(URLS.ngs("receiving"), COLUMNS.ngs.receiving),
        read(URLS.pfr("pass"), COLUMNS.pfr.pass), read(URLS.pfr("rush"), COLUMNS.pfr.rush), read(URLS.pfr("rec"), COLUMNS.pfr.rec),
        download(PLAYER_IDS, fetchImpl).then((file) => readCsv(new TextDecoder().decode(file)))
    ]);
    const lastPbp = await read(URLS.pbp(season - 1), COLUMNS.pbp);
    const [lastFtn, lastEp] = await Promise.all([read(URLS.ftn(season - 1), COLUMNS.ftn), read(URLS.ep(season - 1), COLUMNS.ep)]);
    return usage({
        season, pbp, snaps, ftn, depth, ep, ids,
        ngs: {passing, rushing, receiving}, pfr: {pass, rush, rec},
        last: {pbp: lastPbp, ftn: lastFtn, ep: lastEp}
    });
}

// The hub's source: {files: {path: text}, summary}. In September a season's files come out over its
// first weeks (the play-by-play with the first game, ffverse's a few days on): until each is there,
// and the hub has no file of the season's, last season's is made again, unchanged, rather than fail
// each morning.
export async function make({now = new Date(), fetchImpl = fetch, current = new Map()} = {}) {
    const season = seasonOf(now);
    const made = await seasonFile(season, fetchImpl).catch((error) => {
        // once the hub has this season's file, a file gone for a day fails the run, keeping it
        const had = (current.get(USAGE_FILE) || "").match(/"season":(\d+)/);
        if ((error.notYet || error.empty) && now.getUTCMonth() === 8 && !(had && Number(had[1]) === season)) {
            return seasonFile(season - 1, fetchImpl);
        }
        throw error;
    });
    return {files: {[USAGE_FILE]: usageText(made)}, summary: `${made.players.size} players, ${made.season}`};
}
