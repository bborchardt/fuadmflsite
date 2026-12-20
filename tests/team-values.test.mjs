// Each team's value by season, in cap dollars (ui/team-values-model.js), and how Rosters › Teams and a
// team's page show it with the players' and picks' own values.

import {test} from "node:test";
import assert from "node:assert/strict";
import {NO_WORTH, heldPicks, keptWorth, teamValues, worthToKeep} from "../site/v2/ui/team-values-model.js";
import {pickValue, readValues} from "../site/v2/ui/nfl-values-model.js";
import {capPanel, picksPanels, rosterTable, teamsMarkup} from "../site/v2/ui/rosters-view.js";
import {SALARY_CAP} from "../site/v2/lib/rules.js";

const PICKS = {"2027 1st (Early)": 5000, "2027 1st (Mid)": 3400, "2027 1st (Late)": 2600, "2027 1st": 2900, "2027 2nd": 1600, "2028 1st": 2300, "2029 1st": 2000};

// two teams' players: a's star signed three seasons, b's two players one season each
const values = readValues({
    asked: "2026-12-05T08:10:00.000Z", redraftAsked: "2026-12-05T08:10:00.000Z",
    players: {
        "1": {value: 6000, trend: 0, redraft: 6000, redraftTrend: 0},
        "2": {value: 3000, trend: 0, redraft: 0, redraftTrend: null},
        "3": {value: 3000, trend: 0, redraft: 6000, redraftTrend: 0}
    },
    picks: PICKS
});
const players = [{id: "1", team: "a", years: 3}, {id: "2", team: "b", years: 1}, {id: "3", team: "b", years: 1}, {id: "9", team: "b", years: 0}];

test("a pick's value is by its third of the draft where FantasyCalc values one so, a later draft its latest's", () => {
    const picks = new Map(Object.entries(PICKS));
    assert.equal(pickValue(picks, {year: 2027, round: 1, slot: 3, teams: 10}), 5000);
    assert.equal(pickValue(picks, {year: 2027, round: 1, slot: 4, teams: 10}), 3400);
    assert.equal(pickValue(picks, {year: 2027, round: 1, slot: 8, teams: 10}), 2600);
    // no slot yet, or a draft valued only by round
    assert.equal(pickValue(picks, {year: 2027, round: 1, teams: 10}), 2900);
    assert.equal(pickValue(picks, {year: 2027, round: 2, slot: 1, teams: 10}), 1600);
    // 2030 isn't valued: 2029's stands in
    assert.equal(pickValue(picks, {year: 2030, round: 1, teams: 10}), 2000);
    // a round it doesn't value, and a draft before any it does
    assert.equal(pickValue(picks, {year: 2027, round: 5, teams: 10}), null);
    assert.equal(pickValue(picks, {year: 2025, round: 1, teams: 10}), null);
    // a round valued only in an earlier draft: that draft's
    assert.equal(pickValue(new Map([["2027 3rd", 900], ["2029 1st", 2000]]), {year: 2029, round: 3, teams: 10}), 900);
    // a third valued at nothing is nothing, not the round's
    assert.equal(pickValue(new Map([["2027 4th (Late)", 0], ["2027 4th", 844]]), {year: 2027, round: 4, slot: 9, teams: 10}), 0);
});

