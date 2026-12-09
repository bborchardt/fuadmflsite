// Losses that don't count toward the draft order: the commissioner's posts in the board's "tanking"
// topics (lib/tanking.js), and the order without them (ui/rosters-model.js draftOrder).

import {test} from "node:test";
import assert from "node:assert/strict";
import {boardComplete, lostIn, notCountedLosses, tankingApplies, tankingLine, tankingTopics} from "../site/v2/lib/tanking.js";
import {draftOrder, notCountedText} from "../site/v2/ui/rosters-model.js";
import {postText} from "../site/v2/lib/contract-years.js";
import {withSettings} from "./fixtures/settings.mjs";

const names = new Map([["0002", "So your saying there’s a chance?"], ["0006", "We Made a Kicker"], ["0003", "Lacy & Co"], ["0007", "We Started Late"]]);
const INJURED = "who was on the injury report the day before the game and didn't play";
const line = (week, team, player = "Brock Purdy") => tankingLine({week, team, player, why: INJURED});
const OCTOBER = Date.UTC(2026, 9, 20) / 1000;
const commish = (body, postTime = OCTOBER) => ({franchise: "0000", postTime: String(postTime), body});
const read = (posts, options = {}) => [...notCountedLosses(posts, {names, season: 2026, ...options})].sort();

test("the post's wording, which the reader reads back", () => {
    assert.equal(line(12, "We Made a Kicker", "Bhayshul Tuten"),
        "Week 12: We Made a Kicker started Bhayshul Tuten, who was on the injury report the day before the game and didn't play.");
    assert.equal(tankingLine({week: 9, team: "Lacy & Co", player: "Ja'Marr Chase", why: "who was on bye"}), "Week 9: Lacy & Co started Ja'Marr Chase, who was on bye.");
    assert.deepEqual(read([commish(line(12, "We Made a Kicker", "Bhayshul Tuten"))]), [["0006", [12]]]);
});

test("only topics with tanking in the subject, last posted in this season, are read", () => {
    const sept = Date.UTC(2026, 8, 1) / 1000;
    const board = {thread: [
        {id: "1", subject: "2026 Tanking Violations", lastPostTime: String(OCTOBER)}, {id: "2", subject: "Contract lengths", lastPostTime: String(OCTOBER)},
        {id: "3", subject: "Anti-tanking"}, {id: "4"}, {id: "5", subject: "2025 tanking", lastPostTime: String(sept - 86400)}
    ]};
    assert.deepEqual(tankingTopics(board, 2026).map((thread) => thread.id), ["1", "3"]);
    assert.deepEqual(tankingTopics(null, 2026), []);
});

test("a line counts only as Commissioner, in the season, once per team and week, however MFL kept its lines", () => {
    const posts = [
        // two lines in one post, as MFL gives it: HTML line breaks and an encoded apostrophe
        commish(`${line(6, "We Made a Kicker", "Rashee Rice")}<br />${line(12, "So your saying there&#39;s a chance?")}`),
        // the same week again, with any case and spacing, and its line breaks lost
        commish(`${line(6, "we made a  kicker", "Rashee Rice")} ${line(12, "We Made a Kicker", "Bhayshul Tuten").replace(" started ", " Started ")}`),
        // a team's own post, and last season's and next season's
        {franchise: "0003", postTime: String(OCTOBER), body: line(4, "Lacy & Co")},
        commish(line(5, "Lacy & Co"), Date.UTC(2026, 7, 31) / 1000),
        commish(line(7, "Lacy & Co"), Date.UTC(2027, 8, 2) / 1000)
    ];
    assert.deepEqual(read(posts), [["0002", [12]], ["0006", [6, 12]]]);
});

