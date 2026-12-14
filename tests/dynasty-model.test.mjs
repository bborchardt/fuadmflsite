// League › Power's dynasty value (ui/dynasty-model.js): each team's players under contract, picks and
// uncommitted cap.

import {test} from "node:test";
import assert from "node:assert/strict";
import {CAP_SEASONS, ageOn, discount, dynastyRanking, seasonLeft} from "../site/v2/ui/dynasty-model.js";
import {readValues} from "../site/v2/ui/nfl-values-model.js";
import {SALARY_CAP} from "../site/v2/lib/rules.js";
import {MAX_YEARS} from "../site/v2/lib/contract-years.js";
import {underSettings} from "./fixtures/settings.mjs";

const ASKED = "2026-12-05T08:10:00.000Z";
// born so as to be `age` when the values were asked for
const born = (age) => `${2026 - age}-01-15`;
const valuesOf = (players, picks = {}) => readValues({asked: ASKED, redraftAsked: ASKED, players, picks});
const POSITIONS = ["QB", "RB", "WR", "TE", "PK"];
const ranked = (values, {players, teams = [{id: "a", name: "A", capUsed: SALARY_CAP}, {id: "b", name: "B", capUsed: SALARY_CAP}], held = new Map(), share = 0}) =>
    dynastyRanking(values, {players, teams, held, positions: POSITIONS, share});
const part = (row, position) => (row.parts.find((each) => each.position === position) || {}).points;
const team = (rows, id) => rows.find((row) => row.id === id);

test("a QB or a player 24 or younger keeps most of his value next season, an RB 28 or older or anyone 31 or older least", () => {
    assert.equal(discount("QB", 36), 0.8);
    assert.equal(discount("WR", 24), 0.8);
    assert.equal(discount("WR", 25), 0.7);
    assert.equal(discount("RB", 27), 0.7);
    assert.equal(discount("RB", 28), 0.5);
    assert.equal(discount("TE", 30), 0.7);
    assert.equal(discount("TE", 31), 0.5);
    // an age not known: the middle
    assert.equal(discount("RB", null), 0.7);
    assert.equal(discount("QB", null), 0.8);
});

test("a player's age is his whole years on the day the values were asked for", () => {
    const asked = Date.parse(ASKED);
    assert.equal(ageOn("2000-12-05", asked), 26);
    assert.equal(ageOn("2000-12-06", asked), 25);
    assert.equal(ageOn(null, asked), null);
});

test("this season counts in full before week 1, then by the regular season's weeks left, none after it", () => {
    assert.equal(seasonLeft({before: true, completedWeek: 0, lastRegular: 14}), 1);
    assert.equal(seasonLeft({before: false, completedWeek: 7, lastRegular: 14}), 0.5);
    assert.equal(seasonLeft({before: false, completedWeek: 14, lastRegular: 14}), 0);
    assert.equal(seasonLeft({before: false, completedWeek: 17, lastRegular: 14}), 0);
});

test("a player counts for the share of his value his contract covers, by the seasons left after this one and this one's share", () => {
    const values = valuesOf({"1": {value: 1000, birthdate: born(26)}, "2": {value: 1000, birthdate: born(26)}});
    const players = [{id: "1", team: "a", position: "WR", years: 3, salary: 5}, {id: "2", team: "b", position: "WR", years: 1, salary: 5}];
    // after the regular season: a contract ending this season counts nothing, one with two seasons left 1 − 0.7²
    const after = ranked(values, {players, share: 0});
    assert.equal(part(team(after, "a"), "WR"), Math.round(1000 * (1 - 0.7 ** 2)));
    assert.equal(part(team(after, "b"), "WR"), 0);
    // halfway through: half a season more each
    const halfway = ranked(values, {players, share: 0.5});
    assert.equal(part(team(halfway, "a"), "WR"), Math.round(1000 * (1 - 0.7 ** 2.5)));
    assert.equal(part(team(halfway, "b"), "WR"), Math.round(1000 * (1 - 0.7 ** 0.5)));
});

test("a player's discount goes by his position and age, one with no birthdate the middle one", () => {
    const values = valuesOf({"1": {value: 1000, birthdate: born(29)}, "2": {value: 1000, birthdate: born(22)}, "3": {value: 1000}});
    const players = [{id: "1", team: "a", position: "RB", years: 2, salary: 5}, {id: "2", team: "a", position: "WR", years: 2, salary: 5}, {id: "3", team: "b", position: "TE", years: 2, salary: 5}];
    const rows = ranked(values, {players});
    assert.equal(part(team(rows, "a"), "RB"), 500);
    assert.equal(part(team(rows, "a"), "WR"), 200);
    assert.equal(part(team(rows, "b"), "TE"), 300);
});

