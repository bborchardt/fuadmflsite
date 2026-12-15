import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {NO_STATS, gameStates, readProjections, readRules, readStats, scoreStats, statLine} from "../site/v2/ui/live-scoring.js";
import {
    anyStarter, bestCard, bestLineup, gameText, previewPairs, scoresWeeks, starterLimits, weekReads,
    allPlayRecords, pairLines, recordText, playoffPicture, playoffPlaces, positionPoints, powerFacts, readPowerPage, scoreCards, standings, teamSeason,
    weekState, weeklyWinners, winnings, winningsLine
} from "../site/v2/ui/league-model.js";

const raw = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const fixture = (name) => JSON.parse(raw(name));

const settings = fixture("league-settings.json").league;
const names = new Map(settings.franchises.franchise.map((team) => [team.id, team.name]));
const players = new Map(fixture("players-league.json").players.player.map((player) => {
    const [last, first] = player.name.split(",").map((part) => part.trim());
    return [player.id, {name: `${first} ${last}`, sortName: player.name, position: player.position, team: player.team}];
}));
const positions = new Map([...players].map(([id, player]) => [id, player.position]));
const rules = readRules(fixture("rules.json").rules);

test("the league's rules score every starter of week 5 as MFL did", () => {
    const stats = readStats(raw("live-stats-w5.txt"));
    let scored = 0;
    for (const matchup of fixture("weekly-results-w5.json").weeklyResults.matchup) {
        for (const team of matchup.franchise) {
            for (const player of team.player) {
                if (player.score && players.has(player.id)) {
                    assert.equal(scoreStats(stats.players.get(player.id), players.get(player.id).position, rules).toFixed(2), Number(player.score).toFixed(2), player.id);
                    scored++;
                }
            }
        }
    }
    assert.ok(scored > 200);
});

test("stat lines lead with what the position does", () => {
    const stats = readStats(raw("live-stats-w5.txt"));
    assert.equal(statLine(stats.players.get("14783"), "QB"), "21/40, 220 yds, 1 TD; 2 rush yds");
    assert.equal(statLine(stats.players.get("16181"), "RB"), "13 car, 39 yds; 3 rec, 21 yds; 1 fum lost");
    assert.equal(statLine(stats.players.get("12860"), "PK"), "4/4 FG, 2/2 XP");
    assert.equal(statLine(undefined, "WR"), "");
});

test("each NFL game is scheduled, playing (quarter, time left) or over, from the feed's time and team lines", () => {
    const games = gameStates(fixture("nfl-schedule-w6.json").nflSchedule, readStats(raw("live-stats-w6.txt")));
    assert.deepEqual(games.of("HOU"), {state: "playing", quarter: "Q2", secondsLeft: 2700, possession: false});
    assert.deepEqual(games.of("SEA"), {state: "over", secondsLeft: 0});
    assert.equal(games.of("KCC").state, "scheduled");
    assert.equal(games.of("XXX").state, "bye");
    assert.equal(games.any, true);
});

const week6 = () => {
    const stats = readStats(raw("live-stats-w6.txt"));
    return {
        live: fixture("live-scoring-w6.json").liveScoring,
        players,
        stats,
        games: gameStates(fixture("nfl-schedule-w6.json").nflSchedule, stats),
        rules,
        projections: readProjections(raw("live-proj-w6.txt")),
        week: 6
    };
};

test("score cards without a stats feed v2 could read: liveScoring's points and seconds left, no clocks, stats or win chances", () => {
    const week = week6();
    const live = week.live;
    const cards = scoreCards({...week, stats: null, games: gameStates(fixture("nfl-schedule-w6.json").nflSchedule, NO_STATS), viewer: "0001"});
    assert.equal(cards.length, 5);
    for (const card of cards) {
        for (const team of card.teams) {
            const side = live.matchup.flatMap((matchup) => matchup.franchise).find((franchise) => franchise.id === team.id);
            // the team's score is MFL's own
            assert.equal(team.score.toFixed(2), Number(side.score).toFixed(2), team.id);
            assert.equal(team.chance, null);
            for (const line of team.starters) {
                const entry = side.players.player.find((player) => player.id === line.id);
                const left = Number(entry.gameSecondsRemaining);
                if (line.game.state !== "bye") {
                    assert.equal(line.game.state, left === 0 ? "over" : left >= 3600 ? "scheduled" : "playing", line.id);
                }
                assert.equal(line.line, "");
                if (line.game.state === "playing") {
                    assert.equal(gameText(line.game, () => ""), "Playing");
                }
            }
        }
    }
    assert.ok(cards.some((card) => card.teams.some((team) => team.starters.some((line) => line.game.state === "playing"))));
    assert.equal(weekState(cards, gameStates(fixture("nfl-schedule-w6.json").nflSchedule, NO_STATS), () => "").text, "Live");
});

