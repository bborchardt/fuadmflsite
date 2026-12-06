import {test} from "node:test";
import assert from "node:assert/strict";
import {fetchExport, undoDoubleEncoding} from "../site/v2/lib/mfl.js";

// a name's UTF-8 bytes, each read as a character, as MFL sends one now and then
const doubled = (text) => String.fromCharCode(...new TextEncoder().encode(text));

test("a team name sent with its UTF-8 bytes as characters is put back", () => {
    assert.equal(doubled("So your saying there’s a chance?"), "So your saying thereâ\u0080\u0099s a chance?");
    for (const name of ["So your saying there’s a chance?", "Über 🏈 Alles", "Peyton—Manning’s Neck"]) {
        assert.equal(undoDoubleEncoding(doubled(name)), name);
    }
});

test("a name that's right is left as it is", () => {
    for (const name of ["So your saying there’s a chance?", "Señor Sacks", "2×½ Champs", "Café Ölü", "Ã and nothing after", "We Made a Kicker", ""]) {
        assert.equal(undoDoubleEncoding(name), name);
    }
    // without a C1 control character a doubled name can't be told from a real one, so it's left too
    assert.equal(undoDoubleEncoding(doubled("Señor Sacks")), "SeÃ±or Sacks");
});

test("the league export's names are put right as read, kept copy or not", async () => {
    const league = {franchises: {franchise: [{id: "0002", name: doubled("So your saying there’s a chance?")}, {id: "0003", name: "We Made a Kicker"}]}, name: "FUAD"};
    const fetchImpl = async () => new Response(JSON.stringify({version: "1.0", league, encoding: "utf-8"}));
    const read = await fetchExport("https://www44.myfantasyleague.com/2026/export?TYPE=league&L=48571&JSON=1", "league", {fetchImpl});
    assert.deepEqual(read.franchises.franchise.map((team) => team.name), ["So your saying there’s a chance?", "We Made a Kicker"]);
    assert.equal(read.name, "FUAD");
});
