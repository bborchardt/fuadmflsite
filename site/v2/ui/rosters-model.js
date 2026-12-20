// Rosters' numbers, from MFL's exports and the league model (lib/league.js): each team's cap and
// roster, its penalties and draft picks, the player pool for Players, and the Draft view's order,
// board and rookie scale. No drawing here, so each can be checked against saved exports.

import {asArray, numberOf} from "../lib/mfl.js";
import {POSITIONS, SALARY_CAP, positionOrder, rookieSalary} from "../lib/rules.js";
import {CAP_TIGHT, cents, money, yearsText, dayText} from "./format.js";
import settings from "../lib/settings.js";
import {byAllPlay} from "./league-model.js";
import {pct, recordText} from "../lib/payouts.js";
import {STATS_DIRECTION} from "./nfl-usage-model.js";
import {asText, csvText, plain} from "./csv-model.js";

export const SEASONS_SHOWN = 5;

// `byes` is the `nflByeWeeks` export, `points` the `playerScores` export (W=YTD)
export function byeWeeks(nflByeWeeks) {
    return new Map(asArray(nflByeWeeks && nflByeWeeks.team).map((team) => [team.id, team.bye_week]));
}

// null when the export couldn't be had: every player's points are then unknown (pointsOf)
export function pointsById(playerScores) {
    return playerScores ? new Map(asArray(playerScores.playerScore).map((entry) => [entry.id, numberOf(entry.score)])) : null;
}

// a player's points: 0 if he has none yet, NaN (shown "—") if they're not known
export const pointsOf = (points, playerId) => (!points ? NaN : points.has(playerId) ? points.get(playerId) : 0);

// "Ollie Gordon (2yrs@2)", "Harrison Mevis (2yrs@1, 10/15)", "Pat Freiermuth (1yr@1), Joe Mixon
// (1yr@1)": who was cut, and on what terms
function readAdjustment(adjustment) {
    const description = String(adjustment.description || "");
    const groups = [...description.matchAll(/\(([^)]*)\)/g)].map((match) => match[1].split(",")[0].trim());
    const who = description.replace(/\s*\([^)]*\)/g, "").trim();
    const contracts = groups.map((terms) => terms.match(/^(\d+)\s*yrs?\s*@\s*\$?([\d.]+)/i));
    let terms = groups.join(", ");
    if (contracts.length && contracts.every(Boolean)) {
        const same = contracts.every((contract) => contract[1] === contracts[0][1] && contract[2] === contracts[0][2]);
        terms = same
            ? `${yearsText(Number(contracts[0][1]))} left at $${contracts[0][2]}${contracts.length > 1 ? " each" : ""}`
            : contracts.map((contract) => `${yearsText(Number(contract[1]))} at $${contract[2]}`).join(", ");
    }
    return {
        who,
        when: Number(adjustment.timestamp) ? dayText(Number(adjustment.timestamp)) : "",
        terms,
        amount: Number(adjustment.amount) || 0
    };
}

// a team's penalties this season: those MFL has charged, then cuts not charged yet
export function penaltiesOf(team, salaryAdjustments) {
    const charged = asArray(salaryAdjustments && salaryAdjustments.salaryAdjustment)
        .filter((adjustment) => adjustment.franchise_id === team.franchiseId)
        .map(readAdjustment);
    // a cut already charged is in MFL's adjustments, not owed again
    const pending = (team.pendingDroppedPlayers || []).filter((player) => player.capPenalty > 0 && !player.penaltyCharged)
        .map((player) => ({who: player.fullName, when: "", terms: `${yearsText(player.years)} left at ${money(player.salary)} · not yet charged`, amount: player.capPenalty}));
    return charged.concat(pending);
}

