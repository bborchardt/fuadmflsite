import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {buildLeague, draftedIds, lengthDuePenalty, markContracts, overOnlyByRookies, playersFromExport} from "../site/v2/lib/league.js";
import {SALARY_CAP, rookieBaselines} from "../site/v2/lib/rules.js";

// FUAD's rookie scale, a fixed amount for each position's first pick
const FIXED = rookieBaselines(null);
import leagueSettings from "../site/v2/lib/settings.js";
import {playoffPicture, standings} from "../site/v2/ui/league-model.js";
import {
    boardPicksOf, boardSummary, byeWeeks, draftBoard, draftOrder, drafted, filterPlayers, penaltiesOf, pickNumbers, picksOf, picksSummary, playerPool,
    playoffFinish, pointsById, scalePicks, scaleRange, scaleText, sortPlayers, teamSheets
} from "../site/v2/ui/rosters-model.js";
import {contractYears} from "../site/v2/ui/format.js";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

const settings = fixture("league-settings.json").league;
const names = new Map(settings.franchises.franchise.map((team) => [team.id, team.name]));
const playersExport = fixture("players-league.json").players;
const league = buildLeague({
    players: playersFromExport(playersExport), league: settings, salaryAdjustments: fixture("salary-adjustments.json").salaryAdjustments,
    rosters: fixture("rosters.json").rosters, freeAgents: fixture("free-agents.json").freeAgents
});
const context = {
    salaryAdjustments: fixture("salary-adjustments.json").salaryAdjustments,
    futureDraftPicks: fixture("future-draft-picks.json").futureDraftPicks,
    byes: byeWeeks(fixture("nfl-bye-weeks.json").nflByeWeeks),
    points: pointsById(fixture("player-scores-ytd.json").playerScores),
    season: 2026,
    names
};

test("team sheets: least cap used first, salaries plus penalties make cap used", () => {
    const sheets = teamSheets(league, context);
    assert.equal(sheets.length, 10);
    assert.ok(sheets.every((sheet, i) => !i || sheet.capUsed >= sheets[i - 1].capUsed));
    for (const sheet of sheets) {
        assert.equal(Math.round((sheet.salaries + sheet.penaltyTotal) * 100), Math.round(sheet.capUsed * 100), sheet.id);
        assert.equal(sheet.seasons.length, 5);
        assert.equal(sheet.seasons[0].used, sheet.capUsed);
        assert.ok(sheet.seasons.every((season, i) => !i || season.used <= sheet.seasons[i - 1].used + 0.001));
        assert.equal(sheet.seasons[0].tight, SALARY_CAP - sheet.capUsed < 10);
    }
    const mine = sheets.find((sheet) => sheet.id === "0001");
    assert.deepEqual(mine.groups.map((group) => group.position), ["QB", "RB", "WR", "TE", "PK"]);
    assert.equal(mine.groups.reduce((sum, group) => sum + group.players.length, 0), mine.active + mine.ir);
    assert.ok(mine.groups.every((group) => group.players.every((player, i) => !i || player.salary <= group.players[i - 1].salary)));
});

test("penalties read MFL's adjustment notes, two players in one included", () => {
    const team = league.franchises.get("0004");
    const penalties = penaltiesOf(team, context.salaryAdjustments);
    assert.deepEqual(penalties.map((penalty) => [penalty.who, penalty.terms, penalty.amount]), [
        ["Brandon Aiyuk", "2 yrs left at $1", 2],
        ["Pat Freiermuth, Joe Mixon", "1 yr left at $1 each", 2],
        ["Chigoziem Okonkwo", "1 yr left at $1", 1]
    ]);
    assert.match(penalties[0].when, /^Mon Sep 7$/);
});

