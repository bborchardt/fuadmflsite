// Scores' backup starters (ui/scores-backups.js): an open card's pairs from the team's lineup messages,
// as the job reads them, shown once locked, and what they put on its lines.

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readRules} from "../site/v2/ui/live-scoring.js";
import {kickoffsOf} from "../site/v2/ui/lineup-backups.js";
import {backupMarks, comingSwaps, isOut, lockedPairs} from "../site/v2/ui/scores-backups.js";
import {cardWithBackups} from "../site/v2/ui/league-model.js";
import {cardsMarkup} from "../site/v2/ui/league-view.js";

const rulesFixture = JSON.parse(readFileSync(new URL("./fixtures/rules.json", import.meta.url), "utf8"));

// week 9 of the clone: Sunday's early games at noon CT, the late ones at 3:25
const NOON = Date.UTC(2026, 10, 8, 18) / 1000;
const LATE = NOON + 3 * 3600 + 25 * 60;
const kickoffs = kickoffsOf({matchup: [
    {kickoff: String(NOON), team: [{id: "NYJ"}, {id: "DEN"}]},
    {kickoff: String(LATE), team: [{id: "NEP"}, {id: "SEA"}]}
]});
const before = kickoffsOf({matchup: [{kickoff: String(LATE - 6 * 86400 + 4 * 3600), team: [{id: "BUF"}]}]});

// Scores' lines (league-model's), as the card has them
const line = (id, name, sortName, team, position) => ({id, name, sortName, team, position, game: {state: "scheduled", kickoff: team === "NEP" ? LATE : NOON}, points: null});
const brown = line("w1", "A.J. Brown", "Brown, A.J.", "NEP", "WR");
const patrick = line("w3", "Tim Patrick", "Patrick, Tim", "NYJ", "WR");
const franklin = line("w4", "Troy Franklin", "Franklin, Troy", "DEN", "WR");
const barner = line("t1", "AJ Barner", "Barner, AJ", "SEA", "TE");
const lines = [brown, patrick, franklin, barner];

// a week 9 lineup on Lineup Details, saved Saturday at 6 p.m. CT and `minutes` after
const lineup = (message, minutes = 0, extra = {}) => ({week: 9, commish: false, failed: false, unread: false,
    starters: [{name: "Brown, A.J.", nfl: "NEP", pos: "WR"}, {name: "Barner, AJ", nfl: "SEA", pos: "TE"}],
    at: `Sat Nov 7 6:${String(minutes).padStart(2, "0")}:00 p.m. CT 2026`, message, ...extra});
const read = (lineups, now) => lockedPairs(lines, {posts: [], lineups, team: "0001", week: 9, kickoffs, before, now});

test("a pair shows from its deadline, five minutes before the earlier of its two kickoffs", () => {
    const lineups = [lineup("Week 9: If A.J. Brown is out, start Tim Patrick.")];
    assert.deepEqual(read(lineups, NOON - 301), []);
    assert.deepEqual(read(lineups, NOON - 300), [{starter: "w1", backup: "w3", deadline: NOON - 300, counted: true}]);
    // a late kickoff on both sides: not yet at noon
    assert.deepEqual(read([lineup("Week 9: If A.J. Brown is out, start AJ Barner.")], NOON), []);
});

test("the pairs are the job's: a later message's change counts, a repeat or the commissioner's doesn't", () => {
    const lineups = [
        lineup("Week 9: If A.J. Brown is out, start Tim Patrick."),
        lineup("Week 9: If A.J. Brown is out, start Troy Franklin.", 5),
        lineup("Week 9: If A.J. Brown is out, start Troy Franklin.", 6),
        lineup("Week 9: No backups.", 7, {commish: true})
    ];
    assert.deepEqual(read(lineups, LATE).map((pair) => pair.backup), ["w4"]);
});

test("a pair whose starter sat at its deadline doesn't count (16.5.3)", () => {
    const benched = lineup("Week 9: If A.J. Brown is out, start Tim Patrick.", 0, {starters: [{name: "Patrick, Tim", nfl: "NYJ", pos: "WR"}]});
    assert.equal(read([benched], LATE)[0].counted, false);
});

test("the marks: the backup under a starter still starting, 'in for' on a backup swapped in", () => {
    const pairs = [{starter: "w1", backup: "w3", deadline: NOON - 300, counted: true}];
    const team = {starters: [brown, barner], bench: [patrick, franklin]};
    assert.deepEqual([...backupMarks(team, pairs)], [["w1", {backup: "Tim Patrick", backupId: "w3"}]]);
    const swapped = {starters: [patrick, barner], bench: [brown, franklin]};
    assert.deepEqual([...backupMarks(swapped, pairs)], [["w3", {inFor: "A.J. Brown"}]]);
    // both on the bench, or one that didn't count: nothing
    assert.equal(backupMarks({starters: [barner], bench: [brown, patrick]}, pairs).size, 0);
    assert.equal(backupMarks(team, [{...pairs[0], counted: false}]).size, 0);
    // one backup for two starters: the job uses neither
    const both = {starters: [brown, barner, franklin], bench: [patrick]};
    assert.equal(backupMarks(both, [...pairs, {starter: "w4", backup: "w3", deadline: NOON - 300, counted: true}]).size, 0);
});