// Cap used this season (salaries and penalties), then each later season's contracts still running:
// a player with `years` left counts in this season and the next years − 1
export function usedBySeason(team, rosteredPlayers, season) {
    const players = rosteredPlayers.filter((player) => player.franchise === team);
    return Array.from({length: SEASONS_SHOWN}, (_, k) => {
        const used = k === 0 ? team.capTotal : players.filter((player) => player.years > k).reduce((sum, player) => sum + player.salary, 0);
        const rounded = cents(used);
        return {season: season + k, used: rounded, tight: SALARY_CAP - rounded < CAP_TIGHT};
    });
}

// the roster by position, highest salary first; each player's cut penalty and cap used after a cut
export function rosterGroups(team, rosteredPlayers, {byes, points}) {
    const players = rosteredPlayers.filter((player) => player.franchise === team).map((player) => ({
        id: player.playerId,
        name: player.fullName,
        position: player.nflPosition,
        nfl: player.team,
        bye: byes.get(player.team) || "",
        points: pointsOf(points, player.playerId),
        salary: player.salary,
        years: player.years,
        rfa: Boolean(player.rfa), lengthDue: Boolean(player.lengthDue),
        ir: player.status === "INJURED_RESERVE",
        nflIr: /^IR/.test(player.injuryStatus || ""),
        cutPenalty: player.capPenalty,
        capAfterCut: cents(team.capTotal - player.salary + player.capPenalty)
    }));
    const groups = new Map();
    for (const player of players.sort((a, b) => positionOrder(a.position) - positionOrder(b.position) || b.salary - a.salary || b.years - a.years || a.name.localeCompare(b.name))) {
        if (!groups.has(player.position)) {
            groups.set(player.position, []);
        }
        groups.get(player.position).push(player);
    }
    return [...groups].map(([position, list]) => ({
        position,
        players: list,
        salary: cents(list.reduce((sum, player) => sum + player.salary, 0))
    }));
}

// Picks by year from `futureDraftPicks`: each team's held picks (its own and others'), and its own
// traded away. `numbers` maps an original owner to its place in next year's order, when decided.
// Null, not known, when the export couldn't be had (or MFL changed it: rosters.js).
export function picksOf(teamId, futureDraftPicks, {names, numbers = new Map(), nextYear}) {
    if (!futureDraftPicks) {
        return null;
    }
    const held = asArray(futureDraftPicks && futureDraftPicks.franchise).flatMap((team) =>
        asArray(team.futureDraftPick).map((pick) => ({holder: team.id, year: Number(pick.year), round: Number(pick.round), original: pick.originalPickFor})));
    const years = [...new Set(held.map((pick) => pick.year))].sort((a, b) => a - b);
    // every team holds a pick in each round MFL has, so the draft's rounds are the picks' own
    const rounds = Math.max(0, ...held.map((pick) => pick.round));
    return years.map((year) => {
        const rows = [];
        for (let round = 1; round <= rounds; round++) {
            const inRound = held.filter((pick) => pick.year === year && pick.round === round);
            const own = inRound.find((pick) => pick.original === teamId);
            const number = (original) => (year === nextYear && numbers.has(original) ? `${round}.${String(numbers.get(original)).padStart(2, "0")}` : "");
            if (own && own.holder !== teamId) {
                rows.push({round, number: "", note: `Traded to ${names.get(own.holder) || own.holder}`, traded: true});
            } else if (own) {
                rows.push({round, number: number(teamId), note: "", traded: false});
            }
            inRound.filter((pick) => pick.holder === teamId && pick.original !== teamId)
                .forEach((pick) => rows.push({round, number: number(pick.original), note: `from ${names.get(pick.original) || pick.original}`, traded: false}));
        }
        return {year, rows};
    });
}