test("score cards: the viewer's game first, scores from the feed, starters in position order, projections and win chances", () => {
    const cards = scoreCards({...week6(), viewer: "0001", irOf: (id) => (id === "0001" ? ["16167"] : [])});
    assert.equal(cards.length, 5);
    assert.deepEqual(cards[0].teams.map((team) => team.id), ["0001", "0003"]);
    const [mine, theirs] = cards[0].teams;
    // the same scores the liveScoring export had at that moment
    assert.equal(mine.score.toFixed(1), "1.0");
    assert.equal(theirs.score.toFixed(1), "7.0");
    const order = ["QB", "RB", "WR", "TE", "PK"];
    assert.ok(mine.starters.every((line, i) => !i || order.indexOf(line.position) >= order.indexOf(mine.starters[i - 1].position)));
    assert.equal(mine.starters.length, 10);
    assert.equal(mine.chance + theirs.chance, 100);
    assert.ok(mine.chance >= 1 && mine.chance <= 99);
    assert.ok(mine.projected > mine.score);
    assert.ok(mine.starters.every((line) => typeof line.projected === "number"));
    // playing, to play and minutes left as MFL's export counted them at the same moment
    for (const matchup of week6().live.matchup) {
        for (const team of matchup.franchise) {
            const drawn = cards.flatMap((card) => card.teams).find((side) => side.id === team.id);
            assert.deepEqual([drawn.playing, drawn.toPlay, drawn.minutes], [Number(team.playersCurrentlyPlaying), Number(team.playersYetToPlay), Number(team.gameSecondsRemaining) / 60], team.id);
        }
    }
    // IR last, tagged
    assert.equal(mine.bench[mine.bench.length - 1].id, "16167");
    assert.equal(mine.bench[mine.bench.length - 1].ir, true);
    assert.equal(pairLines(mine.starters, theirs.starters.slice(0, 8)).length, 10);
});

test("the simulation is seeded: the same data gives the same chances", () => {
    const a = scoreCards({...week6(), viewer: "0001"}).map((card) => card.teams.map((team) => team.chance));
    const b = scoreCards({...week6(), viewer: "0001"}).map((card) => card.teams.map((team) => team.chance));
    assert.deepEqual(a, b);
});

test("a week with every game over is final, with no projections", () => {
    const stats = readStats(raw("live-stats-w5.txt"));
    const over = {of: () => ({state: "over", secondsLeft: 0}), any: false};
    const cards = scoreCards({...week6(), stats, games: over, projections: readProjections(raw("live-proj-w6.txt"))});
    assert.equal(cards[0].teams[0].chance, null);
    assert.equal(weekState(cards, over, () => "Sun").text, "Final");
});

test("before kickoff the week shows its first kickoff day", () => {
    const stats = {players: new Map(), teams: new Map(), updated: 0};
    const games = gameStates(fixture("nfl-schedule-w6.json").nflSchedule, stats);
    const cards = scoreCards({...week6(), stats, games});
    assert.equal(weekState(cards, games, () => "Thu").text, "Thu kickoff");
    assert.ok(cards[0].teams.every((team) => team.chance !== null && !team.started));
});