test("draft picks: each round's own pick, picks from others, and own picks traded away", () => {
    const picks = picksOf("0001", context.futureDraftPicks, {names, nextYear: 2027, numbers: new Map([["0001", 8]])});
    assert.deepEqual(picks.map((year) => year.year), [2027, 2028]);
    assert.equal(picks[0].rows[0].number, "1.08");
    assert.equal(picks[1].rows[0].number, "");
    const all = context.futureDraftPicks.franchise.flatMap((team) => team.futureDraftPick.map((pick) => ({...pick, holder: team.id})));
    const away = all.find((pick) => pick.holder !== pick.originalPickFor);
    if (away) {
        const original = picksOf(away.originalPickFor, context.futureDraftPicks, {names, nextYear: 2027});
        assert.ok(original.flatMap((year) => year.rows).some((row) => row.traded && row.note === `Traded to ${names.get(away.holder)}`));
        const holder = picksOf(away.holder, context.futureDraftPicks, {names, nextYear: 2027});
        assert.ok(holder.flatMap((year) => year.rows).some((row) => row.note === `from ${names.get(away.originalPickFor)}`));
    }
    assert.match(picksSummary("0001", context.futureDraftPicks, 2027), /^\d+/);
});

test("the player pool: rostered players and free agents on an NFL team, filtered by the chips together", () => {
    const pool = playerPool(league, {freeAgents: fixture("free-agents.json").freeAgents, points: context.points, projections: new Map(), byes: context.byes, names, offseason: false, positions: ["QB", "RB", "WR", "TE", "PK"]});
    const free = pool.filter((player) => player.fa);
    assert.ok(free.length > 100);
    assert.ok(free.every((player) => player.nfl && player.nfl !== "FA" && player.salary === null));
    assert.equal(pool.filter((player) => !player.fa).length, league.rosteredPlayers.length);
    const mineQb = filterPlayers(pool, {positions: ["QB"], owners: ["Mine"], viewer: "0001"});
    assert.ok(mineQb.length > 0 && mineQb.every((player) => player.position === "QB" && player.owner === "0001"));
    const oneYear = filterPlayers(pool, {years: ["1"], owners: ["Other teams"], viewer: "0001"});
    assert.ok(oneYear.every((player) => player.years === 1 && player.owner !== "0001"));
    assert.deepEqual(filterPlayers(pool, {text: "lamar"}).map((player) => player.name), ["Lamar Jackson"]);
    const byPoints = sortPlayers(pool, "points");
    assert.ok(byPoints[0].points >= byPoints[1].points);
    const byName = sortPlayers(pool, "name");
    assert.ok(byName[0].name.localeCompare(byName[1].name) <= 0);
});

test("in the offseason a player without years left is a restricted free agent", () => {
    const pool = playerPool(league, {freeAgents: null, points: new Map(), projections: new Map(), byes: new Map(), names, offseason: true, positions: ["QB", "RB", "WR", "TE", "PK"]});
    const rfas = pool.filter((player) => player.rfa);
    assert.ok(rfas.every((player) => player.salary === null && player.years === null));
    assert.deepEqual(filterPlayers(pool, {years: ["FA"]}).map((player) => player.id).sort(), rfas.map((player) => player.id).sort());
});

test("the rookie scale by overall pick", () => {
    assert.equal(scaleText(1, FIXED), "QB $6 · RB $10 · WR $10 · TE $4 · PK $1");
    assert.equal(scaleRange(1, FIXED), "$1–10");
    assert.equal(scaleText(15, FIXED), "$1 at every position");
});

test("next year's order: the four out of the playoffs worst first, then the seeds unnumbered", () => {
    const divisions = standings(fixture("league-standings.json").leagueStandings, settings, names);
    const picture = playoffPicture(divisions);
    const order = draftOrder(picture, {names, nextYear: 2027, futureDraftPicks: context.futureDraftPicks});
    assert.equal(order.length, 10);
    assert.deepEqual(order.slice(0, 4).map((row) => row.pick), [1, 2, 3, 4]);
    const standingsOrder = fixture("league-standings.json").leagueStandings.franchise.map((team) => team.id);
    const out = order.slice(0, 4).map((row) => standingsOrder.indexOf(row.id));
    assert.ok(out.every((place, i) => !i || place < out[i - 1]));
    assert.ok(order.slice(4).every((row) => row.pick === null));
    assert.equal(order[4].why, "Seed 6");
    assert.equal(pickNumbers(order).size, 4);
});

