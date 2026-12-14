// League › Power's dynasty value (docs/design.md: NFL data): what each roster is worth under its
// contracts. A player counts for the share of his career's value his contract covers, a pick as a
// young player on a rookie deal, and the cap a team hasn't committed at what a dollar buys at the
// league's auction. No DOM or fetching.

import {pickValue} from "./nfl-values-model.js";
import {PICK_SEASONS} from "./team-values-model.js";
import {SEASONS_SHOWN} from "./rosters-model.js";
import {MAX_YEARS} from "../lib/contract-years.js";
import {ROOKIE_RANKED, SALARY_CAP, franchiseTopSalaries, rookieBaselines} from "../lib/rules.js";

// the seasons after this one whose uncommitted cap counts, as Teams shows each one's
export const CAP_SEASONS = SEASONS_SHOWN - 1;
const PICK_SHARE = 1 - 0.8 ** PICK_SEASONS;

// How much of a player's value is in his next season, the rest in those after: a QB's and a young
// player's last longest, an older RB's and anyone past 30's least. An age not known is the middle.
export function discount(position, age) {
    if (position === "QB" || (age !== null && age <= 24)) {
        return 0.8;
    }
    if (age !== null && ((position === "RB" && age >= 28) || age >= 31)) {
        return 0.5;
    }
    return 0.7;
}

// whole years old on `at` (ms), from a "YYYY-MM-DD" birthdate; null without one
export function ageOn(birthdate, at) {
    if (!birthdate) {
        return null;
    }
    const [year, month, day] = birthdate.split("-").map(Number);
    const on = new Date(at);
    const before = on.getUTCMonth() + 1 < month || (on.getUTCMonth() + 1 === month && on.getUTCDate() < day);
    return on.getUTCFullYear() - year - (before ? 1 : 0);
}

// the share of this season still to play: all of it before week 1, then by regular season weeks left
export const seasonLeft = ({before, completedWeek, lastRegular}) => (before ? 1 : Math.min(1, Math.max(0, (lastRegular - completedWeek) / lastRegular)));

// The most a rookie deal pays, the first pick at the scale's dearest position: salaries over it are
// auction prices. A scale by rank goes by salaries as they stand, as Rosters › Draft's does before
// the trade deadline's snapshot.
function rookieTop(players) {
    const top = ROOKIE_RANKED ? franchiseTopSalaries(players.map((player) => ({nflPosition: player.position, salary: player.salary}))) : null;
    return Math.max(...Object.values(rookieBaselines(top)));
}

// A player's contract seasons, this one counted. One whose length is still due (a drafted rookie,
// an add's hour) counts the longest he can be given; an RFA has none.
const seasonsOf = (player) => (player.lengthDue ? MAX_YEARS : Number.isFinite(player.years) ? Math.max(0, player.years) : 0);

// Each team's dynasty value, best first: [{id, name, parts: [{position, points}], cap, total}], parts
// the league's lineup `positions` FantasyCalc values (any with none across the league left out),
// then Picks. `players`: the rostered players, {id, team, position, years (this season counted),
// lengthDue, salary}; `teams`: [{id, name, capUsed}], capUsed this season's, penalties included; `held`:
// heldPicks's, the picks MFL lists; `share`: seasonLeft's.
export function dynastyRanking(values, {players: rostered, teams, held, positions, share}) {
    const players = rostered.map((player) => ({...player, years: seasonsOf(player)}));
    const counted = players.filter((player) => positions.includes(player.position) && values.players.has(player.id)).map((player) => {
        const {dynasty, birthdate} = values.players.get(player.id);
        const d = discount(player.position, ageOn(birthdate, values.asked));
        return {...player, worth: player.years ? dynasty * (1 - d ** (player.years - 1 + share)) : 0, whole: dynasty * (1 - d ** player.years)};
    });
    // what a dollar of salary buys for a season, as the league's auction prices players: their
    // contracts' worth over their whole terms, this season's included, over their salaries' total
    const auctionOver = rookieTop(players);
    const bought = counted.filter((player) => player.salary > auctionOver && player.years > 0);
    const dollars = bought.reduce((sum, player) => sum + player.salary * player.years, 0);
    const rate = dollars ? bought.reduce((sum, player) => sum + player.whole, 0) / dollars : 0;
    const sum = (list, value) => list.reduce((total, each) => total + value(each), 0);
    const shown = positions.filter((position) => sum(counted.filter((player) => player.position === position), (player) => player.worth) > 0);
    const rows = teams.map((team) => {
        const own = counted.filter((player) => player.team === team.id);
        const signed = players.filter((player) => player.team === team.id);
        const parts = shown.map((position) => ({position, points: sum(own.filter((player) => player.position === position), (player) => player.worth)}));
        parts.push({position: "Picks", points: PICK_SHARE * sum(held.get(team.id) || [], (pick) => pickValue(values.picks, {...pick, teams: teams.length}) || 0)});
        const space = (k) => SALARY_CAP - (k === 0 ? team.capUsed : sum(signed.filter((player) => player.years > k), (player) => player.salary));
        const cap = rate * Array.from({length: CAP_SEASONS + 1}, (_, k) => (k === 0 ? share : 1) * space(k)).reduce((a, b) => a + b, 0);
        const total = sum(parts, (part) => part.points) + cap;
        return {id: team.id, name: team.name, parts: parts.map((part) => ({position: part.position, points: Math.round(part.points)})), cap: Math.round(cap), total: Math.round(total)};
    });
    return rows.sort((a, b) => b.total - a.total);
}
