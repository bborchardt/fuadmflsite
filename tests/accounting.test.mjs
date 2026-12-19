// League › Winners' Accounting (ui/accounting-model.js, ui/accounting-view.js): every team's entries in
// MFL's accounting export, best total first.

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {accountRows} from "../site/v2/ui/accounting-model.js";
import {detailedMarkup, summaryMarkup} from "../site/v2/ui/accounting-view.js";

const names = new Map([["0001", "All Hands on Beck"], ["0002", "Golden Ratio"], ["0003", "Cool Runnings"]]);
const entry = (franchise_id, amount, description, timestamp) => ({franchise_id, amount, description, timestamp, id: "1"});

test("each team with its entries in order, credits, debits and total; the pot left to Winners", () => {
    const rows = accountRows({entry: [
        entry("0000", "1000", "Entry Fees", "1791749532"),
        entry("0002", "15", "Most Points Week 4", "1793000000"),
        entry("0002", "15", "Most Points Week 1", "1792000000"),
        entry("0002", "-5.5", "Late fee", "1794000000"),
        entry("0003", "66", "All-play (107-19)", "1795000000")
    ]}, names);
    assert.deepEqual(rows.map((row) => [row.id, row.credit, row.debit, row.total]), [["0003", 66, 0, 66], ["0002", 30, -5.5, 24.5], ["0001", 0, 0, 0]]);
    assert.deepEqual(rows[1].entries.map((each) => each.description), ["Most Points Week 1", "Most Points Week 4", "Late fee"]);
    assert.equal(rows[2].entries.length, 0);
});

test("a single entry, as MFL gives one, and none at all", () => {
    assert.deepEqual(accountRows({entry: entry("0001", "15", "Most Points Week 2", "1792000000")}, names).map((row) => row.total), [15, 0, 0]);
    assert.deepEqual(accountRows({}, names).map((row) => row.name), ["All Hands on Beck", "Cool Runnings", "Golden Ratio"]);
});

test("what MFL left out: an entry's time goes without a date, an amount is not known, a team not in the league by its id", () => {
    const rows = accountRows({entry: [
        entry("0002", "15", "Most Points Week 2", null),
        entry("0002", "15", "Most Points Week 1", "1792000000"),
        entry("0001", null, "Most Points Week 3", "1792000000"),
        entry("0009", "20", "", "1792000000")
    ]}, names);
    assert.deepEqual(rows.map((row) => row.name), ["Golden Ratio", "Team 0009", "Cool Runnings", "All Hands on Beck"]);
    assert.deepEqual(rows[0].entries.map((each) => [each.description, each.at]), [["Most Points Week 1", 1792000000], ["Most Points Week 2", null]]);
    assert.ok(Number.isNaN(rows[3].total));
    const shown = detailedMarkup(rows, {viewer: "0001", teamHref: (id) => `#${id}`});
    assert.match(shown, /Most Points Week 3<\/span><span class="fuad-meta">[A-Z][a-z]{2} \d+<\/span>[^]*?—/);
    assert.match(shown, /<span>—<\/span>/);
});

test("the saved test league's accounting, as the page draws it", () => {
    const accounting = JSON.parse(readFileSync(new URL("../tools/verify/screens/accounting.json", import.meta.url), "utf8")).accounting;
    const rows = accountRows(accounting, names);
    const teamHref = (id) => `https://example/team/${id}`;
    const summary = summaryMarkup(rows, {viewer: "0001", teamHref});
    // Most Points Week 1 is 0004's, which the names here leave out
    assert.equal(rows[0].name, "Team 0004");
    assert.match(summary, /1 entry/);
    assert.match(summary, /class="fuad-won fuad-row-mine"[^]*?All Hands on Beck/);
    assert.doesNotMatch(summary + detailedMarkup(rows, {viewer: "0001", teamHref}), /Entry Fees/);
});