test("the picks held: MFL's, the next draft's by slot, and a draft it doesn't list yet each team's own", () => {
    const futureDraftPicks = {franchise: [
        {id: "a", futureDraftPick: [{year: "2027", round: "1", originalPickFor: "b"}, {year: "2028", round: "1", originalPickFor: "a"}]},
        {id: "b", futureDraftPick: [{year: "2027", round: "1", originalPickFor: "a"}, {year: "2028", round: "1", originalPickFor: "b"}, {year: "2026", round: "1", originalPickFor: "b"}]}
    ]};
    const held = heldPicks({futureDraftPicks, numbers: new Map([["a", 2], ["b", 1]]), season: 2026, seasons: 5, teamIds: ["a", "b"]});
    // a holds b's 2027 1st, slot 1; this year's, which MFL may still list, is left out
    assert.deepEqual(held.get("a"), [
        {year: 2027, round: 1, slot: 1}, {year: 2028, round: 1, slot: null}, {year: 2029, round: 1, slot: null}, {year: 2030, round: 1, slot: null}
    ]);
    assert.deepEqual(held.get("b").map((pick) => pick.year), [2027, 2028, 2029, 2030]);
    // before the draft, the board's picks are this year's, by their slot
    const board = [{round: 1, picks: [{team: "b", number: "1.01"}, {team: "b", number: "1.02"}]}];
    const before = heldPicks({board, futureDraftPicks, season: 2026, seasons: 2, teamIds: ["a", "b"]});
    assert.deepEqual(before.get("b").slice(0, 2), [{year: 2026, round: 1, slot: 1}, {year: 2026, round: 1, slot: 2}]);
    assert.deepEqual(before.get("a")[0], {year: 2027, round: 1, slot: null});
});

test("a team's value by season: the players priced so they're worth the league's cap, picks for five seasons", () => {
    const held = new Map([["a", []], ["b", [{year: 2027, round: 1, slot: null}]]]);
    const byTeam = teamValues(values, {players, held, season: 2026, seasons: 5});
    const cap = SALARY_CAP * 2;
    // this season by redraft: 6,000 each of 12,000
    assert.deepEqual(byTeam.get("a").slice(0, 1), [cap / 2]);
    assert.equal(byTeam.get("b")[0], cap / 2);
    // later seasons by dynasty, of 12,000: a's star while he's signed, through 2028
    assert.deepEqual(byTeam.get("a"), [cap / 2, cap / 2, cap / 2, 0, 0]);
    // b's players are gone after this season; its 2027 1st counts 2027–2030 at the same price
    assert.deepEqual(byTeam.get("b"), [cap / 2, ...Array(4).fill(Math.round(2900 * cap / 12000))]);
    // a player whose length isn't set yet counts this season, and in the prices
    const unset = teamValues(values, {players: [{id: "1", team: "a", years: 0}, {id: "3", team: "b", years: 1}], held: new Map([["a", []], ["b", []]]), season: 2026, seasons: 2});
    assert.deepEqual(unset.get("a"), [cap / 2, 0]);
});

test("Teams with values: each season's cap used and value as two labelled rows, and the credit", () => {
    const list = [{id: "a", name: "Alpha", capUsed: 244, tight: false, picksLine: "5", picksYear: 2027, active: 30, ir: 2,
        seasons: [2026, 2027, 2028, 2029, 2030].map((season, k) => ({season, used: [244, 50, 29, 24, 9][k], tight: k === 0}))}];
    const html = teamsMarkup(list, {viewer: "a", season: 2026, worth: {values, teams: 1, byTeam: new Map([["a", [393, 253, 206, 192, 158]]])}});
    assert.match(html, /<th scope="col" class="fuad-num">’26<\/th><th scope="col" class="fuad-num">’27<\/th>/);
    assert.match(html, /<th scope="row" class="fuad-row-label">Cap<\/th><td class="fuad-num"><span class="fuad-caution">\$244<\/span><\/td><td class="fuad-num"><span class="">\$50<\/span>/);
    assert.match(html, /<th scope="row" class="fuad-row-label">Value<\/th><td class="fuad-num">\$393<\/td><td class="fuad-num">\$253<\/td>/);
    assert.match(html, /<span class="fuad-season-label">Value<\/span><span class="fuad-season-value">\$393<\/span>/);
    assert.match(html, /Values from <a href="https:\/\/fantasycalc\.com"[^>]*>FantasyCalc<\/a> \(Dec \d+\)\. Current year = redraft, future years = dynasty\./);
    // without values, as before
    assert.doesNotMatch(teamsMarkup(list, {viewer: "a", season: 2026}), /fuad-row-label|FantasyCalc/);
});