test("all-play over the regular season matches MFL's while the season is on", () => {
    const records = allPlayRecords(fixture("weekly-results-ytd.json").allWeeklyResults, 14);
    for (const team of fixture("league-standings.json").leagueStandings.franchise) {
        assert.equal(recordText(records.get(team.id)), recordText({w: +team.all_play_wlt.split("-")[0], l: +team.all_play_wlt.split("-")[1], t: +team.all_play_wlt.split("-")[2]}), team.id);
        // and the points, for the playoff seeds' ties
        assert.equal(records.get(team.id).points, Number(team.pf), team.id);
    }
});

test("standings by division in MFL's order, games back of the leader", () => {
    const divisions = standings(fixture("league-standings.json").leagueStandings, settings, names);
    assert.deepEqual(divisions.map((division) => division.name), ["West", "East"]);
    const west = divisions[0].rows;
    assert.equal(west[0].gamesBack, "—");
    const back = (row) => (row.gamesBack === "—" ? 0 : Number(row.gamesBack));
    assert.ok(west.every((row, i) => !i || back(row) >= back(west[i - 1])));
    assert.equal(divisions.reduce((sum, division) => sum + division.rows.length, 0), 10);
});

test("the playoff picture: division winners 1–2 with byes, then the best all-play records", () => {
    const divisions = standings(fixture("league-standings.json").leagueStandings, settings, names);
    const {seeds, hunt} = playoffPicture(divisions);
    assert.equal(seeds.length, 6);
    assert.deepEqual(seeds.slice(0, 2).map((seed) => seed.why), divisions.map((division) => `${division.name} winner`).sort((a, b) =>
        seeds.findIndex((seed) => seed.why === a) - seeds.findIndex((seed) => seed.why === b)));
    assert.ok(seeds.slice(0, 2).every((seed) => seed.bye));
    const wildPct = seeds.slice(2).map((seed) => seed.team.allPlay.w / (seed.team.allPlay.w + seed.team.allPlay.l + seed.team.allPlay.t));
    assert.ok(wildPct.every((value, i) => !i || value <= wildPct[i - 1]));
    assert.equal(hunt.length, 4);
    assert.match(hunt[0].back, /back$|^tied/);
});

test("all-play ties go to the standings order, and a tie with seed 6 says so", () => {
    const team = (id, division, allPlay) => ({id, h2hwlt: "1-1-0", all_play_wlt: allPlay, divwlt: "", pf: "1"});
    const league = {divisions: {division: [{id: "00", name: "West"}, {id: "01", name: "East"}]}, franchises: {franchise: [
        ...["A", "B", "C", "D"].map((id) => ({id, division: "00"})), ...["E", "F", "G", "H"].map((id) => ({id, division: "01"}))
    ]}};
    const rows = [team("A", "00", "9-0-0"), team("E", "01", "1-8-0"), team("B", "00", "5-4-0"), team("C", "00", "5-4-0"),
        team("F", "01", "6-3-0"), team("G", "01", "5-4-0"), team("D", "00", "5-4-0"), team("H", "01", "2-7-0")];
    const {seeds, hunt} = playoffPicture(standings({franchise: rows}, league, new Map()));
    assert.deepEqual(seeds.map((seed) => seed.team.id), ["A", "E", "F", "B", "C", "G"]);
    assert.deepEqual(hunt.map((entry) => [entry.team.id, entry.back]), [["D", "tied · out on standings"], ["H", "3 back"]]);
});

test("MFL's Power Rank page: every team, by id, with the figures the tap shows", () => {
    const teams = readPowerPage(raw("pages/guest/options-O101.html"));
    assert.equal(teams.length, 10);
    assert.deepEqual({id: teams[0].id, name: teams[0].name, power: teams[0].power, allPlay: teams[0].allPlay}, {id: "0004", name: "Smooth City Styles!", power: 35.87, allPlay: "58-5"});
    assert.equal(powerFacts(teams[0]).length, 10);
    // the home page's Power Rankings module has the same table, but isn't the page
    assert.equal(readPowerPage(raw("pages/guest/home.html")), null);
    assert.equal(readPowerPage("<html><body>Login</body></html>"), null);
});