// "8 · 3 1sts", "4 · no 1st": next year's picks held; "—" when they're not known
export function picksSummary(teamId, futureDraftPicks, year) {
    if (!futureDraftPicks) {
        return "—";
    }
    const mine = asArray(futureDraftPicks && futureDraftPicks.franchise).filter((team) => team.id === teamId)
        .flatMap((team) => asArray(team.futureDraftPick)).filter((pick) => Number(pick.year) === year);
    const firsts = mine.filter((pick) => Number(pick.round) === 1).length;
    return `${mine.length}${firsts === 1 ? "" : firsts === 0 ? " · no 1st" : ` · ${firsts} 1sts`}`;
}

// every team's sheet, least cap used first
// `board`: the coming draft's, before it's held; its picks are then the ones counted
export function teamSheets(league, {salaryAdjustments, futureDraftPicks, byes, points, season, names, board = null}) {
    return [...league.franchises.values()].map((team) => {
        const penalties = penaltiesOf(team, salaryAdjustments);
        const penaltyTotal = cents(penalties.reduce((sum, penalty) => sum + penalty.amount, 0));
        return {
            id: team.franchiseId,
            name: names.get(team.franchiseId) || team.teamName,
            capUsed: team.capTotal,
            salaries: cents(team.capTotal - penaltyTotal),
            penaltyTotal,
            tight: SALARY_CAP - team.capTotal < CAP_TIGHT,
            active: team.numPlayers,
            ir: team.irPlayers.length,
            seasons: usedBySeason(team, league.rosteredPlayers, season),
            groups: rosterGroups(team, league.rosteredPlayers, {byes, points}),
            penalties,
            picksYear: board ? season : season + 1,
            picksLine: board ? boardSummary(team.franchiseId, board) : picksSummary(team.franchiseId, futureDraftPicks, season + 1)
        };
    }).sort((a, b) => a.capUsed - b.capUsed || a.name.localeCompare(b.name));
}

// ---- Players ----

// Every rostered player and every free agent on an NFL team at one of the league's `positions`
// (lib/rules.js lineupPositions). `offseason`: before week 1, when the expiring contracts are
// restricted free agents (0 years left, still on the roster).
export function playerPool(league, {freeAgents, points, projections, byes, names, offseason, positions}) {
    const rostered = league.rosteredPlayers.map((player) => {
        const rfa = offseason && Boolean(player.rfa);
        return {
            id: player.playerId, name: player.fullName, position: player.nflPosition, nfl: player.team,
            bye: byes.get(player.team) || "", points: pointsOf(points, player.playerId),
            projected: projections.has(player.playerId) ? projections.get(player.playerId) : null,
            salary: rfa ? null : player.salary, years: rfa ? null : player.years, rfa, lengthDue: Boolean(player.lengthDue), fa: false, rookie: Boolean(player.rookie),
            owner: player.franchise.franchiseId, ownerName: names.get(player.franchise.franchiseId) || player.franchise.teamName
        };
    });
    const onRoster = new Set(rostered.map((player) => player.id));
    const free = asArray(freeAgents && freeAgents.leagueUnit && freeAgents.leagueUnit.player)
        .map((entry) => league.players.get(entry.id))
        .filter((player) => player && !onRoster.has(player.playerId) && player.team && !/^FA/.test(player.team) && positions.includes(player.nflPosition))
        .map((player) => ({
            id: player.playerId, name: player.fullName, position: player.nflPosition, nfl: player.team,
            bye: byes.get(player.team) || "", points: pointsOf(points, player.playerId),
            projected: projections.has(player.playerId) ? projections.get(player.playerId) : null,
            salary: null, years: null, rfa: false, fa: true, rookie: Boolean(player.rookie), owner: null, ownerName: "Free agent"
        }));
    return rostered.concat(free);
}