test("only the picks MFL lists count, each at FantasyCalc's value for a young player's rookie deal", () => {
    const values = valuesOf({"1": {value: 1000}}, {"2027 1st (Early)": 5000, "2027 1st": 3000, "2028 2nd": 1000});
    const held = new Map([["a", [{year: 2027, round: 1, slot: 1}, {year: 2028, round: 2, slot: null}]], ["b", [{year: 2027, round: 1, slot: null}]]]);
    const teams = ["a", "b", "c"].map((id) => ({id, name: id, capUsed: SALARY_CAP}));
    const rows = dynastyRanking(values, {players: [{id: "1", team: "a", position: "WR", years: 2, salary: 5}], teams, held, positions: POSITIONS, share: 0});
    const share = 1 - 0.8 ** 5;
    // a's first by its third (Early, the first of three teams' slots), its second by round
    assert.equal(part(team(rows, "a"), "Picks"), Math.round((5000 + 1000) * share));
    assert.equal(part(team(rows, "b"), "Picks"), Math.round(3000 * share));
    assert.equal(part(team(rows, "c"), "Picks"), 0);
});

test("cap a team hasn't committed counts at what a dollar buys at the league's auction", () => {
    // the auction's rate: contracts over $10, each over its whole term, this season's included; a
    // $10 rookie deal doesn't set it
    const values = valuesOf({"1": {value: 1000, birthdate: born(26)}, "2": {value: 2000, birthdate: born(26)}, "3": {value: 3000, birthdate: born(22)}});
    const players = [
        {id: "1", team: "a", position: "WR", years: 2, salary: 20},
        {id: "2", team: "b", position: "WR", years: 1, salary: 40},
        {id: "3", team: "b", position: "WR", years: 3, salary: 10}
    ];
    const rate = (1000 * (1 - 0.7 ** 2) + 2000 * (1 - 0.7)) / (20 * 2 + 40 * 1);
    const teams = [{id: "a", name: "A", capUsed: 100}, {id: "b", name: "B", capUsed: 150}];
    const rows = dynastyRanking(values, {players, teams, held: new Map(), positions: POSITIONS, share: 0.5});
    // this season's share by the cap used (penalties included), then the salaries still signed in
    // each of the seasons after
    const expected = (capUsed, later) => rate * (0.5 * (SALARY_CAP - capUsed) + later.reduce((sum, committed) => sum + SALARY_CAP - committed, 0));
    assert.equal(CAP_SEASONS, 4);
    assert.equal(team(rows, "a").cap, Math.round(expected(100, [20, 0, 0, 0])));
    assert.equal(team(rows, "b").cap, Math.round(expected(150, [10, 10, 0, 0])));
    // the score is the parts and the cap together
    const a = team(rows, "a");
    assert.ok(Math.abs(a.total - (a.parts.reduce((sum, each) => sum + each.points, 0) + a.cap)) <= 1);
});

test("a position no player's value counts for, as FantasyCalc values no kicker, isn't a part; Picks always is", () => {
    const values = valuesOf({"1": {value: 1000}, "2": {value: 0}});
    const rows = ranked(values, {players: [{id: "1", team: "a", position: "QB", years: 2, salary: 5}, {id: "2", team: "b", position: "PK", years: 2, salary: 5}]});
    assert.deepEqual(rows[0].parts.map((each) => each.position), ["QB", "Picks"]);
});

test("teams are ranked by their score, best first", () => {
    const values = valuesOf({"1": {value: 1000}, "2": {value: 5000}});
    const rows = ranked(values, {players: [{id: "1", team: "a", position: "QB", years: 2, salary: 5}, {id: "2", team: "b", position: "QB", years: 2, salary: 5}]});
    assert.deepEqual(rows.map((row) => [row.id, row.name]), [["b", "B"], ["a", "A"]]);
    assert.ok(rows[0].total > rows[1].total);
});