test("next year's order: a finish with a team the picture has out lists him once, in the finish", () => {
    const divisions = standings(fixture("league-standings.json").leagueStandings, settings, names);
    const picture = playoffPicture(divisions);
    // the commissioner's playoffs had the first team in the hunt in place of seed 6
    const finish = [picture.hunt[0].team.id, ...picture.seeds.slice(0, 5).reverse().map((seed) => seed.team.id)];
    const order = draftOrder(picture, {finish, names, nextYear: 2027, futureDraftPicks: context.futureDraftPicks});
    assert.equal(order.length, 10);
    assert.equal(new Set(order.map((row) => row.id)).size, 10);
    assert.deepEqual(order.slice(4).map((row) => row.id), finish);
    assert.ok(order.slice(0, 4).some((row) => row.id === picture.seeds[5].team.id));
    assert.deepEqual(order.map((row) => row.pick), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("2025's playoffs: first-round losers by seed, the 3rd place game, the final", () => {
    const finish = playoffFinish([fixture("playoff-bracket-2025-1.json").playoffBracket, fixture("playoff-bracket-2025-2.json").playoffBracket]);
    // seed 6 (0002) and seed 5 (0007) lost in round 1; 0009 lost the 3rd place game to 0005; 0001 lost the final to 0004
    assert.deepEqual(finish, ["0002", "0007", "0009", "0005", "0001", "0004"]);
});

test("this site's draft: rounds of picks with the player and his salary today", () => {
    const players = playersFromExport(playersExport);
    const salaries = new Map(league.rosteredPlayers.map((player) => [player.playerId, player.salary]));
    const board = draftBoard(fixture("draft-results.json").draftResults, {names, players, salaries});
    assert.ok(board.length >= 1);
    assert.equal(board[0].picks[0].number, "1.01");
    assert.equal(board[0].picks[0].overall, 1);
    assert.ok(drafted(board));
    const released = board.flatMap((round) => round.picks).filter((pick) => pick.player && pick.salary === null);
    assert.ok(released.every((pick) => !salaries.has(pick.player.id)));
});

test("a traded draft slot names its original owner by today's name, and not when it came back", () => {
    const players = playersFromExport(playersExport);
    const board = draftBoard(fixture("draft-results.json").draftResults, {names, players, salaries: new Map()});
    const pick = (number) => board.flatMap((round) => round.picks).find((entry) => entry.number === number);
    // slot 6 is 0007's (untraded in rounds 2 and 3); MFL's comment still has the team's old name
    assert.equal(pick("1.06").from, names.get("0007"));
    assert.equal(pick("1.10").from, "Smooth City Styles!");
    assert.equal(pick("2.06").from, "");
    assert.equal(pick("3.06").from, "");
    // a pick traded away and back is the holder's own
    const all = board.flatMap((round) => round.picks);
    assert.ok(all.every((entry) => entry.from !== entry.teamName));
    assert.ok(all.every((entry) => !/â/.test(entry.from)));
});

test("a cut already charged isn't listed again as owed", () => {
    const team = {franchiseId: "0001", pendingDroppedPlayers: [
        {fullName: "Charged Player", years: 2, salary: 10, capPenalty: 8, penaltyCharged: true},
        {fullName: "Owed Player", years: 1, salary: 2, capPenalty: 1, penaltyCharged: false}
    ]};
    assert.deepEqual(penaltiesOf(team, {salaryAdjustment: []}).map((penalty) => penalty.who), ["Owed Player"]);
});

test("the playoff finish waits for its last week to be done", () => {
    const brackets = [fixture("playoff-bracket-2025-1.json").playoffBracket, fixture("playoff-bracket-2025-2.json").playoffBracket];
    assert.equal(playoffFinish(brackets, {completedWeek: 16}), null);
    assert.equal(playoffFinish(brackets, {completedWeek: 17}).length, 6);
});

test("0-year contracts: an RFA at $0.01, a length due costing a 1-year cut, a rookie's cut free", () => {
    const rosters = JSON.parse(JSON.stringify(fixture("rosters.json").rosters));
    const [rfa, auction, rookie] = rosters.franchise[0].player;
    Object.assign(rfa, {salary: "0.01", contractYear: "0"});
    Object.assign(auction, {salary: "12", contractYear: "0"});
    Object.assign(rookie, {salary: "6", contractYear: "0"});
    const built = buildLeague({players: playersFromExport(playersExport), league: settings, salaryAdjustments: fixture("salary-adjustments.json").salaryAdjustments, rosters, freeAgents: fixture("free-agents.json").freeAgents});
    markContracts(built, {rookies: draftedIds({draftUnit: {draftPick: [{player: rookie.id}, {player: ""}]}})});
    const [a, b, c] = [rfa, auction, rookie].map((entry) => built.players.get(entry.id));
    assert.deepEqual([a, b, c].map(contractYears), ["RFA", "length due", "length due"]);
    // 12 × 0.4 × 1 = 4.8, rounded up
    assert.deepEqual([a, b, c].map((player) => player.capPenalty), [0, 5, 0]);
    assert.equal(contractYears({years: 2}), "2 yrs");
    // a league whose rookies cost a cut like anyone's: the 1-year penalty, 6 × 0.4 rounded up
    leagueSettings.rookieCutFreeUntilLengthSet = false;
    try {
        const again = buildLeague({players: playersFromExport(playersExport), league: settings, salaryAdjustments: fixture("salary-adjustments.json").salaryAdjustments, rosters, freeAgents: fixture("free-agents.json").freeAgents});
        markContracts(again, {rookies: draftedIds({draftUnit: {draftPick: [{player: rookie.id}]}})});
        assert.equal(again.players.get(rookie.id).capPenalty, 3);
    } finally {
        leagueSettings.rookieCutFreeUntilLengthSet = true;
    }
});

test("a length-due cut's penalty: a year's, but nothing for this season's rookie before the cut-down date", () => {
    const player = {playerId: "9", salary: 20};
    assert.equal(lengthDuePenalty(player, {at: 100}), 8);
    const rookies = new Set(["9"]);
    assert.equal(lengthDuePenalty(player, {rookies, freeUntil: 200, at: 100}), 0);
    assert.equal(lengthDuePenalty(player, {rookies, freeUntil: 200, at: 300}), 8);
    // with no cut-down date known, a rookie stays free
    assert.equal(lengthDuePenalty(player, {rookies, freeUntil: null, at: 300}), 0);
    const rosters = JSON.parse(JSON.stringify(fixture("rosters.json").rosters));
    const [rookie] = rosters.franchise[0].player;
    Object.assign(rookie, {salary: "6", contractYear: "0"});
    const built = buildLeague({players: playersFromExport(playersExport), league: settings, rosters});
    markContracts(built, {rookies: new Set([rookie.id]), freeUntil: 200}, 300);
    assert.equal(built.players.get(rookie.id).capPenalty, 3);
});

test("before the draft, a team's picks in it come from the board: held ones numbered, its own traded away", () => {
    const board = draftBoard(fixture("draft-results.json").draftResults, {names, players: playersFromExport(playersExport), salaries: new Map()});
    // slot 6 is 0007's; 1.06 went to another team
    const seven = boardPicksOf("0007", board, 2026);
    assert.equal(seven.year, 2026);
    const first = seven.rows.find((row) => row.round === 1);
    assert.equal(first.traded, true);
    assert.match(first.note, /^Traded to /);
    const holder = board[0].picks.find((pick) => pick.number === "1.06").team;
    assert.ok(boardPicksOf(holder, board, 2026).rows.some((row) => row.number === "1.06" && row.note === `from ${names.get("0007")}`));
    const held = board.flatMap((round) => round.picks).filter((pick) => pick.team === "0007");
    assert.match(boardSummary("0007", board), new RegExp(`^${held.length}`));
});

test("Players' Watching chip keeps only the watched players, with the other chips still applied", () => {
    const pool = [{id: "1", name: "Ann", position: "RB", owner: "0001"}, {id: "2", name: "Bo", position: "WR", fa: true}, {id: "3", name: "Cy", position: "RB", owner: "0002"}];
    const ids = (list) => list.map((player) => player.id);
    assert.deepEqual(ids(filterPlayers(pool, {watched: new Set(["2", "3"])})), ["2", "3"]);
    assert.deepEqual(ids(filterPlayers(pool, {watched: new Set(["2", "3"]), positions: ["RB"]})), ["3"]);
    assert.deepEqual(ids(filterPlayers(pool, {})), ["1", "2", "3"]);
});

test("Players' Rookies chip keeps only MFL's rookies, with the other chips still applied", () => {
    const pool = [{id: "1", name: "Ann", position: "RB", owner: "0001", rookie: true}, {id: "2", name: "Bo", position: "WR", fa: true, rookie: true},
        {id: "3", name: "Cy", position: "RB", fa: true, rookie: false}];
    const ids = (list) => list.map((player) => player.id);
    assert.deepEqual(ids(filterPlayers(pool, {rookies: true})), ["1", "2"]);
    assert.deepEqual(ids(filterPlayers(pool, {rookies: true, owners: ["Free agents"]})), ["2"]);
    assert.deepEqual(ids(filterPlayers(pool, {rookies: true, watched: new Set(["1", "3"])})), ["1"]);
    assert.deepEqual(ids(filterPlayers(pool, {rookies: false})), ["1", "2", "3"]);
});

test("the player pool marks MFL's rookies, rostered or free", () => {
    const players = playersFromExport({player: [{id: "1", name: "Rook, Ann", position: "RB", team: "MIN", status: "R"}, {id: "2", name: "Vet, Bo", position: "RB", team: "MIN"},
        {id: "3", name: "Rook, Cy", position: "WR", team: "DET", status: "R"}]});
    const built = buildLeague({players, league: {franchises: {franchise: [{id: "0001", name: "Team"}]}}, rosters: {franchise: [{id: "0001", player: [{id: "1", status: "ROSTER", salary: "10", contractYear: "0"}, {id: "2", status: "ROSTER", salary: "5", contractYear: "2"}]}]}});
    const pool = playerPool(built, {freeAgents: {leagueUnit: {player: [{id: "3"}]}}, points: new Map(), projections: new Map(), byes: new Map(), names: new Map(), offseason: false, positions: ["RB", "WR"]});
    assert.deepEqual(pool.map((player) => [player.id, player.rookie]), [["1", true], ["2", false], ["3", true]]);
});

test("other leagues: a finish without a 3rd place game", () => {
    // the semifinal losers by seed, after the first round's
    const finish = playoffFinish([fixture("playoff-bracket-2025-1.json").playoffBracket], {thirdPlaceGame: false});
    assert.deepEqual(finish.slice(0, 2), ["0002", "0007"]);
    assert.deepEqual(finish.slice(4), ["0001", "0004"]);
    assert.deepEqual(new Set(finish.slice(2, 4)), new Set(["0009", "0005"]));
});

test("the scale table runs to the first pick paying $1 at every position; the rounds are MFL's", () => {
    const rows = scalePicks(FIXED);
    assert.equal(rows.length, 10);
    assert.equal(scaleText(rows.length, FIXED), "$1 at every position");
    assert.notEqual(scaleText(rows.length - 1, FIXED), "$1 at every position");
    const picks = {franchise: [{id: "0001", futureDraftPick: [1, 2, 3].map((round) => ({year: "2027", round: String(round), originalPickFor: "0001"}))}]};
    assert.deepEqual(picksOf("0001", picks, {names: new Map(), nextYear: 2027})[0].rows.map((row) => row.round), [1, 2, 3]);
});

test("bylaw 4.6: a team over the cap only by this season's unsigned rookies is told apart", () => {
    const rosters = JSON.parse(JSON.stringify(fixture("rosters.json").rosters));
    const [rookie, pickedUp, signed] = rosters.franchise[0].player;
    Object.assign(rookie, {salary: "6", contractYear: "0"});
    Object.assign(pickedUp, {salary: "4", contractYear: "0"});
    Object.assign(signed, {contractYear: "2"});
    const rookies = new Set([rookie.id, pickedUp.id, signed.id]);
    // drafted, cut and picked up as a free agent: he counts at once (4.5)
    const transactions = {transaction: [{type: "FREE_AGENT", franchise: rosters.franchise[0].id, transaction: `${pickedUp.id},|`, timestamp: "100"}]};
    const build = (lengthDue) => buildLeague({players: playersFromExport(playersExport), league: settings, rosters, transactions, lengthDue});
    const team = build({rookies}).franchises.get(rosters.franchise[0].id);
    assert.equal(team.unsignedRookieSalary, 6);
    // without the draft known, none are
    assert.equal(build({}).franchises.get(rosters.franchise[0].id).unsignedRookieSalary, 0);
    const at = (capTotal, unsignedRookieSalary) => overOnlyByRookies({capTotal, unsignedRookieSalary});
    assert.deepEqual([at(SALARY_CAP + 5, 6), at(SALARY_CAP + 6, 6), at(SALARY_CAP + 7, 6), at(SALARY_CAP + 5, 0), at(SALARY_CAP, 6)], [true, true, false, false, false]);
});

// teams out of the playoffs for the all-play order: `order` the standings', 1 the best
const team = (id, order, allPlay, points, h2h = {w: 7, l: 7, t: 0}) => ({id, name: id, order, h2h, allPlay: {...allPlay, points}});
const withTies = (tiesBy, run) => {
    const before = leagueSettings.playoffs.allPlayTiesBy;
    leagueSettings.playoffs.allPlayTiesBy = tiesBy;
    try {
        run();
    } finally {
        leagueSettings.playoffs.allPlayTiesBy = before;
    }
};

test("draft order by all-play: the lowest winning percentage first, ties by fewer points, then the worse record, then a coin flip", () => withTies("points", () => {
    const picture = {
        seeds: [{seed: 1, team: team("S1", 1, {w: 100, l: 54, t: 0}, 1900)}],
        hunt: [
            {team: team("A", 2, {w: 70, l: 84, t: 0}, 1500)},
            {team: team("B", 3, {w: 60, l: 94, t: 0}, 1400)},
            {team: team("C", 4, {w: 70, l: 84, t: 0}, 1450)},
            {team: team("D", 5, {w: 50, l: 104, t: 0}, 1500, {w: 8, l: 6, t: 0})},
            {team: team("E", 6, {w: 50, l: 104, t: 0}, 1500, {w: 6, l: 8, t: 0})},
            {team: team("F", 7, {w: 40, l: 114, t: 0}, 1300)},
            {team: team("G", 8, {w: 40, l: 114, t: 0}, 1300)}
        ]
    };
    const order = draftOrder(picture, {names: new Map(), nextYear: 2027, by: "allPlayThenPlayoffFinish"});
    // F and G level on all three: the standings' worse (G) until the coin is flipped
    assert.deepEqual(order.map((row) => row.id), ["G", "F", "E", "D", "B", "C", "A", "S1"]);
    assert.deepEqual(order.slice(0, 3).map((row) => row.why), ["40-114 all-play · tied: coin flip", "40-114 all-play · tied: coin flip", "50-104 all-play"]);
    // FUAD's: the standings' order, worst first
    const standingsFirst = draftOrder(picture, {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish"});
    assert.deepEqual(standingsFirst.map((row) => row.id), ["G", "F", "E", "D", "C", "B", "A", "S1"]);
    // all-play ties by the standings: no coin to flip
    withTies("standings", () => {
        const order2 = draftOrder(picture, {names: new Map(), nextYear: 2027, by: "allPlayThenPlayoffFinish"});
        assert.deepEqual(order2.map((row) => row.id), ["G", "F", "E", "D", "B", "C", "A", "S1"]);
        assert.ok(order2.every((row) => !row.why.includes("coin")));
    });
}));
