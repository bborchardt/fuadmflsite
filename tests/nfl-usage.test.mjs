import {test} from "node:test";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import * as source from "../jobs/nfl-usage.mjs";
import {MIN_PLAYERS, URLS, make, seasonOf, usage, usageText} from "../jobs/nfl-usage.mjs";
import {SOURCES} from "../jobs/nfl-data.mjs";
import {readUsage} from "../site/v2/ui/nfl-usage-model.js";
import {PLAYER_IDS} from "../jobs/backup-starters.mjs";

// a play as nflverse's play-by-play has it; `more` overrides
let playId = 0;
const play = (more = {}) => ({
    game_id: "2026_01_DAL_NYG", play_id: ++playId, season_type: "REG", week: 1, posteam: "DAL", play_type: "pass", yardline_100: 50, down: 1,
    pass_attempt: 1, sack: 0, complete_pass: 0, yards_gained: 0, air_yards: 10, qb_dropback: 1, epa: 0, cpoe: 0,
    passer_player_id: "QB1", receiver_player_id: "WR1", rusher_player_id: null, two_point_attempt: 0, ...more
});
const run = (more = {}) => play({play_type: "run", pass_attempt: 0, air_yards: null, qb_dropback: 0, passer_player_id: null, receiver_player_id: null, rusher_player_id: "RB1", ...more});
const snap = (pfr, snaps, more = {}) => ({game_id: "2026_01_DAL_NYG", game_type: "REG", week: 1, pfr_player_id: pfr, team: "DAL", offense_snaps: snaps, ...more});
const epRow = (more = {}) => ({
    season: 2026, week: 1, player_id: "WR1", pass_yards_gained_exp: 0, pass_touchdown_exp: 0, pass_interception_exp: 0, pass_two_point_conv_exp: 0,
    rush_yards_gained_exp: 0, rush_touchdown_exp: 0, rush_two_point_conv_exp: 0, receptions_exp: 0, rec_yards_gained_exp: 0, rec_touchdown_exp: 0,
    rec_two_point_conv_exp: 0, pass_touchdown: 0, rush_touchdown: 0, rec_touchdown: 0, rush_yards_gained: 0, rec_yards_gained: 0, ...more
});
const ngsRow = (more) => ({season: 2026, season_type: "REG", week: 0, player_gsis_id: "x", avg_time_to_throw: 0, aggressiveness: 0,
    rush_yards_over_expected_per_att: 0, percent_attempts_gte_eight_defenders: 0, avg_separation: 0, avg_yac_above_expectation: 0, ...more});
const pfrRow = (more) => ({season: 2026, pfr_id: "x", pressure_pct: 0, bad_throw_pct: 0, yac_att: 0, brk_tkl: 0, drop_percent: 0, ...more});
const ftnRow = {nflverse_game_id: "x", nflverse_play_id: 0, is_catchable_ball: false, is_contested_ball: false};
const idRow = (gsis, position, mfl = `m-${gsis}`) => ({mfl_id: mfl, gsis_id: gsis, pfr_id: `p-${gsis}`, position});
const depthRow = (gsis, pos, rank, dt = "2026-12-11T17:00:00Z") => ({dt, gsis_id: gsis, pos_abb: pos, pos_rank: rank});
// MIN_PLAYERS players on the field for a snap, so a case's own are added to enough
const filler = Array.from({length: MIN_PLAYERS}, (_, i) => `F${i}`);

function data({pbp = [], snaps = [], ep = [epRow()], ngs = {}, pfr = {}, ftn = [ftnRow], depth = [depthRow("WR1", "WR", 1)], ids = [], last = {}} = {}) {
    return {
        season: 2026,
        pbp: [play({receiver_player_id: "F0"}), ...pbp],
        snaps: [...filler.map((id) => snap(`p-${id}`, 1)), ...snaps],
        ftn, depth, ep,
        ngs: {passing: [ngsRow({})], rushing: [ngsRow({})], receiving: [ngsRow({})], ...ngs},
        pfr: {pass: [pfrRow({})], rush: [pfrRow({})], rec: [pfrRow({})], ...pfr},
        ids: [...filler.map((id) => idRow(id, "WR")), idRow("QB1", "QB"), idRow("WR1", "WR"), idRow("WR2", "WR"), idRow("RB1", "RB"), idRow("TE1", "TE"), ...ids],
        last: {pbp: [play({game_id: "2025_01_DAL_NYG", receiver_player_id: "F0"})], ftn: [ftnRow], ep: [epRow({season: 2025})], ...last}
    };
}