// The chips: position, years left and owner rows, each a set (empty = All). In the offseason the
// years row has FA (no contract: RFAs and UFAs), and the owner row says which. `watched` and
// `rookies` narrow whatever else is chosen.
export function filterPlayers(pool, {positions = [], years = [], owners = [], text = "", viewer = null, watched = null, rookies = false}) {
    const term = text.trim().toLowerCase();
    return pool.filter((player) => {
        if (watched && !watched.has(player.id)) {
            return false;
        }
        if (rookies && !player.rookie) {
            return false;
        }
        if (positions.length && !positions.includes(player.position)) {
            return false;
        }
        if (years.length) {
            const key = player.fa || player.rfa ? "FA" : String(player.years);
            if (!years.includes(key)) {
                return false;
            }
        }
        if (owners.length) {
            const owner = player.fa ? "Free agents" : player.owner === viewer ? "Mine" : "Other teams";
            if (!owners.includes(owner)) {
                return false;
            }
        }
        return !term || player.name.toLowerCase().includes(term);
    });
}

const SORTS = {
    name: (a, b) => a.name.localeCompare(b.name),
    points: (a, b) => a.points - b.points,
    projected: (a, b) => (a.projected === null ? -1 : a.projected) - (b.projected === null ? -1 : b.projected),
    salary: (a, b) => (a.salary === null ? -1 : a.salary) - (b.salary === null ? -1 : b.salary),
    years: (a, b) => (a.years === null ? -1 : a.years) - (b.years === null ? -1 : b.years),
    redraft: (a, b) => (a.redraft === null ? -1 : a.redraft) - (b.redraft === null ? -1 : b.redraft),
    dynasty: (a, b) => (a.dynasty === null ? -1 : a.dynasty) - (b.dynasty === null ? -1 : b.dynasty)
};
// names read A–Z first; the numbers highest first, but for a Stats figure where fewer is better
export const FIRST_DIRECTION = {name: 1, points: -1, projected: -1, salary: -1, years: -1, redraft: -1, dynasty: -1, ...STATS_DIRECTION};
// the sorts that need the players' values
export const VALUE_SORTS = ["redraft", "dynasty"];

// the pool with each player's redraft and dynasty values (ui/nfl-values-model.js readValues), null
// for one FantasyCalc doesn't value
export function withValues(pool, values) {
    return pool.map((player) => {
        const value = values.players.get(player.id);
        return {...player, redraft: value ? value.redraft : null, dynasty: value ? value.dynasty : null};
    });
}

// the pool with each player's Stats figures (ui/nfl-usage-model.js seasonFigures): `figuresOf` the
// player's, or null for one the hub hasn't
export function withStats(pool, figuresOf) {
    return pool.map((player) => ({...player, stats: figuresOf(player)}));
}

// a figure not known (NaN), or a value FantasyCalc doesn't give, goes last either way; so does a Stats
// figure he hasn't, and after those he has, one he's under the minimum for
export function sortPlayers(list, key, direction = FIRST_DIRECTION[key]) {
    if (!SORTS[key] && Object.prototype.hasOwnProperty.call(STATS_DIRECTION, key)) {
        const figure = (player) => (player.stats ? player.stats.figures[key] : null);
        const known = (value) => value !== null && value !== undefined && !Number.isNaN(value);
        const rank = (player) => (!known(figure(player)) ? 2 : player.stats.below.has(key) ? 1 : 0);
        return list.slice().sort((a, b) => rank(a) - rank(b) || (rank(a) < 2 ? direction * (figure(a) - figure(b)) : 0) || SORTS.name(a, b));
    }
    const field = SORTS[key] ? key : "points";
    const unknown = (player) => Number(Number.isNaN(player[field]) || (VALUE_SORTS.includes(field) && player[field] === null));
    return list.slice().sort((a, b) => unknown(a) - unknown(b) || direction * SORTS[field](a, b) || SORTS.name(a, b));
}

// ---- Draft ----

// `baselines` throughout: each position's first-pick salary (rules.js rookieBaselines)

// what the scale pays at an overall pick, by position (POSITIONS' order)
export const scaleAt = (pick, baselines) => POSITIONS.map((position) => rookieSalary(baselines[position.code], pick));