test("starter points by position add up to each team's points for", () => {
    const sums = positionPoints(fixture("weekly-results-ytd.json").allWeeklyResults, positions, names, ["QB", "RB", "WR", "TE", "PK"]);
    const standing = new Map(fixture("league-standings.json").leagueStandings.franchise.map((team) => [team.id, Number(team.pf)]));
    assert.equal(sums.length, 10);
    for (const team of sums) {
        assert.ok(Math.abs(team.total - standing.get(team.id)) <= 3, `${team.id} ${team.total} ${standing.get(team.id)}`);
    }
    assert.ok(sums.every((team, i) => !i || team.total <= sums[i - 1].total));
});

test("weekly winners and payouts as 2025's accounting recorded them", () => {
    const ytd = fixture("weekly-results-ytd-2025.json").allWeeklyResults;
    const won = new Map();
    for (const {week, teams} of weeklyWinners(ytd, 14)) {
        teams.forEach((id) => won.set(id, [...(won.get(id) || []), week]));
    }
    assert.deepEqual(won.get("0004"), [1, 4, 5, 9, 13]);
    assert.deepEqual(won.get("0009"), [10, 12, 14]);
    // MFL's standings count all-play through the playoffs (0004: 128-25); the bylaws pay weeks 1–14
    const rows = standings(fixture("league-standings-2025.json").leagueStandings, settings, names, allPlayRecords(ytd, 14)).flatMap((division) => division.rows);
    assert.equal(recordText(rows.find((row) => row.id === "0004").allPlay), "102-24");
    const places = playoffPlaces([fixture("playoff-bracket-2025-1.json").playoffBracket, fixture("playoff-bracket-2025-2.json").playoffBracket]);
    assert.deepEqual(places, ["0004", "0001", "0005"]);
    const result = winnings({accounting: fixture("accounting-2025.json").accounting, weeklyResults: ytd, standingRows: rows, lastRegularWeek: 14, places, names});
    const byId = new Map(result.rows.map((row) => [row.id, row]));
    // the commissioner paid all-play as recorded
    assert.equal(byId.get("0004").allPlay, 58.5);
    assert.equal(byId.get("0001").allPlay, 30);
    assert.equal(byId.get("0005").allPlay, 44.25);
    assert.equal(result.weeklyTotal, 210);
    // 2025's accounting has no league-wide entries: no pot, so the places carry no amounts
    assert.deepEqual(result.potEntries, []);
    assert.equal(result.pot, null);
    assert.equal(result.forPlayoffs, null);
    assert.deepEqual(result.prizes.map((prize) => [prize.place, prize.share, prize.amount, prize.team]), [["1st", 0.55, null, "0004"], ["2nd", 0.3, null, "0001"], ["3rd", 0.15, null, "0005"]]);
    assert.equal(result.rows[0].id, "0004");
    assert.match(winningsLine(byId.get("0004")), /^Weeks 1, 4, 5, 9, 13 \$75\.00 · .* all-play \$58\.50 · 1st$/);
});

test("this season's pot is the league-wide entries, prizes unnamed until the playoffs are played", () => {
    const rows = standings(fixture("league-standings.json").leagueStandings, settings, names).flatMap((division) => division.rows);
    const result = winnings({accounting: fixture("accounting.json").accounting, weeklyResults: fixture("weekly-results-ytd.json").allWeeklyResults, standingRows: rows, lastRegularWeek: 14, names});
    assert.equal(result.pot.toFixed(2), "846.58");
    assert.equal(result.potEntries.length, 3);
    assert.ok(result.prizes.every((prize) => prize.team === null));
    assert.equal(result.forPlayoffs, Math.round((846.58 - 210 - result.allPlayPaid) * 100) / 100);
    assert.equal(Math.round(result.prizes.reduce((sum, prize) => sum + prize.amount, 0)), Math.round(result.forPlayoffs));
});

test("a team's season: results, then opponents", () => {
    const season = teamSeason(fixture("schedule.json").schedule, "0001");
    assert.equal(season[0].week, 1);
    assert.equal(season[0].result, "W 159.1–146.2");
    assert.equal(season.find((week) => week.week === 6).result, "");
    assert.equal(season.length, 14);
});