test("the hub runs the source", () => {
    assert.ok(SOURCES.includes(source));
    assert.deepEqual(source.FILES, ["usage/v1.json"]);
});

test("a week's counts: targets and their air yards, the red zone, deep and end-zone targets, third downs; the team's beside them", () => {
    const {teams, players} = usage(data({pbp: [
        play({air_yards: 25, yardline_100: 60, down: 3}),
        play({air_yards: 12, yardline_100: 10}),
        play({air_yards: 3, yardline_100: 15, receiver_player_id: "WR2"}),
        run({yardline_100: 4, down: 3}),
        run({yardline_100: 30}),
        // a sack is a dropback, not an attempt; a two-point try and a playoff game count for nothing
        play({sack: 1, receiver_player_id: null, play_type: "pass"}),
        play({two_point_attempt: 1, yardline_100: 2}),
        play({season_type: "POST", week: 19})
    ]}));
    const wr = players.get("m-WR1").weeks;
    assert.deepEqual(wr, [{week: 1, team: "DAL", snaps: 0, tgt: 2, ay: 37, rzTgt: 1, thirdDown: 1, deep: 1, ezTgt: 1}]);
    assert.deepEqual(players.get("m-RB1").weeks, [{week: 1, team: "DAL", snaps: 0, car: 2, rzCar: 1, glCar: 1, thirdDown: 1}]);
    assert.deepEqual(players.get("m-QB1").weeks, [{week: 1, team: "DAL", snaps: 0, att: 4, rzAtt: 2}]);
    // the filler's target too
    assert.deepEqual(teams.DAL.weeks[1], {plays: 7, dropbacks: 5, snaps: 1, tgt: 4, ay: 50, car: 2, rzTgt: 2, rzCar: 1});
    assert.equal(teams.DAL.weeks[19], undefined);
});

test("snaps: the player's, and his team's most in the game; a week on the field without a touch is still his week", () => {
    const {teams, players} = usage(data({snaps: [snap("p-WR1", 40), snap("p-TE1", 62), snap("p-WR3", 0)], ids: [idRow("WR3", "WR")]}));
    assert.equal(teams.DAL.weeks[1].snaps, 62);
    assert.deepEqual(players.get("m-TE1").weeks, [{week: 1, team: "DAL", snaps: 62}]);
    // no snaps on offense: not his week
    assert.equal(players.has("m-WR3"), false);
});

test("the week's expected stats, for v2 to score, those of none left out", () => {
    const {players} = usage(data({ep: [epRow({receptions_exp: 4.256, rec_yards_gained_exp: 51.4, rec_touchdown_exp: 0.31})], snaps: [snap("p-WR1", 40)]}));
    assert.deepEqual(players.get("m-WR1").weeks[0].exp, {rec: 4.26, recYds: 51.4, recTd: 0.31});
});

test("the depth chart: the newest day's, the player's best spot", () => {
    const depth = [depthRow("WR1", "WR", 3, "2026-12-01T00:00:00Z"), depthRow("WR1", "WR", 2), depthRow("WR1", "WR", 1, "2026-12-11T17:00:00Z"), depthRow("WR1", "KR", 1)];
    const {players} = usage(data({depth, snaps: [snap("p-WR1", 40)]}));
    assert.equal(players.get("m-WR1").depth, "WR1");
});