test("a team's page with values: the season boxes, the roster's two values with a phone's Show, the picks'", () => {
    const sheet = {capUsed: 293, tight: true, salaries: 291, penaltyTotal: 2, active: 30, ir: 2, penalties: [],
        seasons: [{season: 2026, used: 293, tight: true}, {season: 2027, used: 21, tight: false}],
        groups: [{position: "QB", salary: 68, players: [{id: "1", name: "Lamar Jackson", nfl: "BAL", bye: 13, points: 74.4, salary: 68, years: 1}, {id: "8", name: "Kicker", nfl: "BUF", bye: 7, points: 1, salary: 1, years: 1}]}]};
    const boxes = capPanel(sheet, [237, 181]);
    assert.match(boxes, /<ol class="fuad-season-labels" aria-hidden="true"><li>Season<\/li><li>Cap<\/li><li>Value<\/li><\/ol>/);
    assert.match(boxes, /<span class="fuad-season-value"><span class="fuad-hidden">value <\/span>\$181<\/span>/);
    assert.doesNotMatch(capPanel(sheet), /fuad-season-labels/);

    const contract = rosterTable(sheet, {cut: false, values});
    assert.match(contract, /<td class="fuad-num fuad-wide">6,000<\/td><td class="fuad-num fuad-wide">6,000<\/td>/);
    // a player FantasyCalc doesn't value
    assert.match(contract, /<td class="fuad-num fuad-wide fuad-muted">—<\/td>/);
    assert.match(contract, /aria-pressed="true" data-show="contract">Contract/);
    assert.match(contract, /<td colspan="6"><\/td><\/tr>/);
    // Show › Value: the salary and years, and the group's salary total, a desktop's only
    const value = rosterTable(sheet, {cut: false, values, show: "value"});
    assert.match(value, /<td class="fuad-num fuad-wide">\$68<\/td>/);
    assert.match(value, /<td class="fuad-num">6,000<\/td><td class="fuad-num">6,000<\/td>/);
    assert.match(value, /<td class="fuad-num"><span class="fuad-wide">\$68<\/span><\/td>/);
    assert.doesNotMatch(rosterTable(sheet, {cut: false}), /data-show|Redraft/);

    const picks = picksPanels([{year: 2027, rows: [{round: 1, number: "1.02", note: "", traded: false}, {round: 2, number: "", note: "Traded to Beta", traded: true}]},
        {year: 2028, rows: [{round: 1, number: "", note: "", traded: false}, {round: 5, number: "", note: "", traded: false}]}], {nextYear: 2027, live: true, values, teams: 10});
    assert.match(picks, /<span>Round<\/span><span>Pick<\/span><span class="fuad-pick-value">Value<\/span>/);
    assert.match(picks, /<span class="fuad-pick-number">1\.02<\/span><span class="fuad-pick-value">5,000<\/span>/);
    // a pick traded away has no value of the team's; one FantasyCalc doesn't value, a dash
    assert.match(picks, /<span class="fuad-pick-value fuad-muted"><\/span><span class="fuad-meta fuad-pick-note">Traded to Beta<\/span>/);
    assert.match(picks, /<span>Round<\/span><span><\/span><span class="fuad-pick-value">Value<\/span>/);
    assert.match(picks, /<span class="fuad-pick-value fuad-muted">—<\/span>/);
});

// what each drawing's numbers are, in order, so one holding the values' place can be held to the
// one with them: the same rows and columns, only their figures differing
const cells = (html) => html.replace(/\$\d+|\d{1,3}(?:,\d{3})+|\d+|—|<span class="fuad-pending" aria-hidden="true">[^<]*<\/span>/g, "#").replace(/ fuad-muted/g, "");

