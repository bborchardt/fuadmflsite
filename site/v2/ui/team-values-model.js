// Each team's value by season, in cap dollars, from the players' trade values (ui/nfl-values.js):
// Rosters › Teams and a team's page show it beside the cap used (docs/design.md: NFL data). No DOM
// or fetching.
//
// This season counts each rostered player's redraft value, later seasons the dynasty values of those
// still signed then, and the picks. Each kind is priced so that the league's rostered players are
// worth every team's cap between them: one price for redraft, one for dynasty, set from the players
// alone, as today's full rosters stand for what a full league is worth.

import {ordinal} from "../lib/payouts.js";
import {SALARY_CAP} from "../lib/rules.js";

// a pick counts as a player signed this many seasons from its draft, the draft's own included
export const PICK_SEASONS = 5;

// The name FantasyCalc gives a pick: "2027 1st (Early)" by its slot, a third of the draft each, where
// it values the draft so; "2027 1st" otherwise. A draft it doesn't value the round in yet takes the
// latest one that it does. Null: none (it values only the first few rounds).
export function pickValue(picks, {year, round, slot = null, teams}) {
    const suffix = ` ${ordinal(round)}`;
    const years = [...picks.keys()].filter((name) => name.slice(4).startsWith(suffix)).map((name) => Number(name.slice(0, 4))).filter((known) => known <= year);
    if (!years.length) {
        return null;
    }
    const name = `${Math.max(...years)}${suffix}`;
    const third = slot && teams ? (slot <= teams / 3 ? "Early" : slot > teams * 2 / 3 ? "Late" : "Mid") : null;
    const named = third && picks.has(`${name} (${third})`) ? `${name} (${third})` : name;
    return picks.has(named) ? picks.get(named) : null;
}

// The picks each team holds for the drafts that count in the seasons shown: Map(teamId → [{year,
// round, slot}]). `board`: the coming draft's (rosters-model.js draftBoard) before it's held;
// `futureDraftPicks` MFL's export; `numbers` the next draft's slots by original owner, once the
// order is known (rosters-model.js pickNumbers). A draft MFL doesn't list yet is taken as every
// team holding its own picks.
export function heldPicks({board = null, futureDraftPicks, numbers = new Map(), season, seasons, teamIds}) {
    const held = new Map(teamIds.map((id) => [id, []]));
    const add = (teamId, pick) => held.has(teamId) && held.get(teamId).push(pick);
    for (const round of board || []) {
        for (const pick of round.picks) {
            add(pick.team, {year: season, round: round.round, slot: Number(String(pick.number).split(".")[1]) || null});
        }
    }
    const listed = [].concat((futureDraftPicks && futureDraftPicks.franchise) || []).flatMap((team) =>
        [].concat(team.futureDraftPick || []).map((pick) => ({holder: team.id, year: Number(pick.year), round: Number(pick.round), original: pick.originalPickFor})));
    // MFL may still list this year's picks once they're the board's, or drafted
    listed.filter((pick) => pick.year > season).forEach((pick) => add(pick.holder, {
        year: pick.year, round: pick.round, slot: pick.year === season + 1 && numbers.has(pick.original) ? numbers.get(pick.original) : null
    }));
    const rounds = Math.max(0, ...listed.map((pick) => pick.round), ...(board || []).map((round) => round.round));
    const years = new Set(listed.map((pick) => pick.year));
    for (let year = season + 1; year < season + seasons; year++) {
        if (!years.has(year)) {
            teamIds.forEach((id) => {
                for (let round = 1; round <= rounds; round++) {
                    add(id, {year, round, slot: null});
                }
            });
        }
    }
    return held;
}

// Map(teamId → [dollars, a season each from `season`]) for `seasons` seasons. `players`: the rostered
// players, {id, team, years} (years: seasons signed, this one included; this season counts each
// rostered player whatever his); `held` heldPicks's.
export function teamValues(values, {players, held, season, seasons}) {
    const teams = held.size;
    const worth = (player, kind) => {
        const value = values.players.get(player.id);
        return (value && value[kind]) || 0;
    };
    // every rostered player, one whose contract's length isn't set yet (a rookie on draft day) too
    const total = (kind) => players.reduce((sum, player) => sum + worth(player, kind), 0);
    const [redraft, dynasty] = [total("redraft"), total("dynasty")];
    const price = {redraft: redraft ? SALARY_CAP * teams / redraft : 0, dynasty: dynasty ? SALARY_CAP * teams / dynasty : 0};
    const out = new Map();
    for (const [teamId, picks] of held) {
        const own = players.filter((player) => player.team === teamId);
        out.set(teamId, Array.from({length: seasons}, (_, k) => {
            if (k === 0) {
                return Math.round(own.reduce((sum, player) => sum + worth(player, "redraft"), 0) * price.redraft);
            }
            const year = season + k;
            const fromPlayers = own.filter((player) => player.years > k).reduce((sum, player) => sum + worth(player, "dynasty"), 0);
            const fromPicks = picks.filter((pick) => pick.year <= year && year < pick.year + PICK_SEASONS)
                .reduce((sum, pick) => sum + (pickValue(values.picks, {...pick, teams}) || 0), 0);
            return Math.round((fromPlayers + fromPicks) * price.dynasty);
        }));
    }
    return out;
}