test("advanced figures are ranked among the position's players who meet the NFL's minimum per team game", () => {
    // one team game: 1.875 catches qualifies with 2
    const catches = (id, n, epa) => Array.from({length: n}, () => play({receiver_player_id: id, complete_pass: 1, yards_gained: 10, epa}));
    const {players} = usage(data({
        pbp: [...catches("WR1", 2, 0.5), ...catches("WR2", 3, 0.2).map((each) => ({...each, yards_gained: 5})), ...catches("TE1", 1, 0.9)],
        pfr: {rec: [pfrRow({pfr_id: "p-WR1", drop_percent: 0.05, brk_tkl: 1}), pfrRow({pfr_id: "p-WR2", drop_percent: 0.02, brk_tkl: 3})]},
        ngs: {receiving: [ngsRow({player_gsis_id: "WR1", avg_separation: 3.1}), ngsRow({player_gsis_id: "WR2", avg_separation: 2.4})]}
    }));
    const wr1 = players.get("m-WR1").advanced[2026];
    assert.deepEqual(wr1.targetEpa, [0.5, 1, 2]);
    assert.deepEqual(wr1.separation, [3.1, 1, 2]);
    // fewer drops ranks higher; a receiver's broken tackles are held to the catch minimum
    assert.deepEqual(wr1.drop, [5, 2, 2]);
    assert.deepEqual(wr1.brokenTackles, [1, 2, 2]);
    assert.deepEqual(wr1.racr, [1, 1, 2]);
    // a TE under the minimum: his figure, no rank; ranked among TEs, not with the WRs
    assert.deepEqual(players.get("m-TE1").advanced[2026].targetEpa, [0.9]);
});

test("a QB's: EPA per dropback, CPOE and aDOT from the play-by-play, Next Gen's and PFR's by id; expected TDs beside his", () => {
    const attempts = Array.from({length: 14}, (_, i) => play({epa: i % 2 ? 1 : 0, cpoe: 10, air_yards: 8, receiver_player_id: "F0"}));
    const {players} = usage(data({
        pbp: attempts,
        ngs: {passing: [ngsRow({player_gsis_id: "QB1", avg_time_to_throw: 2.81, aggressiveness: 15.2})]},
        pfr: {pass: [pfrRow({pfr_id: "p-QB1", pressure_pct: 21.7, bad_throw_pct: 17.2})]},
        ep: [epRow({player_id: "QB1", pass_touchdown_exp: 1.44, pass_touchdown: 2})]
    }));
    const qb = players.get("m-QB1").advanced[2026];
    // 15 dropbacks, the filler's target's among them
    assert.deepEqual(qb.epa, [0.47, 1, 1]);
    assert.deepEqual(qb.cpoe, [9.33, 1, 1]);
    // a style, not better or worse: no rank
    assert.deepEqual(qb.timeToThrow, [2.81]);
    assert.deepEqual(qb.adot, [8.13]);
    assert.deepEqual(qb.pressure, [21.7, 1, 1]);
    assert.deepEqual(qb.passTds, [1.4, 2]);
});

test("last season's figures are kept beside this one's, and for a player without a week this season", () => {
    const carries = (game, n, epa) => Array.from({length: n}, () => run({game_id: game, epa}));
    const {players} = usage(data({
        pbp: carries("2026_01_DAL_NYG", 7, 0.2),
        snaps: [snap("p-RB1", 30)],
        last: {pbp: [...carries("2025_01_DAL_NYG", 7, 0.1), run({game_id: "2025_01_DAL_NYG", rusher_player_id: "RB2"})], ftn: [ftnRow], ep: [epRow({season: 2025})]},
        ids: [idRow("RB2", "RB")]
    }));
    assert.deepEqual(players.get("m-RB1").advanced, {2026: {rushEpa: [0.2, 1, 1]}, 2025: {rushEpa: [0.1, 1, 1]}});
    // hurt all this season: last season's alone, his figure without a rank (one carry)
    assert.deepEqual(players.get("m-RB2"), {weeks: [], advanced: {2025: {rushEpa: [0]}}});
});