test("Teams and a team's page hold the values' place while they load, then dashes once they won't come", () => {
    const list = [{id: "a", name: "Alpha", capUsed: 244, tight: false, picksLine: "5", picksYear: 2027, active: 30, ir: 2,
        seasons: [2026, 2027, 2028, 2029, 2030].map((season, k) => ({season, used: [244, 50, 29, 24, 9][k], tight: k === 0}))}];
    const worth = {values, teams: 1, byTeam: new Map([["a", [393, 253, 206, 192, 158]]])};
    const shown = teamsMarkup(list, {viewer: "a", season: 2026, worth});
    const loading = teamsMarkup(list, {viewer: "a", season: 2026, reserve: "loading"});
    assert.match(loading, /<span class="fuad-season-label">Value<\/span><span class="fuad-season-value fuad-muted"><span class="fuad-pending" aria-hidden="true">[^<]*<\/span><\/span>/);
    assert.match(loading, /<th scope="row" class="fuad-row-label">Value<\/th><td class="fuad-num fuad-muted"><span class="fuad-pending"/);
    // the credit's line held, blank
    assert.match(loading, /<p class="fuad-meta fuad-values-credit" aria-hidden="true">&nbsp;<\/p>/);
    assert.equal(cells(loading).replace(/<p class="fuad-meta fuad-values-credit".*?<\/p>/s, ""), cells(shown).replace(/<p class="fuad-meta fuad-values-credit".*?<\/p>/s, ""));
    const none = teamsMarkup(list, {viewer: "a", season: 2026, reserve: "none"});
    assert.match(none, /<td class="fuad-num fuad-muted">—<\/td>/);
    assert.doesNotMatch(none, /fuad-pending/);

    const sheet = {capUsed: 293, tight: true, salaries: 291, penaltyTotal: 2, active: 30, ir: 2, penalties: [],
        seasons: [{season: 2026, used: 293, tight: true}, {season: 2027, used: 21, tight: false}],
        groups: [{position: "QB", salary: 68, players: [{id: "1", name: "Lamar Jackson", nfl: "BAL", bye: 13, points: 74.4, salary: 68, years: 1}]}]};
    assert.equal(cells(capPanel(sheet, null, {reserve: "loading"})), cells(capPanel(sheet, [237, 181])));
    for (const show of ["contract", "value"]) {
        assert.equal(cells(rosterTable(sheet, {cut: true, reserve: "loading", show})), cells(rosterTable(sheet, {cut: true, values, show})));
    }
    const years = [{year: 2027, rows: [{round: 1, number: "1.02", note: "", traded: false}, {round: 2, number: "", note: "Traded to Beta", traded: true}]}];
    assert.equal(cells(picksPanels(years, {nextYear: 2027, live: true, reserve: "loading"})), cells(picksPanels(years, {nextYear: 2027, live: true, values, teams: 10})));
});

test("the teams' values kept in the browser read back as worked out, and anything else as none kept", () => {
    const byTeam = new Map([["0001", [393, 253, 206, 192, 158]], ["0002", [1, 2, 3, 4, 5]]]);
    const kept = JSON.parse(JSON.stringify(worthToKeep({byTeam, teams: 2, renewed: false, values})));
    assert.deepEqual(keptWorth(kept, 5), {byTeam, teams: 2, renewed: false});
    assert.equal(keptWorth(JSON.parse(JSON.stringify(NO_WORTH)), 5), NO_WORTH);
    // kept for another number of seasons, or by another version
    assert.equal(keptWorth(kept, 4), null);
    assert.equal(keptWorth({...kept, byTeam: {"0001": [1, 2, "3", 4, 5]}}, 5), null);
    assert.equal(keptWorth({...kept, renewed: undefined}, 5), null);
    assert.equal(keptWorth({byTeam: {}, teams: 0, renewed: false}, 5), null);
    assert.equal(keptWorth(null, 5), null);
    assert.equal(keptWorth([], 5), null);
});