test("a line naming no team, or a week the team didn't lose in the regular season, is passed over", () => {
    const ytd = {weeklyResults: [
        {week: "6", matchup: [{franchise: [{id: "0006", result: "L"}, {id: "0002", result: "W"}]}]},
        {week: "15", matchup: [{franchise: [{id: "0006", result: "L"}, {id: "0002", result: "W"}]}]}
    ]};
    assert.equal(lostIn(ytd, "0006", 6, 14), true);
    assert.equal(lostIn(ytd, "0002", 6, 14), false);
    assert.equal(lostIn(ytd, "0006", 15, 14), false);
    assert.equal(lostIn(ytd, "0006", 7, 14), false);
    assert.equal(lostIn({weeklyResults: ytd.weeklyResults[0]}, "0006", 6, 14), true);
    const posts = [commish([line(6, "We Made a Kicker"), line(6, "So your saying there's a chance?"), line(15, "We Made a Kicker"), line(9, "Golden Ratio"), "Week 3: good luck all"].join("<br />"))];
    assert.deepEqual(read(posts, {lost: (id, week) => lostIn(ytd, id, week, 14)}), [["0006", [6]]]);
});

test("a team name with \"started\" in it still matches", () => {
    assert.deepEqual(read([commish(line(4, "We Started Late", "Joe Burrow"))]), [["0007", [4]]]);
});

test("the board's list holds every topic that could have a loss: fewer than asked, or its oldest from before September", () => {
    const board = (count, oldest) => ({thread: Array.from({length: count}, (_, i) => ({id: String(i), lastPostTime: String(oldest + (count - i) * 3600)}))});
    const august = Date.UTC(2026, 7, 20) / 1000;
    assert.equal(boardComplete(board(40, OCTOBER), 100, 2026), true);
    assert.equal(boardComplete(board(100, august), 100, 2026), true);
    assert.equal(boardComplete(board(100, OCTOBER), 100, 2026), false);
    assert.equal(boardComplete({}, 100, 2026), true);
    // a full list without its posts' times can't be told complete
    assert.equal(boardComplete({thread: Array.from({length: 100}, (_, i) => ({id: String(i)}))}, 100, 2026), false);
});

test("the row says which losses don't count", () => {
    assert.equal(notCountedText([12]), "week 12 loss doesn't count");
    assert.equal(notCountedText([6, 12]), "weeks 6 and 12 losses don't count");
    assert.equal(notCountedText([2, 6, 12]), "weeks 2, 6 and 12 losses don't count");
});

// teams out of the playoffs, `order` the standings' (MFL's: the percentage, then points), 1 the best
const team = (id, order, w, l, t = 0, pf = 0) => ({id, name: id, order, h2h: {w, l, t}, pf, allPlay: {w: 0, l: 0, t: 0}});
const picture = {
    seeds: [{seed: 1, team: team("S1", 1, 11, 2)}],
    hunt: [
        {team: team("K", 2, 7, 6)},
        {team: team("A", 3, 5, 8)},
        {team: team("B", 4, 4, 9)},
        {team: team("C", 5, 3, 9, 1)},
        {team: team("D", 6, 3, 10)}
    ]
};