// the picks the scale table shows: through the first that pays $1 at every position
export function scalePicks(baselines) {
    let last = 1;
    while (last < 100 && !scaleAt(last, baselines).every((value) => value === 1)) {
        last += 1;
    }
    return Array.from({length: last}, (_, i) => i + 1);
}

export function scaleText(pick, baselines) {
    const values = scaleAt(pick, baselines);
    return values.every((value) => value === 1) ? "$1 at every position" : POSITIONS.map((position, i) => `${position.code} $${values[i]}`).join(" · ");
}

// "$1–8": the lowest and highest the scale pays at an overall pick
export function scaleRange(pick, baselines) {
    const values = scaleAt(pick, baselines);
    const low = Math.min(...values);
    const high = Math.max(...values);
    return low === high ? `$${low}` : `$${low}–${high}`;
}

// "week 12 loss doesn't count", "weeks 6 and 12 losses don't count"
export function notCountedText(weeks) {
    const list = weeks.length > 1 ? `${weeks.slice(0, -1).join(", ")} and ${weeks[weeks.length - 1]}` : `${weeks[0]}`;
    return weeks.length > 1 ? `weeks ${list} losses don't count` : `week ${list} loss doesn't count`;
}

// Next year's order (settings.draftOrder), worst to first: the teams out of the playoffs, worst first
// by the standings order ("standingsThenPlayoffFinish") or by all-play ("allPlayThenPlayoffFinish",
// ties as the seeds' (playoffs.allPlayTiesBy), reversed: by points, one still tied a coin flip); then the playoff teams, numbered once
// their finish is known. `picture` is League's playoffPicture; `finish` the playoff teams' final
// order, worst first, when known (playoffFinish). `notCounted`: team id → the weeks whose loss doesn't
// count (lib/tanking.js): by the standings, each team out with one moves later, past the teams after
// it that its winning percentage without them, then points, put it above; the others keep the
// standings' order.
export function draftOrder(picture, {finish = null, futureDraftPicks = null, names, nextYear, by = settings.draftOrder, notCounted = new Map()}) {
    const inOrder = finish || picture.seeds.slice().reverse().map((seed) => seed.team.id);
    const allPlay = by === "allPlayThenPlayoffFinish";
    const dropped = (team) => (allPlay ? [] : notCounted.get(team.id) || []);
    const counted = (team) => ({...team.h2h, l: Math.max(0, team.h2h.l - dropped(team).length)});
    // the teams not in the finish, which may not be the picture's seeds: a league's own playoff
    // matchups (lib/rounds.js) are the record. A tie all-play can't break is the standings' until the
    // coin is flipped. Only a loss off a team out re-sorts them: a playoff team's picks go by its finish.
    const teamsOut = picture.seeds.map((seed) => seed.team).concat(picture.hunt.map((entry) => entry.team))
        .filter((team) => !inOrder.includes(team.id));
    const byStandings = teamsOut.sort((a, b) => (allPlay ? byAllPlay(b, a) : 0) || b.order - a.order);
    // worse first: the lower percentage, then fewer regular season points (allPlayRecords'; MFL's
    // keep counting through the playoffs), then the standings
    const points = (team) => (Number.isFinite(team.allPlay && team.allPlay.points) ? team.allPlay.points : team.pf || 0);
    const worse = (a, b) => pct(counted(a)) - pct(counted(b)) || points(a) - points(b) || b.order - a.order;
    // a loss off only ever moves a team later: to before the first team after it that's better. The
    // best placed moves first, so each team after one has its place already.
    const out = byStandings.slice();
    for (const team of byStandings.filter((entry) => dropped(entry).length).reverse()) {
        const from = out.indexOf(team);
        out.splice(from, 1);
        const at = out.findIndex((other, i) => i >= from && worse(team, other) < 0);
        out.splice(at < 0 ? out.length : at, 0, team);
    }
    // with ties by points, a tie still left; by the standings, they break it
    const coinFlip = (team) => allPlay && settings.playoffs.allPlayTiesBy === "points" && out.some((other) => other !== team && byAllPlay(team, other) === 0);
    // null, not known, without the picks
    const traded = (teamId) => futureDraftPicks && asArray(futureDraftPicks.franchise).flatMap((team) =>
        asArray(team.futureDraftPick).filter((pick) => Number(pick.year) === nextYear && pick.originalPickFor === teamId && team.id !== teamId)
            .map((pick) => `Round ${pick.round} → ${names.get(team.id) || team.id}`));
    const rows = [
        ...out.map((team, i) => ({
            pick: i + 1, id: team.id, name: team.name, traded: traded(team.id),
            why: allPlay ? `${recordText(team.allPlay)} all-play${coinFlip(team) ? " · tied: coin flip" : ""}`
                : `${team.h2h.w}-${team.h2h.l}-${team.h2h.t}${dropped(team).length ? ` · ${notCountedText(dropped(team))}` : ""}`
        })),
        ...inOrder.map((id, i) => {
            const seed = picture.seeds.find((entry) => entry.team.id === id);
            return {pick: finish ? out.length + i + 1 : null, id, name: names.get(id) || (seed && seed.team.name) || id, why: seed ? `Seed ${seed.seed}` : "", traded: traded(id)};
        })
    ];
    return rows;
}