test("FTN's charting is matched to the play's target", () => {
    const charted = play({receiver_player_id: "WR1", complete_pass: 1});
    const other = play({receiver_player_id: "WR1"});
    const {players} = usage(data({
        pbp: [charted, other],
        ftn: [{nflverse_game_id: charted.game_id, nflverse_play_id: charted.play_id, is_catchable_ball: true, is_contested_ball: true},
            {nflverse_game_id: other.game_id, nflverse_play_id: other.play_id, is_catchable_ball: false, is_contested_ball: false}]
    }));
    assert.deepEqual(players.get("m-WR1").advanced[2026].catchable, [50]);
    assert.deepEqual(players.get("m-WR1").advanced[2026].contested, [50]);
});

test("a file that has changed is refused, not written as no stats", () => {
    const good = data();
    const noDown = good.pbp.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "down")));
    assert.throws(() => usage({...good, pbp: noDown}), /nflverse's play-by-play has changed: no down/);
    assert.throws(() => usage({...good, snaps: []}), /nflverse's snap counts has changed: no rows/);
    assert.throws(() => usage({...good, ngs: {...good.ngs, rushing: [{season: 2026}]}}), /Next Gen Stats' rushing has changed/);
    assert.throws(() => usage({...good, ids: good.ids.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "position")))}), /DynastyProcess's player ids have changed/);
    // the fillers and the QB of their play: 301, less two
    assert.throws(() => usage({...good, snaps: good.snaps.slice(0, -2)}), /only 299 players matched MFL's ids, under the 300 expected/);
});

test("the file is a player a line, by id, the same each time", () => {
    const made = usage(data({snaps: [snap("p-WR1", 40)]}));
    const text = usageText(made);
    assert.equal(text, usageText({...made, players: new Map([...made.players].reverse())}));
    const read = JSON.parse(text);
    assert.equal(read.season, 2026);
    assert.deepEqual(read.players["m-WR1"].weeks[0].snaps, 40);
    assert.ok(read.teams.DAL.weeks[1]);
});

test("the season: the year's from September, last year's before", () => {
    assert.equal(seasonOf(new Date("2026-08-31T12:00:00Z")), 2025);
    assert.equal(seasonOf(new Date("2026-09-01T12:00:00Z")), 2026);
    assert.equal(seasonOf(new Date("2027-01-15T12:00:00Z")), 2026);
});

// the source's run, against fixtures/usage (make.py): 320 WRs and a QB
const fixture = (name) => readFileSync(new URL(`./fixtures/usage/${name}`, import.meta.url));
const FIXTURES = new Map([
    [URLS.pbp(2026), "play_by_play_2026.parquet"], [URLS.pbp(2025), "play_by_play_2025.parquet"],
    [URLS.snaps(2026), "snap_counts_2026.parquet"], [URLS.depth(2026), "depth_charts_2026.parquet"],
    [URLS.ftn(2026), "ftn_charting_2026.parquet"], [URLS.ftn(2025), "ftn_charting_2025.parquet"],
    [URLS.ep(2026), "ep_weekly_2026.parquet"], [URLS.ep(2025), "ep_weekly_2025.parquet"],
    ...["passing", "rushing", "receiving"].map((kind) => [URLS.ngs(kind), `ngs_${kind}.parquet`]),
    ...["pass", "rush", "rec"].map((kind) => [URLS.pfr(kind), `advstats_season_${kind}.parquet`]),
    [PLAYER_IDS, "db_playerids.csv"]
]);
const DECEMBER = new Date("2026-12-12T11:10:00Z");
// `broken`: {url: "missing" | "unreachable"}
const fetchWith = (broken = {}) => async (url) => {
    if (broken[url] === "unreachable") {
        throw new TypeError("fetch failed");
    }
    return broken[url] === "missing" || !FIXTURES.has(url) ? new Response("", {status: 404}) : new Response(fixture(FIXTURES.get(url)));
};