test("the card draws the lock line and the tag", () => {
    const game = {state: "scheduled", kickoff: LATE};
    const at = (each, extra) => ({...each, game, points: null, line: "", ...extra});
    const side = (id, starters) => ({id, score: 0, started: false, done: false, projected: null, chance: null, playing: 0, toPlay: 2, minutes: 120, starters, bench: []});
    const card = {mine: true, teams: [side("0001", [at(brown, {backup: "Tim Patrick"})]), side("0002", [at(patrick, {inFor: "A.J. Brown"})])]};
    const html = cardsMarkup([card], {names: new Map(), viewer: "0001", open: new Set([0]), bench: new Set(), preview: false, best: false});
    assert.match(html, /<span class="fuad-ln-if"><svg[^>]*aria-label="Locked"[\s\S]*?<\/svg>If out → <b><span class="fuad-short">T\. Patrick<\/span><span class="fuad-full">Tim Patrick<\/span><\/b><\/span>/);
    assert.match(html, /<span class="fuad-ln-tag fuad-ln-tag-in">in for A\.J\. Brown<\/span>/);
});

const pair = (starter, backup) => ({starter, backup, deadline: NOON - 300, counted: true});
const limits = {count: 2, limits: {WR: [1, 2], TE: [0, 1]}};
const swapsOf = (team, pairs, statuses, rules = limits) => [...comingSwaps(team, backupMarks(team, pairs), new Map(Object.entries(statuses)), rules, kickoffs)];

test("a locked backup counts once his starter is listed as Out, by the job's own rules", () => {
    const team = {starters: [brown, barner], bench: [patrick, franklin]};
    assert.deepEqual(swapsOf(team, [pair("w1", "w3")], {w1: "Out"}), [["w1", "w3"]]);
    // not ruled out, or in a way the job leaves to the commissioner
    for (const status of ["Questionable", "Doubtful", "IR", "IR-R", "Suspended"]) {
        assert.deepEqual(swapsOf(team, [pair("w1", "w3")], {w1: status}), [], status);
    }
    assert.deepEqual(swapsOf(team, [pair("w1", "w3")], {}), []);
    // the backup ruled out too, however
    for (const status of ["Out", "IR", "Suspended"]) {
        assert.deepEqual(swapsOf(team, [pair("w1", "w3")], {w1: "Out", w3: status}), [], status);
    }
    assert.deepEqual(swapsOf(team, [pair("w1", "w3")], {w1: "Out", w3: "Questionable"}), [["w1", "w3"]]);
    // he played, if without a catch: the feed has a line for him, as it does for no one who sat
    assert.equal(isOut({...brown, points: 0, stats: {DIF: "7", Team: "NEP"}}, new Map([["w1", "Out"]])), false);
    // he scored, with no feed
    assert.equal(isOut({...brown, points: 4.2}, new Map([["w1", "Out"]])), false);
    assert.deepEqual(swapsOf({...team, starters: [{...brown, points: 4.2}, barner]}, [pair("w1", "w3")], {w1: "Out"}), []);
    // MFL's ranges not known
    assert.deepEqual(swapsOf(team, [pair("w1", "w3")], {w1: "Out"}, null), []);
});

test("a swap that would break MFL's position ranges isn't counted, alone or after another", () => {
    const team = {starters: [brown, barner], bench: [patrick, franklin]};
    assert.deepEqual(swapsOf(team, [pair("t1", "w3")], {t1: "Out"}, {count: 2, limits: {WR: [1, 1], TE: [1, 1]}}), []);
    const three = {starters: [barner, {...barner, id: "t2"}, brown], bench: [patrick, franklin]};
    assert.deepEqual(swapsOf(three, [pair("t1", "w3"), pair("t2", "w4")], {t1: "Out", t2: "Out"}, {count: 3, limits: {WR: [1, 2], TE: [0, 2]}}), [["t1", "w3"]]);
});

test("with room for one swap of two, the earlier kickoff's counts, as the job's does, once the games have started too", () => {
    // Barner's game is late, Franklin's early; each backup is a WR, with room for one more
    const two = {count: 2, limits: {WR: [0, 2], TE: [0, 1], RB: [0, 1]}};
    const early = {...franklin, id: "r1", position: "RB"};
    const pairs = [pair("t1", "w3"), pair("r1", "w1")];
    for (const game of [{state: "scheduled", kickoff: NOON}, {state: "over", secondsLeft: 0}]) {
        const at = (each) => ({...each, game: game.state === "over" ? game : each.game});
        const team = {starters: [at(barner), at(early)], bench: [at(patrick), at(brown)]};
        assert.deepEqual(swapsOf(team, pairs, {t1: "Out", r1: "Out"}, {...two, limits: {...two.limits, WR: [0, 1]}}), [["r1", "w1"]], game.state);
    }
});