test("the feed's stray carriage returns don't reach the values", () => {
    const stats = readStats("12860|DIF 7\r|EA 1\r|EP 1\r\nHOU|QUARTER \r|REMAINING 15:00\r\nDATE|1792332659|Sun\r\n");
    assert.deepEqual(stats.players.get("12860"), {DIF: "7", EA: "1", EP: "1"});
    assert.equal(stats.teams.get("HOU").QUARTER, "");
    assert.equal(stats.updated, 1792332659);
});

test("a week with no games played yet, as MFL's feed gives it, reads as no stats", () => {
    const stats = readStats("DATE|1794463500|Thu Nov 12, 2026  1:05:00am ET\nREFRESH|3600000\n");
    assert.deepEqual([stats.players.size, stats.teams.size, stats.updated], [0, 0, 1794463500]);
});

test("the best lineup is MFL's: week 5's every team at MFL's own best score", () => {
    const limits = starterLimits(fixture("league-settings.json").league);
    assert.deepEqual(limits, {count: 10, limits: {QB: [1, 2], RB: [1, 3], WR: [2, 5], TE: [1, 3], PK: [1, 1]}});
    const players = new Map(fixture("players-league.json").players.player.map((player) => [player.id, player]));
    const teams = fixture("weekly-results-w5.json").weeklyResults.matchup.flatMap((matchup) => matchup.franchise);
    for (const team of teams) {
        const lines = team.player.map((entry) => {
            const info = players.get(entry.id);
            const scored = entry.score !== undefined && entry.score !== "";
            return {id: entry.id, position: info.position, team: info.team, name: info.name, points: scored ? Number(entry.score) : null, game: {state: scored ? "over" : "bye"}};
        });
        const ids = bestLineup(lines, limits);
        const total = lines.filter((line) => ids.has(line.id)).reduce((sum, line) => sum + line.points, 0);
        assert.equal(Math.round(total * 100) / 100, Number(team.opt_pts), `team ${team.id}`);
        assert.equal(ids.size, 10);
    }
});

test("a best card: the best score, the actual one, players off the bench in, starters left out on the bench", () => {
    const line = (id, position, points, starter, extra = {}) => ({id, position, points, starter, name: id, sortName: id, team: "BUF", game: {state: "over"}, ...extra});
    const limits = {count: 2, limits: {QB: [1, 1], RB: [1, 1]}};
    const card = {mine: true, teams: [{id: "0001", score: 15, starters: [line("q1", "QB", 10, true), line("r1", "RB", 5, true)],
        bench: [line("r2", "RB", 12, false), line("q2", "QB", 30, false, {ir: true})]}]};
    const [team] = bestCard(card, limits).teams;
    assert.equal(team.actual, 15);
    assert.equal(team.score, 22);
    assert.deepEqual(team.starters.map((entry) => [entry.id, entry.tag]), [["q1", ""], ["r2", "in"]]);
    // the IR player can't start, though he scored most
    assert.deepEqual(team.bench.map((entry) => [entry.id, entry.tag]), [["r1", "started"], ["q2", ""]]);
});

test("a best lineup counts as started when a player brought in has played, though no starter has", () => {
    const line = (id, position, points, starter, state) => ({id, position, points, starter, name: id, sortName: id, team: "BUF", game: {state}});
    const limits = {count: 1, limits: {RB: [1, 1]}};
    const card = {teams: [{id: "0001", score: 0, started: false, starters: [line("r1", "RB", null, true, "scheduled")], bench: [line("r2", "RB", 30, false, "over")]}]};
    const [team] = bestCard(card, limits).teams;
    assert.deepEqual([team.score, team.actual, team.started, team.starters[0].id], [30, 0, true, "r2"]);
});

