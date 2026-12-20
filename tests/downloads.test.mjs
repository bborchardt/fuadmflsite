import {test} from "node:test";
import assert from "node:assert/strict";
import {accountingCsv, accountingLabel} from "../site/v2/ui/accounting-model.js";
import {movesCsv, movesLabel} from "../site/v2/ui/all-moves-model.js";
import {csvText, fileName} from "../site/v2/ui/csv-model.js";
import {downloadButton} from "../site/v2/ui/csv.js";
import {isoDate} from "../site/v2/ui/format.js";
import {POSITIONS} from "../site/v2/lib/rules.js";
import {draftCsv, scaleAt} from "../site/v2/ui/rosters-model.js";

const lines = (text) => text.replace(/^\ufeff/, "").split("\r\n");
const pick = (round, slot, overall, extra = {}) => ({overall, number: `${round}.${slot}`, team: "0003", teamName: "The Obliterators", original: "0003", from: "", player: null, salary: null, ...extra});

test("a file is UTF-8 Excel reads, its cells quoted where they need it", () => {
    const text = csvText([["Team", "Move"], ["So your saying there’s a chance?", 'won "X", dropped Y']]);
    assert.ok(text.startsWith("\ufeff"));
    assert.ok(text.endsWith("\r\n"));
    assert.equal(lines(text)[1], 'So your saying there’s a chance?,"won ""X"", dropped Y"');
});

test("a file's name is the wordmark and its parts, an empty part left out", () => {
    assert.equal(fileName("FUAD", "draft", 2026), "fuad-draft-2026.csv");
    assert.equal(fileName("FUAD", "moves", "Trades", "So your saying there’s a chance?", 2026), "fuad-moves-trades-so-your-saying-there-s-a-chance-2026.csv");
    assert.equal(fileName("FUAD", "accounting", "", 2026), "fuad-accounting-2026.csv");
    assert.equal(fileName("", "draft", 2026), "league-draft-2026.csv");
});

test("the button's label is escaped", () => {
    assert.match(downloadButton('Download "x"'), /aria-label="Download &quot;x&quot;"/);
});

test("a date is the league's day", () => {
    // 03:00 UTC on Dec 20 is still Dec 19 in Chicago
    assert.equal(isoDate(Date.UTC(2026, 11, 20, 3) / 1000), "2026-12-19");
    assert.equal(isoDate(Date.UTC(2026, 9, 8, 18) / 1000), "2026-10-08");
});

test("after the draft, each pick's player and salary; one not known an empty cell", () => {
    const board = [{round: 1, picks: [pick(1, "01", 1, {player: {id: "1", name: "Carnell Tate", position: "WR"}, salary: 1}),
        pick(1, "02", 2, {teamName: "=Team ", player: {id: "2", name: "Cade Klubnik", position: "QB"}})]}, {round: 2, picks: [pick(2, "01", 3)]}];
    assert.deepEqual(lines(draftCsv(board, {before: false, baselines: null})), [
        "Round,Pick,Overall,Team,Player,Position,Salary",
        "1,1.01,1,The Obliterators,Carnell Tate,WR,1",
        "1,1.02,2,'=Team,Cade Klubnik,QB,",
        "2,2.01,3,The Obliterators,,,",
        ""
    ]);
    // the draft made before the season starts: still its results
    assert.equal(lines(draftCsv(board, {before: true, baselines: null}))[0], "Round,Pick,Overall,Team,Player,Position,Salary");
});

test("before the draft, each pick's team, where it came from and what the scale pays there", () => {
    const board = [{round: 1, picks: [pick(1, "01", 1, {from: "Golden Ratio"}), pick(1, "02", 2)]}];
    const baselines = Object.fromEntries(POSITIONS.map((position, i) => [position.code, 4 + 2 * i]));
    const values = scaleAt(1, baselines);
    const [head, first] = lines(draftCsv(board, {before: true, baselines}));
    assert.equal(head, "Round,Pick,Overall,Team,From,Salary low,Salary high");
    assert.equal(first, `1,1.01,1,The Obliterators,Golden Ratio,${Math.min(...values)},${Math.max(...values)}`);
    assert.equal(lines(draftCsv(board, {before: true, baselines: null}))[2], "1,1.02,2,The Obliterators,,,");
});

test("moves are their day, kind, team and sentence", () => {
    const moves = [{kind: "Bid", team: "Not 100% A Dick", what: "won Sean Tucker (TB RB) for $2, dropped Jameis Winston (NYG QB)", at: Date.UTC(2026, 11, 16, 12) / 1000},
        {kind: null, team: "-Team", what: "—", at: NaN}];
    assert.deepEqual(lines(movesCsv(moves)), [
        "Date,Kind,Team,Move",
        '2026-12-16,Bid,Not 100% A Dick,"won Sean Tucker (TB RB) for $2, dropped Jameis Winston (NYG QB)"',
        ",,'-Team,—",
        ""
    ]);
    assert.equal(movesLabel(200), "Download these 200 moves");
    assert.equal(movesLabel(1), "Download this move");
});

test("accounting's summary is each one's totals; detailed every entry, debits negative", () => {
    const rows = [
        {id: "0000", name: "League", league: true, entries: [{description: "Entry Fees", amount: 1000, at: Date.UTC(2026, 9, 11, 15) / 1000},
            {description: "League Web Site", amount: -103.42, at: null}], credit: 1000, debit: -103.42, total: 896.58},
        {id: "0001", name: "All Hands on Beck", entries: [], credit: 0, debit: 0, total: 0},
        {id: "0002", name: "Team 0002", entries: [{description: "=1+1", amount: NaN, at: null}], credit: NaN, debit: 0, total: NaN}
    ];
    assert.deepEqual(lines(accountingCsv(rows, "summary")), [
        "Team,Entries,Credits,Debits,Total",
        "League,2,1000.00,-103.42,896.58",
        "All Hands on Beck,0,0.00,0.00,0.00",
        "Team 0002,1,,0.00,",
        ""
    ]);
    assert.deepEqual(lines(accountingCsv(rows, "detailed")), [
        "Team,Date,Description,Amount",
        "League,2026-10-11,Entry Fees,1000.00",
        "League,,League Web Site,-103.42",
        "Team 0002,,'=1+1,",
        ""
    ]);
    assert.equal(accountingLabel("summary"), "Download the summary");
    assert.equal(accountingLabel("detailed"), "Download every entry");
});