test("a backup whose points aren't known shows no figure", () => {
    const card = finalCard();
    card.teams[0].bench[0].points = NaN;
    const counted = cardWithBackups(card, new Map([["0001", new Map([["w1", "w3"]])]]), {stats: null, games: {of: () => OVER}, projections: null, rules: null, week: 9});
    assert.deepEqual([counted.teams[0].projected, counted.teams[0].starters[0].projected], [null, null]);
    assert.doesNotMatch(draw(counted), /NaN/);
});

// a card whose first team's Brown is out, Patrick behind him; every game over
const OVER = {state: "over", secondsLeft: 0};
const over = (each, points) => ({...each, game: OVER, points, line: "", projected: null, stats: undefined});
const finalCard = () => ({mine: true, teams: [
    {id: "0001", score: 7.7, started: true, done: true, projected: null, totals: null, chance: null, playing: 0, toPlay: 0, minutes: 0,
        starters: [over(brown, 0), over(barner, 7.7)], bench: [over(patrick, 5.9)]},
    {id: "0002", score: 10, started: true, done: true, projected: null, totals: null, chance: null, playing: 0, toPlay: 0, minutes: 0,
        starters: [over(franklin, 10)], bench: []}
]});
const draw = (card) => cardsMarkup([card], {names: new Map(), viewer: "0001", open: new Set([0]), bench: new Set(), preview: false, best: false});

test("once the games are over the side shows its projection, not Final, until the swap is in; its score stays MFL's", () => {
    const inputs = {stats: {}, games: {of: () => OVER}, projections: null, rules: null, week: 9};
    const card = cardWithBackups(finalCard(), new Map([["0001", new Map([["w1", "w3"]])]]), inputs);
    const [mine, theirs] = card.teams;
    assert.equal(mine.score, 7.7);
    assert.equal(mine.projected.toFixed(1), "13.6");
    assert.deepEqual([mine.chance, theirs.projected], [null, null]);
    assert.deepEqual([mine.starters[0].id, mine.starters[0].projected, mine.starters[0].standIn], ["w1", 5.9, true]);
    mine.starters[0].backup = "Tim Patrick";
    const html = draw(card);
    assert.match(html, /<span class="fuad-meta">proj 13\.6<\/span>/);
    assert.match(html, /<span class="fuad-meta">Final<\/span>/);
    assert.match(html, /<\/svg>Out → <b>/);
    assert.match(html, /<span class="fuad-ln-proj">5\.9<\/span>/);
});

test("before he plays the backup's projection counts, in the side's and in the win chance", () => {
    const ahead = {state: "scheduled", kickoff: LATE};
    const card = finalCard();
    const [mine] = card.teams;
    // the simulation is seeded by MFL's ids, which are numbers
    mine.starters[0] = {...mine.starters[0], id: "101", game: ahead, points: null};
    mine.bench[0] = {...mine.bench[0], id: "103", game: ahead, points: null};
    mine.done = false;
    const inputs = {
        stats: {}, games: {of: (team) => (["NEP", "NYJ"].includes(team) ? ahead : OVER)}, week: 9,
        projections: new Map([["101", {}], ["103", {CC: 6, ACY: 12}]]), rules: readRules(rulesFixture.rules)
    };
    const without = cardWithBackups(card, new Map(), inputs);
    const counted = cardWithBackups(card, new Map([["0001", new Map([["101", "103"]])]]), inputs);
    assert.equal(without.teams[0].projected.toFixed(1), "7.7");
    assert.equal(without.teams[0].chance, 1);
    assert.ok(counted.teams[0].projected > 10, String(counted.teams[0].projected));
    assert.equal((counted.teams[0].projected - 7.7).toFixed(6), counted.teams[0].starters[0].projected.toFixed(6));
    assert.ok(counted.teams[0].chance > 50);
    // who's left counts the backup, not the starter: his game over, none is
    const left = ({playing, toPlay, minutes, done}) => [playing, toPlay, minutes, done];
    assert.deepEqual(left(counted.teams[0]), [0, 1, 60, false]);
    mine.bench[0] = {...mine.bench[0], game: OVER, points: 5.9};
    assert.deepEqual(left(cardWithBackups(card, new Map(), inputs).teams[0]), [0, 1, 60, false]);
    assert.deepEqual(left(cardWithBackups(card, new Map([["0001", new Map([["101", "103"]])]]), inputs).teams[0]), [0, 0, 0, true]);
    assert.equal(counted.teams[0].chance + counted.teams[1].chance, 100);
});

test("while the backups are read the projections and the win chance keep their place, blank", () => {
    const card = finalCard();
    const held = {...card, held: true, teams: card.teams.map((team) => ({...team, held: true, projected: 100, chance: 50}))};
    const html = draw(held);
    assert.doesNotMatch(html, /proj 100|50%|fuad-meta">Final</);
    assert.match(html, /<span class="fuad-winbar" aria-hidden="true">/);
});