test("other leagues' playoffs: wildcards by the standings", () => {
    const team = (id, h2h, allPlay) => ({id, h2hwlt: h2h, all_play_wlt: allPlay, divwlt: "", pf: "1"});
    const league = {divisions: {division: [{id: "00", name: "West"}, {id: "01", name: "East"}]}, franchises: {franchise: [
        ...["A", "B", "C"].map((id) => ({id, division: "00"})), ...["D", "E", "F", "G", "H"].map((id) => ({id, division: "01"}))
    ]}};
    // MFL's standings order: A, D, B, E, C, F, G, H; C and G have the best all-play records after the winners
    const rows = [team("A", "8-1-0", "50-20-0"), team("D", "7-2-0", "40-30-0"), team("B", "6-3-0", "30-40-0"), team("E", "5-4-0", "30-40-0"),
        team("C", "4-5-0", "45-25-0"), team("F", "3-6-0", "20-50-0"), team("G", "2-7-0", "44-26-0"), team("H", "1-8-0", "10-60-0")];
    const divisions = standings({franchise: rows}, league, new Map());
    const byStandings = playoffPicture(divisions, {wildcardsBy: "standings"});
    assert.deepEqual(byStandings.seeds.map((seed) => seed.team.id), ["A", "D", "B", "E", "C", "F"]);
    assert.equal(byStandings.seeds[2].why, "6-3");
    assert.deepEqual(byStandings.hunt.map((entry) => [entry.team.id, entry.back]), [["G", "1 back"], ["H", "2 back"]]);
});

test("division winners in, all seeded by all-play; ties by points, then the overall record", () => {
    const team = (id, h2h, allPlay, pf) => ({id, h2hwlt: h2h, all_play_wlt: allPlay, divwlt: "", pf: String(pf)});
    const league = {divisions: {division: [{id: "00", name: "West"}, {id: "01", name: "East"}, {id: "02", name: "North"}]}, franchises: {franchise: [
        ...["A", "B", "C"].map((id) => ({id, division: "00"})), ...["D", "E", "F"].map((id) => ({id, division: "01"})), ...["G", "H", "I"].map((id) => ({id, division: "02"}))
    ]}};
    // MFL's standings order: A, D, G, B, E, H, C, F, I, so A, D and G win their divisions; D's all-play is
    // the league's second worst. B and E tie on all-play and points, B with the better record; C and I
    // tie on all-play, C with more points.
    const rows = [team("A", "8-1-0", "40-30-0", 900), team("D", "7-2-0", "20-50-0", 700), team("G", "7-2-0", "50-20-0", 1000),
        team("B", "6-3-0", "45-25-0", 950), team("E", "5-4-0", "45-25-0", 950), team("H", "4-5-0", "30-40-0", 800),
        team("C", "3-6-0", "35-35-0", 880), team("F", "2-7-0", "10-60-0", 600), team("I", "1-8-0", "35-35-0", 870)];
    const divisions = standings({franchise: rows}, league, new Map());
    const {seeds, hunt} = playoffPicture(divisions, {winnersFirst: false, tiesBy: "points"});
    assert.deepEqual(seeds.map((seed) => [seed.seed, seed.team.id, seed.why, seed.bye]), [
        [1, "G", "North winner", true], [2, "B", "45-25 all-play", true], [3, "E", "45-25 all-play", false],
        [4, "A", "West winner", false], [5, "C", "35-35 all-play", false], [6, "D", "East winner", false]
    ]);
    assert.deepEqual(hunt.map((entry) => [entry.team.id, entry.back]), [["I", "tied · out on points"], ["H", "5 back"], ["F", "25 back"]]);
    // FUAD's: the winners first, in standings order, and all-play ties by the standings
    const fuad = playoffPicture(divisions, {winnersFirst: true});
    assert.deepEqual(fuad.seeds.map((seed) => seed.team.id), ["A", "D", "G", "B", "E", "C"]);
    assert.deepEqual(fuad.hunt.map((entry) => entry.back), ["tied · out on standings", "5 back", "25 back"]);
});

test("without a 3rd place game the places are the final's two", () => {
    const brackets = [fixture("playoff-bracket-2025-1.json").playoffBracket, fixture("playoff-bracket-2025-2.json").playoffBracket];
    assert.deepEqual(playoffPlaces(brackets), ["0004", "0001", "0005"]);
    assert.deepEqual(playoffPlaces(brackets.slice(0, 1), {thirdPlaceGame: false}), ["0004", "0001"]);
});