test("the draft order takes the losses off, re-sorting the teams out by winning percentage, then the standings", () => {
    const plain = draftOrder(picture, {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish"});
    assert.deepEqual(plain.map((row) => row.id), ["D", "C", "B", "A", "K", "S1"]);
    // D 3-10 less one is 3-9 (.250), still below C's 3-9-1 (.269); B 4-9 less three is 4-6 (.400), past A's 5-8 (.385)
    const order = draftOrder(picture, {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish", notCounted: new Map([["D", [12]], ["B", [2, 6, 12]]])});
    assert.deepEqual(order.map((row) => row.id), ["D", "C", "A", "B", "K", "S1"]);
    assert.deepEqual(order.slice(0, 4).map((row) => row.why), ["3-10-0 · week 12 loss doesn't count", "3-9-1", "5-8-0", "4-9-0 · weeks 2, 6 and 12 losses don't count"]);
    // X 4-10 less one is 4-9, level with Y: points break it, not the standings, which counted the loss
    const level = (xPoints) => draftOrder({seeds: [], hunt: [{team: team("Y", 1, 4, 9, 0, 1500)}, {team: team("X", 2, 4, 10, 0, xPoints)}]},
        {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish", notCounted: new Map([["X", [3]]])}).map((row) => row.id);
    assert.deepEqual(level(1600), ["Y", "X"]);
    assert.deepEqual(level(1400), ["X", "Y"]);
    // level on points too: the standings
    assert.deepEqual(level(1500), ["X", "Y"]);
    // a playoff team's picks go by its finish: its losses change nothing
    const seeded = draftOrder(picture, {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish", notCounted: new Map([["S1", [1, 2]]])});
    assert.deepEqual(seeded.map((row) => row.id), plain.map((row) => row.id));
    assert.equal(seeded[5].why, "Seed 1");
    // by all-play, a head-to-head loss isn't in the order
    const allPlay = draftOrder(picture, {names: new Map(), nextYear: 2027, by: "allPlayThenPlayoffFinish", notCounted: new Map([["D", [12]]])});
    assert.ok(allPlay.every((row) => !row.why.includes("count")));
});

test("only a team with a loss off moves: the others keep the standings' order, whatever it sorts by", () => {
    // a league whose standings put P (5-8) above Q (6-7) and R (7-6), by points
    const byPoints = {seeds: [{seed: 1, team: team("S1", 1, 11, 2)}], hunt: [{team: team("P", 2, 5, 8, 0, 1700)}, {team: team("Q", 3, 6, 7, 0, 1600)}, {team: team("R", 4, 7, 6, 0, 1500)}]};
    const ids = (notCounted) => draftOrder(byPoints, {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish", notCounted}).map((row) => row.id);
    // a loss posted for a playoff team changes nothing
    assert.deepEqual(ids(new Map([["S1", [3]]])), ["R", "Q", "P", "S1"]);
    // R 7-6 less two is 7-4 (.636): past both, who stay as the standings have them
    assert.deepEqual(ids(new Map([["R", [2, 3]]])), ["Q", "P", "R", "S1"]);
});

test("losses come off only with the rule on and the draft by the standings", () => {
    assert.equal(tankingApplies(), true);
    withSettings({antiTanking: false}, () => assert.equal(tankingApplies(), false));
    withSettings({draftOrder: "allPlayThenPlayoffFinish"}, () => assert.equal(tankingApplies(), false));
});

test("a tie on percentage after a loss comes off goes by regular season points, not MFL's, which count the playoffs", () => {
    const withPoints = (id, order, w, l, regular, mfl) => ({...team(id, order, w, l, 0, mfl), allPlay: {w: 0, l: 0, t: 0, points: regular}});
    const ids = draftOrder({seeds: [], hunt: [{team: withPoints("Y", 1, 4, 9, 1450, 1500)}, {team: withPoints("X", 2, 4, 10, 1400, 1700)}]},
        {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish", notCounted: new Map([["X", [3]]])}).map((row) => row.id);
    assert.deepEqual(ids, ["X", "Y"]);
});

test("a loss off only ever moves a team later, past the teams after it that it's now above", () => {
    // standings by points: R 7-6, Q 6-7, P 5-8, worst first
    const byPoints = {seeds: [], hunt: [{team: team("P", 1, 5, 8, 0, 1700)}, {team: team("Q", 2, 6, 7, 0, 1600)}, {team: team("R", 3, 7, 6, 0, 1500)}]};
    const ids = (notCounted) => draftOrder(byPoints, {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish", notCounted}).map((row) => row.id);
    // Q 6-6 is below R on percentage, but was after it: it stays after it, and passes P
    assert.deepEqual(ids(new Map([["Q", [3]]])), ["R", "P", "Q"]);
});

test("with two teams moving, each ends where it belongs, whichever comes first in the standings", () => {
    // A (.450 with a loss off), B (.500 with one off), C (.400): C is worst
    const three = {seeds: [], hunt: [{team: team("C", 1, 8, 12)}, {team: team("B", 2, 10, 11)}, {team: team("A", 3, 9, 12)}]};
    const ids = draftOrder(three, {names: new Map(), nextYear: 2027, by: "standingsThenPlayoffFinish", notCounted: new Map([["A", [1]], ["B", [1]]])}).map((row) => row.id);
    assert.deepEqual(ids, ["C", "A", "B"]);
});

test("a character reference past Unicode's last reads as a replacement character", () => {
    assert.equal(postText("a&#9999999;b&#x110000;c&#x1F525;"), "a\ufffdb\ufffdc\u{1F525}");
});