// the original owner → pick number, for picks already decided
export const pickNumbers = (order) => new Map(order.filter((row) => row.pick).map((row) => [row.id, row.pick]));

// Playoff teams worst to best once every game is played: each round's losers in turn (lower seed
// first), those in the 3rd place game, if the league has one, by its result; then the runner-up and
// the champion. `brackets`: the championship's, and the 3rd place game's. Null until then.
export function playoffFinish(brackets, {completedWeek = Infinity, thirdPlaceGame = settings.playoffs.thirdPlaceGame} = {}) {
    const [championship, third] = brackets;
    const rounds = asArray(championship && championship.playoffRound);
    const games = (round) => asArray(round && round.playoffGame);
    // points MFL left out (null: ui/checked.js lenient) aren't a result
    const known = (side) => side.points !== undefined && side.points !== null;
    const decided = (game) => game && game.home && game.away && known(game.home) && known(game.away);
    const loser = (game) => (Number(game.home.points) >= Number(game.away.points) ? game.away : game.home);
    const winner = (game) => (loser(game) === game.home ? game.away : game.home);
    const final = games(rounds[rounds.length - 1])[0];
    const thirdGame = thirdPlaceGame ? games(asArray(third && third.playoffRound)[0])[0] : null;
    const earlier = rounds.slice(0, -1).map(games);
    // MFL may show points while a game is on: only a finished week counts
    const lastWeek = Number((rounds[rounds.length - 1] || {}).week) || 0;
    if (completedWeek < lastWeek || !earlier.every((round) => round.every(decided)) || !decided(final) || (thirdPlaceGame && !decided(thirdGame))) {
        return null;
    }
    const inThird = new Set(thirdGame ? [thirdGame.home.franchise_id, thirdGame.away.franchise_id] : []);
    const losers = earlier.flatMap((round) => round.map(loser).filter((side) => !inThird.has(side.franchise_id))
        .sort((a, b) => Number(b.seed || 0) - Number(a.seed || 0)).map((side) => side.franchise_id));
    const thirdPlaces = thirdGame ? [loser(thirdGame).franchise_id, winner(thirdGame).franchise_id] : [];
    return [...losers, ...thirdPlaces, loser(final).franchise_id, winner(final).franchise_id];
}