test("the run reads each file as nflverse and ffverse publish them, the playoffs' expected stats left out", async () => {
    const made = await make({now: DECEMBER, fetchImpl: fetchWith()});
    assert.equal(made.summary, "321 players, 2026");
    const read = JSON.parse(made.files["usage/v1.json"]);
    assert.deepEqual(read.players["80000"], {
        weeks: [{week: 1, team: "DAL", snaps: 50, tgt: 1, ay: 8, rzTgt: 1, thirdDown: 1, exp: {rec: 0.81, recYds: 9.5, recTd: 0.22}}],
        depth: "WR2",
        advanced: {
            2026: {separation: [3.1], yacOverExpected: [3.1], racr: [1.5], targetEpa: [1.2], drop: [5], brokenTackles: [0.05], catchable: [100], contested: [0], tds: [0.2, 1], yards: [10, 12]},
            2025: {racr: [1.5], targetEpa: [1.2], catchable: [100], contested: [0], tds: [0.2, 1], yards: [10, 12]}
        }
    });
    assert.deepEqual(read.teams.DAL.weeks[1], {plays: 1, dropbacks: 1, snaps: 59, tgt: 1, ay: 8, car: 0, rzTgt: 1, rzCar: 0});
    // v2's popup reads every player the run writes
    assert.equal(readUsage(read).players.size, 321);
});

test("a file that can't be had fails the source, naming it, so the hub keeps what it has", async () => {
    for (const url of [URLS.pbp(2026), URLS.ep(2026), URLS.ngs("rushing"), URLS.pfr("rec"), URLS.ftn(2025), PLAYER_IDS]) {
        await assert.rejects(make({now: DECEMBER, fetchImpl: fetchWith({[url]: "missing"})}), {message: `Couldn't load ${url}: HTTP 404`});
        await assert.rejects(make({now: DECEMBER, fetchImpl: fetchWith({[url]: "unreachable"})}), {message: `Couldn't load ${url}: network error (fetch failed)`});
    }
});

test("in September, until the season's files are out, last season's file is made again rather than fail", async () => {
    const september = new Date("2026-09-08T11:10:00Z");
    const fetchImpl = fetchWith({[URLS.ep(2026)]: "missing"});
    // 2025's files aren't all among the fixtures: the source has gone on to ask for them
    await assert.rejects(make({now: september, fetchImpl}), {message: `Couldn't load ${URLS.snaps(2025)}: HTTP 404`});
    await assert.rejects(make({now: new Date("2026-10-01T11:10:00Z"), fetchImpl}), {message: `Couldn't load ${URLS.ep(2026)}: HTTP 404`});
});

test("in September, once the hub has the season's file, a file gone for a day fails the run, keeping it", async () => {
    const current = new Map([["usage/v1.json", '{"source":"nflverse, ffverse","season":2026,"teams":{}}']]);
    await assert.rejects(make({now: new Date("2026-09-21T11:10:00Z"), fetchImpl: fetchWith({[URLS.ep(2026)]: "missing"}), current}),
        {message: `Couldn't load ${URLS.ep(2026)}: HTTP 404`});
});

