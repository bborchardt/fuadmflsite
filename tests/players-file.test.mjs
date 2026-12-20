import {test} from "node:test";
import assert from "node:assert/strict";
import {downloadLabel, playersCsv, playersFileName} from "../site/v2/ui/players-file-model.js";
import {playerLayout} from "../site/v2/ui/rosters-view.js";

const owned = {id: "1", name: "Christian McCaffrey", position: "RB", nfl: "SFO", bye: "8", points: 281.9, projected: 24.8, salary: 70, years: 2,
    rfa: false, lengthDue: false, fa: false, owner: "0003", ownerName: "The Fighting Injured Reserves!", redraft: 8372, dynasty: 4313};
const free = {id: "2", name: "Cade Otton", position: "TE", nfl: "TBB", bye: "10", points: 88.2, projected: 12, salary: null, years: null,
    rfa: false, lengthDue: false, fa: true, owner: null, ownerName: "Free agent", redraft: 17, dynasty: null};
const lines = (text) => text.replace(/^\ufeff/, "").split("\r\n");

test("the download's file is the desktop's whole table, its figures plain", () => {
    const text = playersCsv([owned, free], playerLayout({before: false, season: 2026, values: {}, show: "contract"}));
    // Excel reads it as UTF-8 by its byte order mark
    assert.ok(text.startsWith("\ufeff"));
    assert.deepEqual(lines(text), [
        "Player,Position,NFL team,Bye,Team,Salary,Years left,Proj,Pts,Redraft value,Dynasty value",
        "Christian McCaffrey,RB,SFO,8,The Fighting Injured Reserves!,70,2,24.8,281.9,8372,4313",
        "Cade Otton,TE,TBB,10,Free agent,,,12.0,88.2,17,",
        ""
    ]);
});

test("without the values, before the season, an RFA and a length due", () => {
    const rfa = {...owned, rfa: true, salary: null, years: null};
    const due = {...owned, years: 0, lengthDue: true};
    const text = playersCsv([rfa, due], playerLayout({before: true, season: 2027, values: null, show: "contract"}));
    assert.deepEqual(lines(text).slice(0, 3), [
        "Player,Position,NFL team,Bye,Team,Salary,Years left,2026 pts",
        "Christian McCaffrey,RB,SFO,8,The Fighting Injured Reserves!,,RFA,281.9",
        "Christian McCaffrey,RB,SFO,8,The Fighting Injured Reserves!,70,length due,281.9"
    ]);
});

test("a name or team with a comma or quote is quoted, its quotes doubled", () => {
    const odd = {...owned, name: "Jones, \"Mac\"", ownerName: "Smith, Inc."};
    const [, row] = lines(playersCsv([odd], playerLayout({before: false, season: 2026, show: "contract"})));
    assert.equal(row, "\"Jones, \"\"Mac\"\"\",RB,SFO,8,\"Smith, Inc.\",70,2,24.8,281.9");
});

test("a name a spreadsheet would run as a formula is kept as text; figures stay numbers", () => {
    for (const start of ["=", "+", "-", "@"]) {
        const odd = {...owned, ownerName: `${start}HYPERLINK("https://example.com","x")`, name: `${start}1+1`};
        const [, row] = lines(playersCsv([odd], playerLayout({before: false, season: 2026, show: "contract"})));
        assert.ok(row.startsWith(`'${start}1+1,`), row);
        assert.ok(row.includes(`"'${start}HYPERLINK(""https://example.com"",""x"")"`), row);
    }
    const [, plainRow] = lines(playersCsv([owned], playerLayout({before: false, season: 2026, show: "contract"})));
    assert.equal(plainRow, "Christian McCaffrey,RB,SFO,8,The Fighting Injured Reserves!,70,2,24.8,281.9");
});

test("Stats shown: the Stats table's columns after who the player is, as the table writes them", () => {
    const stats = {season: 2026, players: new Map()};
    const layout = playerLayout({before: false, season: 2026, show: "stats", stats, positions: ["WR"]});
    const keys = layout.columns.map(([key]) => key).filter((key) => layout.stats.formats.has(key));
    const figures = Object.fromEntries(keys.map((key, i) => [key, i + 0.25]));
    const player = {...owned, stats: {figures: {...figures, expPts: 182.66, [keys[0]]: Number.NaN}, below: new Set()}};
    const [head, row] = lines(playersCsv([player, {...free, stats: null}], layout));
    const headings = head.split(",");
    assert.deepEqual(headings.slice(0, 7), ["Player", "Position", "NFL team", "Team", "Proj", "Pts", "Exp pts"]);
    assert.deepEqual(headings.slice(7), layout.columns.filter(([key]) => layout.stats.formats.has(key)).map(([, label]) => label));
    const cells = row.split(",");
    assert.deepEqual(cells.slice(0, 7), ["Christian McCaffrey", "RB", "SFO", "The Fighting Injured Reserves!", "24.8", "281.9", "182.7"]);
    // a figure not known is empty; the others as the table formats them
    assert.equal(cells[7], "");
    keys.slice(1).forEach((key, i) => assert.equal(cells[8 + i], layout.stats.formats.get(key)(figures[key]).replace(/,/g, ""), key));
    assert.equal(lines(playersCsv([{...free, stats: null}], layout))[1], `Cade Otton,TE,TBB,Free agent,12.0,88.2,${",".repeat(headings.length - 7)}`);
});

test("the file's name says the league, the season and week, and Stats' position", () => {
    assert.equal(playersFileName({wordmark: "FUAD", season: 2026, week: 15, before: false}), "fuad-players-2026-week-15.csv");
    assert.equal(playersFileName({wordmark: "FUAD", season: 2026, week: 15, before: false, set: "WR"}), "fuad-players-stats-wr-2026-week-15.csv");
    assert.equal(playersFileName({wordmark: "FUAD", season: 2026, week: 15, before: false, set: "All"}), "fuad-players-stats-2026-week-15.csv");
    assert.equal(playersFileName({wordmark: "My League!", season: 2027, week: 1, before: true}), "my-league-players-2027.csv");
    assert.equal(playersFileName({wordmark: "", season: 2027, week: 1, before: true}), "league-players-2027.csv");
});

test("the download's label counts the players listed", () => {
    assert.equal(downloadLabel(855), "Download these 855 players");
    assert.equal(downloadLabel(1), "Download this player");
    assert.equal(downloadLabel(0), "Download these 0 players");
});