test("a player whose length is still due counts as the longest contract he can be given; an RFA as none", () => {
    const values = valuesOf({"1": {value: 1000, birthdate: born(22)}, "2": {value: 1000, birthdate: born(22)}, "3": {value: 1000, birthdate: born(22)}});
    const players = [
        // a drafted rookie on draft day, and one already given the longest length
        {id: "1", team: "a", position: "WR", years: 0, lengthDue: true, salary: 8},
        {id: "2", team: "b", position: "WR", years: MAX_YEARS, salary: 8},
        // after the rollover, his contract over: $0.01, read as $0
        {id: "3", team: "b", position: "TE", years: 0, salary: 0}
    ];
    const teams = [{id: "a", name: "A", capUsed: 100}, {id: "b", name: "B", capUsed: 100}];
    const rows = dynastyRanking(values, {players, teams, held: new Map(), positions: POSITIONS, share: 1});
    assert.equal(MAX_YEARS, 5);
    assert.equal(part(team(rows, "a"), "WR"), Math.round(1000 * (1 - 0.8 ** MAX_YEARS)));
    assert.equal(part(team(rows, "a"), "WR"), part(team(rows, "b"), "WR"));
    assert.equal(part(team(rows, "b"), "TE"), undefined);
    // his salary is committed in every later season, as the signed one's is
    assert.equal(team(rows, "a").cap, team(rows, "b").cap);
});

test("an auction win whose length is still due sets the auction's rate over the longest term", () => {
    const values = valuesOf({"1": {value: 1000, birthdate: born(26)}, "2": {value: 1000, birthdate: born(26)}});
    const due = [{id: "1", team: "a", position: "WR", years: 0, lengthDue: true, salary: 30}, {id: "2", team: "b", position: "WR", years: 2, salary: 20}];
    const signed = [{...due[0], years: MAX_YEARS, lengthDue: false}, due[1]];
    assert.deepEqual(ranked(values, {players: due, share: 0.5}), ranked(values, {players: signed, share: 0.5}));
});

test("FUAD's numbers: cap counts in the 4 seasons after this one, and salaries over the rookie scale's dearest $10 set the auction's rate", () => {
    assert.equal(CAP_SEASONS, 4);
    const values = valuesOf({"1": {value: 1000, birthdate: born(26)}, "2": {value: 2000, birthdate: born(26)}});
    const teams = [{id: "a", name: "A", capUsed: 100}, {id: "b", name: "B", capUsed: 100}];
    const capOf = (salary) => team(dynastyRanking(values, {
        players: [{id: "1", team: "a", position: "WR", years: 2, salary: 20}, {id: "2", team: "b", position: "WR", years: 2, salary}],
        teams, held: new Map(), positions: POSITIONS, share: 0
    }), "a").cap;
    const rate = (dollars, worth) => worth / dollars;
    const later = (committed) => [committed, 0, 0, 0].reduce((sum, each) => sum + SALARY_CAP - each, 0);
    // $10 is a rookie deal's, left out; $11 an auction price
    assert.equal(capOf(10), Math.round(rate(40, 1000 * (1 - 0.7 ** 2)) * later(20)));
    assert.equal(capOf(11), Math.round(rate(40 + 22, 3000 * (1 - 0.7 ** 2)) * later(20)));
});

test("a league whose rookie scale goes by rank leaves out salaries up to its dearest first pick, from salaries as they stand", () => {
    // RB's first pick is the 2nd-highest RB salary, $25
    const out = underSettings({rookieScale: {firstPickFromRank: {QB: 3, RB: 2, WR: 3, TE: 3, PK: 3}}}, `
        const {dynastyRanking} = await import("./site/v2/ui/dynasty-model.js");
        const {readValues} = await import("./site/v2/ui/nfl-values-model.js");
        const values = readValues({asked: "${ASKED}", redraftAsked: "${ASKED}", players: {"1": {value: 1000}, "2": {value: 1000}, "3": {value: 1000}}, picks: {}});
        const teams = [{id: "a", name: "A", capUsed: 100}];
        const rate = (third) => dynastyRanking(values, {
            players: [{id: "1", team: "a", position: "RB", years: 1, salary: 40}, {id: "2", team: "a", position: "RB", years: 1, salary: 25}, {id: "3", team: "a", position: "WR", years: 1, salary: third}],
            teams, held: new Map(), positions: ["RB", "WR"], share: 0
        })[0].cap;
        out = {at: rate(25), over: rate(26)};
    `);
    // each a season of 1000 × 0.3; the $40 RB alone sets the rate, then with the $26 WR; cap counts in 4 later seasons
    const later = 4 * SALARY_CAP;
    assert.deepEqual(out, {at: Math.round(300 / 40 * later), over: Math.round(600 / 66 * later)});
});