test("a season's file before its first week is in is as one not out yet", () => {
    const good = data();
    assert.throws(() => usage({...good, ftn: []}), (error) => error.empty === true && /FTN's charting has changed: no rows/.test(error.message));
});

test("a play nflverse gives no EPA isn't in an EPA average; a nullified pass isn't an attempt", () => {
    const carries = [run({epa: 0.3}), run({epa: 0.3}), run({epa: null}), ...Array.from({length: 5}, () => run({epa: 0.3}))];
    const {players} = usage(data({pbp: [...carries, play({play_type: "no_play", receiver_player_id: null, yardline_100: 10})]}));
    assert.deepEqual(players.get("m-RB1").advanced[2026].rushEpa, [0.3, 1, 1]);
    assert.deepEqual(players.get("m-QB1").weeks[0].att, 1);
    assert.equal(players.get("m-QB1").weeks[0].rzAtt, undefined);
});

test("a player traded in the season is held to each team's games while he was on it", () => {
    // 4 catches over his 2 games (one for each team) qualify (1.875 a game); DAL's third game, after
    // he left, isn't his
    const catch_ = (more) => play({receiver_player_id: "WR1", complete_pass: 1, ...more});
    const nyg = {game_id: "2026_02_NYG_DAL", week: 2, posteam: "NYG"};
    const {players} = usage(data({pbp: [catch_({}), catch_({}), catch_(nyg), catch_(nyg), play({game_id: "2026_03_DAL_WAS", week: 3, receiver_player_id: "F0"})]}));
    assert.equal(players.get("m-WR1").advanced[2026].targetEpa.length, 3);
});

test("a player is held to every game his team has played, not just the weeks he played", () => {
    const catch_ = (more) => play({receiver_player_id: "WR1", complete_pass: 1, ...more});
    const filler = (week) => play({game_id: `2026_0${week}_DAL_WAS`, week, receiver_player_id: "F0"});
    // DAL plays weeks 1 (data's filler), 2 and 3. 4 catches, all in its third game: 1.33 a team game,
    // under the 1.875; 6 are over
    const late = {game_id: "2026_03_DAL_WAS", week: 3};
    const short = usage(data({pbp: [filler(2), ...Array.from({length: 4}, () => catch_(late))]}));
    assert.equal(short.players.get("m-WR1").advanced[2026].targetEpa.length, 1);
    const enough = usage(data({pbp: [filler(2), ...Array.from({length: 6}, () => catch_(late))]}));
    assert.equal(enough.players.get("m-WR1").advanced[2026].targetEpa.length, 3);
    // hurt after week 1: DAL's later games count too
    const hurt = usage(data({pbp: [...Array.from({length: 4}, () => catch_({})), filler(2), filler(3)]}));
    assert.equal(hurt.players.get("m-WR1").advanced[2026].targetEpa.length, 1);
});

test("a player back with a team he left, or with two teams in a week, is held to the games he could have played", () => {
    const catch_ = (more) => play({receiver_player_id: "WR1", complete_pass: 1, ...more});
    const game = (week, team, other) => ({game_id: `2026_0${week}_${team}_${other}`, week, posteam: team});
    // DAL in week 1, NYG in week 2, DAL again in week 4; DAL's week-3 game (NYG has a bye) isn't his,
    // nor NYG's week-4 game: 3 games, so 6 catches qualify (1.875 a game) and 5 don't
    const others = [play({...game(3, "DAL", "WAS"), receiver_player_id: "F0"}), play({...game(4, "NYG", "PHI"), receiver_player_id: "F0"})];
    const back = (count) => [catch_({}), ...Array.from({length: count - 2}, () => catch_(game(2, "NYG", "DAL"))), catch_(game(4, "DAL", "WAS"))];
    assert.equal(usage(data({pbp: [...others, ...back(6)]})).players.get("m-WR1").advanced[2026].targetEpa.length, 3);
    assert.equal(usage(data({pbp: [...others, ...back(5)]})).players.get("m-WR1").advanced[2026].targetEpa.length, 1);
    // DAL's and NYG's week-2 games both his, and DAL's week 1 before them: 3 games, so 6 catches
    // qualify and 5 don't
    const both = (count) => [catch_(game(2, "DAL", "WAS")), ...Array.from({length: count - 1}, () => catch_(game(2, "NYG", "PHI")))];
    assert.equal(usage(data({pbp: both(6)})).players.get("m-WR1").advanced[2026].targetEpa.length, 3);
    assert.equal(usage(data({pbp: both(5)})).players.get("m-WR1").advanced[2026].targetEpa.length, 1);
});

test("a play called back for a penalty isn't a QB's dropback", () => {
    const {players} = usage(data({pbp: [play({play_type: "no_play", receiver_player_id: null, epa: -3})]}));
    // the filler's target alone, at 0 (one attempt: no rank)
    assert.deepEqual(players.get("m-QB1").advanced[2026].epa, [0]);
});

test("in September a file that isn't a season's own (Next Gen's, PFR's, the ids) missing fails the run, with no retry", async () => {
    await assert.rejects(make({now: new Date("2026-09-08T11:10:00Z"), fetchImpl: fetchWith({[URLS.ngs("rushing")]: "missing"})}),
        {message: `Couldn't load ${URLS.ngs("rushing")}: HTTP 404`});
});
