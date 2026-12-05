// MFL's page when the commissioner has taken a right from the teams, as on 2025's site once it was
// over: Add and IR stand aside for it without reporting a change. Trades reads it as no teams to trade
// with, which it stands aside for too.

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseHTML} from "./fixtures/dom.mjs";
import {readRightsRefusal} from "../site/v2/ui/moves-model.js";
import {readAddPage} from "../site/v2/ui/add-form.js";
import {readIRPage} from "../site/v2/ui/ir-model.js";
import {readTradesPage} from "../site/v2/ui/trades-model.js";

const page = (name) => parseHTML(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")).document;

test("MFL's refusal is read in place of Add, IR and Trades", () => {
    const add = page("add-refused-2025.html");
    assert.equal(readAddPage(add, "https://www44.myfantasyleague.com/2025/add_drop?L=48571"), null);
    assert.equal(readRightsRefusal(add, "Player Add"), "Franchise Owners Do Not Have Player Add Rights In This League");
    const ir = page("ir-refused-2025.html");
    assert.equal(readIRPage(ir, "0001"), null);
    assert.equal(readRightsRefusal(ir, "Injured Reserve"), "Franchise Owners Do Not Have Injured Reserve Rights In This League");
    const trades = page("trades-refused-2025.html");
    assert.deepEqual(readTradesPage(trades).partners, []);
    assert.equal(readRightsRefusal(trades, "Trading"), "Franchise Owners Do Not Have Trading Rights In This League");
});

test("only the right the page is for: another right's note isn't its refusal", () => {
    assert.equal(readRightsRefusal(page("trades-refused-2025.html"), "Player Add"), null);
    assert.equal(readRightsRefusal(page("add-refused-2025.html"), "Player Drop"), null);
});

test("no refusal on the pages themselves, another refusal or Trades closed", () => {
    for (const name of ["pages/member/add_drop.html", "pages/member/options-O18.html", "pages/member/options-O05.html", "lineup-refused-2025.html", "pages/guest/add_drop.html"]) {
        for (const right of ["Player Add", "Injured Reserve", "Trading"]) {
            assert.equal(readRightsRefusal(page(name), right), null, name);
        }
    }
    const closed = parseHTML('<div id="withmenus"><h3 class="warning">Note: Trades Are Not Allowed Now According To Your League Calendar</h3></div>').document;
    assert.equal(readRightsRefusal(closed, "Trading"), null);
});