// This site's draft from `draftResults`: rounds of picks, each with its team (and the original
// owner if traded), the player once picked, and his salary today ("—" once released)
export function draftBoard(draftResults, {names, players, salaries}) {
    const picks = asArray(draftResults && draftResults.draftUnit).flatMap((unit) => asArray(unit.draftPick));
    // MFL notes a traded pick in its comment ("Pick traded from …"), with the team's name then. Every
    // round keeps one order, so a slot's original owner is whoever holds it untraded in some round.
    const tradedNote = (pick) => (String(pick.comments || "").match(/Pick traded from (.+?)\.(?:\s|$)/) || [])[1] || "";
    const originals = new Map();
    picks.filter((pick) => !tradedNote(pick)).forEach((pick) => originals.set(pick.pick, pick.franchise));
    const fromOf = (pick) => {
        const original = originals.get(pick.pick);
        if (original) {
            return original === pick.franchise ? "" : names.get(original) || original;
        }
        return tradedNote(pick);
    };
    const rounds = new Map();
    picks.forEach((pick, index) => {
        const round = Number(pick.round);
        if (!rounds.has(round)) {
            rounds.set(round, []);
        }
        const player = pick.player ? players.get(pick.player) : null;
        rounds.get(round).push({
            overall: index + 1,
            number: `${round}.${pick.pick}`,
            team: pick.franchise,
            teamName: names.get(pick.franchise) || pick.franchise,
            original: originals.get(pick.pick) || null,
            from: fromOf(pick),
            player: player ? {id: player.playerId, name: player.fullName, position: player.nflPosition} : null,
            salary: player && salaries.has(player.playerId) ? salaries.get(player.playerId) : null
        });
    });
    return [...rounds].sort((a, b) => a[0] - b[0]).map(([round, list]) => ({round, picks: list}));
}

// Before the draft, a team's picks in it from the board, as picksOf writes a year: those it holds
// numbered ("1.09", "from …"), its own traded away greyed
export function boardPicksOf(teamId, board, year) {
    const rows = [];
    for (const round of board) {
        for (const pick of round.picks) {
            if (pick.team === teamId) {
                rows.push({round: round.round, number: pick.number, note: pick.from ? `from ${pick.from}` : "", traded: false});
            } else if (pick.original === teamId) {
                rows.push({round: round.round, number: "", note: `Traded to ${pick.teamName}`, traded: true});
            }
        }
    }
    return {year, rows};
}

// "7 · 2 1sts", "4 · no 1st": a team's picks in the coming draft, from the board
export function boardSummary(teamId, board) {
    const mine = board.flatMap((round) => round.picks.filter((pick) => pick.team === teamId).map(() => round.round));
    const firsts = mine.filter((round) => round === 1).length;
    return `${mine.length}${firsts === 1 ? "" : firsts === 0 ? " · no 1st" : ` · ${firsts} 1sts`}`;
}

export const drafted = (board) => board.some((round) => round.picks.some((pick) => pick.player));

// Draft's download (ui/csv-model.js), a row a pick of `board` (draftBoard's). Before the draft, each
// pick's team, the team it came from and what the scale pays there (`baselines`: rules.js
// rookieBaselines; null, not known); after it, who was taken and their salary now
export function draftCsv(board, {before, baselines}) {
    const picks = board.flatMap((round) => round.picks.map((pick) => ({round: round.round, pick})));
    if (before && !drafted(board)) {
        return csvText([["Round", "Pick", "Overall", "Team", "From", "Salary low", "Salary high"],
            ...picks.map(({round, pick}) => {
                const values = baselines ? scaleAt(pick.overall, baselines) : [];
                return [round, pick.number, pick.overall, asText(pick.teamName), asText(pick.from),
                    values.length ? Math.min(...values) : "", values.length ? Math.max(...values) : ""];
            })]);
    }
    return csvText([["Round", "Pick", "Overall", "Team", "Player", "Position", "Salary"],
        ...picks.map(({round, pick}) => [round, pick.number, pick.overall, asText(pick.teamName),
            pick.player ? asText(pick.player.name) : "", pick.player ? asText(pick.player.position) : "", plain(pick.salary)])]);
}