test("Scores reads a played week's lineups and stats, the next one's lineups and projections, a later one's pairings alone", () => {
    const at = (week, before = false) => weekReads(week, {currentWeek: 12, before});
    assert.deepEqual(at(11), {played: true, next: false, lineup: true, stats: true, rosters: false, projections: false, schedule: false});
    assert.deepEqual(at(12), {played: true, next: false, lineup: true, stats: true, rosters: true, projections: true, schedule: false});
    assert.deepEqual(at(13), {played: false, next: true, lineup: true, stats: false, rosters: true, projections: true, schedule: true});
    assert.deepEqual(at(14), {played: false, next: false, lineup: false, stats: false, rosters: false, projections: false, schedule: true});
    // before the season, week 1 is a preview: nothing read but the pairings
    assert.deepEqual(weekReads(1, {currentWeek: 1, before: true}), {played: false, next: false, lineup: false, stats: false, rosters: false, projections: false, schedule: true});
});

test("a liveScoring export with every player benched, as MFL's for two weeks ahead, starts no one; one whose players are marked neither way is not recognised", () => {
    const live = fixture("live-scoring-w6.json").liveScoring;
    assert.equal(anyStarter(live), true);
    const benched = JSON.parse(JSON.stringify(live));
    for (const matchup of benched.matchup) {
        for (const team of matchup.franchise) {
            team.players.player.forEach((player) => { player.status = "nonstarter"; });
        }
    }
    assert.equal(anyStarter(benched), false);
    assert.equal(anyStarter({week: "14"}), false);
    // players marked neither way aren't recognised, not "no starters"
    const unmarked = JSON.parse(JSON.stringify(live));
    unmarked.matchup.forEach((matchup) => matchup.franchise.forEach((team) => team.players.player.forEach((player) => { delete player.status; })));
    assert.equal(anyStarter(unmarked), null);
});

test("Scores opens on the current week and stops at the league's last, MFL's running on past it after the season", () => {
    // in season, and in the playoffs before the schedule lists a round
    assert.deepEqual(scoresWeeks({currentWeek: 12, lastScheduled: 17, endWeek: 17}), {first: 12, last: 17});
    assert.deepEqual(scoresWeeks({currentWeek: 16, lastScheduled: 15, endWeek: 17}), {first: 16, last: 16});
    // 2025 once over: MFL's current week 22
    assert.deepEqual(scoresWeeks({currentWeek: 22, lastScheduled: 17, endWeek: 17}), {first: 17, last: 17});
    assert.deepEqual(scoresWeeks({currentWeek: 1, lastScheduled: 0, endWeek: 17}), {first: 1, last: 1});
    // FUAD's page on 15 Dec 2026: week 14 final, MFL's week still 14, the schedule ending there
    assert.deepEqual(scoresWeeks({currentWeek: 14, completedWeek: 14, lastScheduled: 14, endWeek: 17}), {first: 14, last: 15});
    assert.deepEqual(scoresWeeks({currentWeek: 15, completedWeek: 14, lastScheduled: 14, endWeek: 17}), {first: 15, last: 15});
    assert.deepEqual(scoresWeeks({currentWeek: 17, completedWeek: 17, lastScheduled: 14, endWeek: 17}), {first: 17, last: 17});
});

test("a week's preview pairs from the schedule, or for a playoff week it doesn't list from MFL's live scoring", () => {
    const pair = (a, b) => ({franchise: [{id: a, isHome: "0"}, {id: b, isHome: "1"}]});
    const schedule = {weeklySchedule: [{week: "14", matchup: [pair("0001", "0002")]}, {week: "15"}]};
    // FUAD's week 15 on 15 Dec 2026: the wild card games, the other teams listed alone
    const live = {matchup: [pair("0006", "0008"), pair("0009", "0007")], franchise: [{id: "0001"}]};
    assert.deepEqual(previewPairs(schedule, live, 14), [pair("0001", "0002")]);
    assert.deepEqual(previewPairs(schedule, live, 15), [pair("0006", "0008"), pair("0009", "0007")]);
    assert.deepEqual(previewPairs(schedule, null, 15), []);
    // week 16 before MFL names its teams: every team alone, so no games
    assert.deepEqual(previewPairs(schedule, {franchise: [{id: "0001"}, {id: "0004"}]}, 16), []);
    assert.equal(previewPairs(schedule, {week: "16"}, 16), null);
});
