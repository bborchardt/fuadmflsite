// The leagues' settings (settings/<league>/<season>.json over a version's defaults.json,
// docs/settings.md) as the site, the daily job and the published build read them, and a test
// league's as its header sets them.

import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import settings, {isDataAddress, league, leagueIdIn, resolveSettings, seasonEntries, seasonIn} from "../site/v2/lib/settings.js";
import data from "../site/v2/lib/settings-data.js";
import {jobVersion, seasonRules} from "../jobs/season-rules.mjs";
import {testLeagueNote} from "../site/v2/ui/test-league.js";
import {CONTRACT_WINDOW_HOURS, CONTRACT_WINDOW_TEXT as CONTRACT_WINDOW_TEXT_FUAD} from "../site/v2/lib/adds.js";
import {MAX_YEARS, yearMentions} from "../site/v2/lib/contract-years.js";
import {isLengthLine, yearsIn} from "../site/v2/ui/add-model.js";
import {LENGTHS} from "../site/v2/ui/moves-model.js";
import {underSettings} from "./fixtures/settings.mjs";
import {lineupPositions, seasonWeeks, withOthers} from "../site/v2/lib/rules.js";

// the listed leagues as v2 reads them for their newest season
const file = {defaults: data.defaults, leagues: seasonEntries(data.leagues)};
const REPO = new URL("..", import.meta.url);

// FUAD's rules are held here, so a change to the defaults can't quietly change them
const FUAD = {
    wordmark: "FUAD",
    data: "https://bborchardt.github.io/fuad-league/data/",
    timeZone: "CT",
    salaryCap: 300,
    roster: {min: 23, max: 30, overAfterTradeHours: 12},
    weeks: {tradeDeadline: 12},
    franchiseTag: {averageOfTop: 5},
    rookieScale: {firstPick: {QB: 6, RB: 10, WR: 10, TE: 4, PK: 1}, dropPerPick: 0.20},
    rookieCutFreeUntilLengthSet: true,
    cutPenalty: {shareOfRemainingContract: 0.40, minimumPerYear: 1},
    contracts: {maxYears: 5, defaultYears: 1, postWithinHours: 1},
    adds: {ownDropBidAfterHours: 48},
    antiTanking: true,
    backupStarters: true,
    tradeValues: "sf-half-tep",
    playoffs: {teams: 6, divisionWinnersSeededFirst: true, byes: 2, wildcardsBy: "allPlay", allPlayTiesBy: "standings", thirdPlaceGame: true, rounds: []},
    draftOrder: "standingsThenPlayoffFinish",
    payouts: {weeklyHighScore: 15, allPlayPerGameOver500: 0.75, places: [0.55, 0.30, 0.15], divisionWinner: 0},
    renumberedFranchises: [{was: "0009", now: "0005", through: 2020}]
};

// a fork's entry, like FUAD's, is checked as a test league's line is: a misspelt key or a value out of
// range fails here rather than quietly taking the default the job would then write by
test("each settings file v2 reads is all settings, each a value it can take, with the league's data address", () => {
    for (const [id, seasons] of Object.entries(data.leagues)) {
        for (const [season, values] of Object.entries(seasons).filter(([, each]) => each)) {
            const {data: address, ...entry} = values;
            // `data` is a listed league's alone, where its daily job publishes and Home's alert finds the
            // job's runs; the rest is checked as a test league's line is
            assert.ok(isDataAddress(address), `settings/${id}/${season}: data "${address}" isn't an https address ending in /`);
            const asLine = resolveSettings(file, "unlisted", entry);
            assert.deepEqual(asLine.league.problems, [], `settings/${id}/${season}.json`);
            const listed = {defaults: data.defaults, leagues: seasonEntries(data.leagues, season)};
            assert.deepEqual({...asLine.settings, data: resolveSettings(listed, id).settings.data}, resolveSettings(listed, id).settings, `settings/${id}/${season}.json`);
        }
    }
    // what it catches
    const misspelt = {defaults: file.defaults, leagues: {7: {salarycap: 250, timeZone: "EST"}}};
    assert.deepEqual(resolveSettings(misspelt, "unlisted", misspelt.leagues[7]).league.problems,
        ["salarycap isn't a setting", "timeZone must be one of ET, CT, MT, PT, AKT, HT, GMT"]);
});

test("settings/ holds <league>/<season>.json files naming a version, and copies for versions with settings", () => {
    const folder = new URL("settings/", REPO);
    const sites = readdirSync(new URL("site/", REPO)).filter((name) => /^v\d+$/.test(name));
    const versions = sites.filter((name) => statSync(new URL(`site/${name}/lib/settings-data.js`, REPO), {throwIfNoEntry: false}));
    assert.ok(versions.includes("v2"));
    const shown = (names) => names.filter((name) => !name.startsWith("."));
    for (const id of shown(readdirSync(folder))) {
        assert.match(id, /^\d+$/, `settings/${id}: a folder per league, named by its id`);
        const names = shown(readdirSync(new URL(`${id}/`, folder)));
        for (const name of names) {
            const [, season, copy] = /^(\d{4})(?:\.(v\d+))?\.json$/.exec(name) || [];
            assert.ok(season, `settings/${id}/${name}: a file per season, or a version's copy of one (<season>.<version>.json)`);
            const {rules} = JSON.parse(readFileSync(new URL(`${id}/${name}`, folder), "utf8"));
            if (!copy) {
                assert.ok(sites.includes(rules), `settings/${id}/${name}: rules "${rules}" isn't a version in site/ (${sites.join(", ")})`);
                // a version without settings reads nothing, so a copy is what holds the league's values
                assert.ok(versions.includes(rules) || names.some((other) => other.startsWith(`${season}.v`)), `settings/${id}/${name}: names ${rules}, which reads no settings, and has no copy for a version that does`);
                continue;
            }
            assert.equal(rules, undefined, `settings/${id}/${name}: a copy's version is in its name, not \`rules\``);
            assert.ok(versions.includes(copy), `settings/${id}/${name}: ${copy} isn't a version with settings (${versions.join(", ")})`);
            assert.ok(names.includes(`${season}.json`), `settings/${id}/${name}: a copy of a season with no ${season}.json`);
            const named = JSON.parse(readFileSync(new URL(`${id}/${season}.json`, folder), "utf8")).rules;
            assert.notEqual(named, copy, `settings/${id}/${name}: ${season}.json already names ${copy}`);
        }
    }
});

test("a version reads a season's copy in its format, else its file if it names the version; a file it can't read leaves the league unlisted", async () => {
    const repo = mkdtempSync(join(tmpdir(), "fuad-settings-"));
    const site = join(repo, "site", "v2");
    mkdirSync(join(site, "lib"), {recursive: true});
    copyFileSync(new URL("site/v2/lib/settings-data.js", REPO), join(site, "lib", "settings-data.js"));
    copyFileSync(new URL("site/v2/defaults.json", REPO), join(site, "defaults.json"));
    const put = (name, value) => {
        mkdirSync(join(repo, "settings", name.split("/")[0]), {recursive: true});
        writeFileSync(join(repo, "settings", name), JSON.stringify(value));
    };
    put("7/2025.json", {rules: "v2", salaryCap: 1});
    put("7/2026.json", {rules: "v1"});
    put("7/2026.v2.json", {rules: "v1", salaryCap: 2});
    put("7/2027.json", {rules: "v3", salaryCap: 3});
    try {
        const {default: read} = await import(pathToFileURL(join(site, "lib", "settings-data.js")));
        assert.deepEqual(read.leagues, {7: {2025: {salaryCap: 1}, 2026: {salaryCap: 2}, 2027: null}});
        assert.deepEqual(seasonEntries(read.leagues, "2026"), {7: {salaryCap: 2}});
        assert.deepEqual(seasonEntries(read.leagues, "2027"), {});
        assert.deepEqual(seasonRules(repo, "7", 2026), {season: 2026, rules: "v1", copies: ["v2"]});
        assert.deepEqual(seasonRules(repo, "7", 2027), {season: 2027, rules: "v3", copies: []});
    } finally {
        rmSync(repo, {recursive: true, force: true});
    }
});

test("a season takes its own file, else the newest before it, else the league's first; no season, the newest", () => {
    const leagues = {7: {2024: {salaryCap: 1}, 2026: {salaryCap: 2}}, 8: {2027: {salaryCap: 3}}};
    assert.deepEqual(seasonEntries(leagues, "2026"), {7: {salaryCap: 2}, 8: {salaryCap: 3}});
    assert.deepEqual(seasonEntries(leagues, "2025"), {7: {salaryCap: 1}, 8: {salaryCap: 3}});
    assert.deepEqual(seasonEntries(leagues, "2023"), {7: {salaryCap: 1}, 8: {salaryCap: 3}});
    assert.deepEqual(seasonEntries(leagues, "2030"), {7: {salaryCap: 2}, 8: {salaryCap: 3}});
    assert.deepEqual(seasonEntries(leagues), {7: {salaryCap: 2}, 8: {salaryCap: 3}});
    const at = (href) => new URL(href);
    assert.equal(seasonIn(at("https://x/2025/home/48571"), 2026), "2025");
    assert.equal(seasonIn(at("https://x/"), 2026), "2026");
    assert.equal(seasonIn(at("https://x/"), undefined), null);
});

test("the job picks a season's version as the site picks its file", () => {
    const root = REPO.pathname;
    for (const [id, seasons] of Object.entries(data.leagues)) {
        for (const [season, values] of Object.entries(seasons)) {
            // what v2 reads is the season the job takes, from the file naming v2 or its v2 copy
            const named = seasonRules(root, id, season);
            assert.equal(named.season, Number(season), `settings/${id}/${season}.json`);
            assert.equal(Boolean(values), named.rules === "v2" || named.copies.includes("v2"), `settings/${id}/${season}.json`);
        }
    }
    assert.equal(seasonRules(root, "99999"), null);
    assert.equal(seasonRules(root, "../site"), null);
});

test("the job runs the version its file names, refusing v1; a dry run may name another", () => {
    assert.equal(jobVersion({named: {season: 2026, rules: "v2"}, given: false, leagueId: "7"}), "v2");
    assert.equal(jobVersion({named: {season: 2026, rules: "v2"}, given: "v3", leagueId: "7"}), "v3");
    assert.equal(jobVersion({named: null, given: false, leagueId: "7"}), "v2");
    assert.throws(() => jobVersion({named: {season: 2025, rules: "v1"}, given: false, leagueId: "7"}), /settings\/7\/2025\.json names "v1"/);
    assert.throws(() => jobVersion({named: {season: 2026, rules: "../x"}, given: false, leagueId: "7"}), /names "\.\.\/x"/);
    assert.throws(() => jobVersion({named: null, given: "v1", leagueId: "7"}), /RULES_VERSION must name a version from v2 on/);
});

test("the job's beta runs where the season's file names it or has a copy for it, and a dry run's version goes over it", () => {
    const official = {season: 2026, rules: "v1", copies: ["v2"]};
    assert.equal(jobVersion({named: official, given: false, beta: "v2", leagueId: "7"}), "v2");
    assert.equal(jobVersion({named: {season: 2026, rules: "v2", copies: []}, given: false, beta: "v2", leagueId: "7"}), "v2");
    assert.equal(jobVersion({named: official, given: "v3", beta: "v2", leagueId: "7"}), "v3");
    assert.throws(() => jobVersion({named: official, given: false, leagueId: "7"}), /2026\.json names "v1".*set JOB_BETA/);
    assert.throws(() => jobVersion({named: official, given: false, beta: "v3", leagueId: "7"}), /JOB_BETA is v3, and settings\/7\/2026\.json neither names it nor has a copy for it \(2026\.v3\.json\)/);
    assert.throws(() => jobVersion({named: official, given: false, beta: "v1", leagueId: "7"}), /JOB_BETA must name a version from v2 on/);
});

test("defaults.json holds only settings, not an old settings.json's leagues", () => {
    const defaults = JSON.parse(readFileSync(new URL("site/v2/defaults.json", REPO), "utf8"));
    assert.ok(!("leagues" in defaults) && !("defaults" in defaults));
    assert.deepEqual(defaults, data.defaults);
});

test("the repo's code reads the settings files", () => {
    assert.deepEqual(settings, FUAD);
    assert.equal(league.listed, true);
    assert.equal(CONTRACT_WINDOW_HOURS, FUAD.contracts.postWithinHours);
});

test("published, lib/settings-data.js is what the files make, in the bundle too", () => {
    const out = mkdtempSync(join(tmpdir(), "fuad-build-"));
    try {
        execFileSync(process.execPath, [new URL("../tools/build.mjs", import.meta.url).pathname, out], {stdio: "ignore"});
        const published = readFileSync(join(out, "v2", "lib", "settings-data.js"), "utf8");
        assert.deepEqual(JSON.parse(published.replace(/^export default /, "").replace(/;\s*$/, "")), data);
        const bundle = readFileSync(join(out, "v2", "fuad.js"), "utf8");
        assert.ok(!bundle.includes("getBuiltinModule"), "the bundle mustn't read through Node");
    } finally {
        rmSync(out, {recursive: true, force: true});
    }
});

test("contract lengths run from 1 to maxYears, and a longer one is read so it can be flagged", () => {
    assert.deepEqual(LENGTHS, Array.from({length: MAX_YEARS}, (_, i) => i + 1));
    assert.equal(isLengthLine(`Akins: ${MAX_YEARS} years`), true);
    assert.equal(isLengthLine(`Akins: ${MAX_YEARS + 1} years`), false);
    assert.equal(yearsIn(`${MAX_YEARS} years`), MAX_YEARS);
    assert.equal(yearsIn(`${MAX_YEARS + 1} years`), null);
    assert.deepEqual(yearMentions("six years, or 10 yrs").map((mention) => mention.years), [6, 10]);
});

test("from MFL's league export: the season's weeks and the league's positions", () => {
    assert.deepEqual(seasonWeeks({lastRegularSeasonWeek: "14", endWeek: "17"}), {playoffsStart: 15, championship: 17});
    assert.deepEqual(seasonWeeks({lastRegularSeasonWeek: "13", endWeek: "16"}), {playoffsStart: 14, championship: 16});
    assert.equal(seasonWeeks({}), null);
    const league = JSON.parse(readFileSync(new URL("../tools/verify/screens/league.json", import.meta.url), "utf8")).league;
    assert.deepEqual(lineupPositions(league), ["QB", "RB", "WR", "TE", "PK"]);
    assert.deepEqual(lineupPositions({starters: {position: [{name: "QB"}, {name: "Def"}]}}), ["QB", "Def"]);
    // without it, the rookie scale's
    assert.deepEqual(lineupPositions(null), Object.keys(settings.rookieScale.firstPick));
    assert.deepEqual(withOthers(["QB", "RB"], ["RB", "Def", "QB", "Def"]), ["QB", "RB", "Def"]);
});

test("the time zone is one MFL shows, labelled as MFL labels it", async () => {
    const {TIME_ZONE, ZONE, zoneOffset} = await import("../site/v2/lib/zone.js");
    assert.ok(TIME_ZONE, `timeZone "${settings.timeZone}" is not one MFL offers (ET, CT, MT, PT, AKT, HT, GMT)`);
    assert.equal(ZONE, settings.timeZone);
    // Central: daylight time in October, standard in December
    assert.equal(zoneOffset(Date.UTC(2026, 9, 18, 17) / 1000), -5 * 3600);
    assert.equal(zoneOffset(Date.UTC(2026, 11, 6, 18) / 1000), -6 * 3600);
});

test("FUAD's 2025 site has its rules: today's, with the rookie scale that priced the 2026 draft", () => {
    const listed = {defaults: data.defaults, leagues: seasonEntries(data.leagues, "2025")};
    const {settings: values} = resolveSettings(listed, "48571", null);
    // no trade values: they're today's, and a past season shows none
    assert.deepEqual(values, {...FUAD, tradeValues: "none", rookieScale: {firstPick: {QB: 20, RB: 8, WR: 1, TE: 1, PK: 1}, dropPerPick: 0.20}});
});

test("a listed league's settings ignore a header's", () => {
    const {settings: values, league: status} = resolveSettings(file, "48571", {wordmark: "X", salaryCap: 1});
    assert.deepEqual(values, FUAD);
    assert.deepEqual([status.test, status.snapshots, status.keyId], [false, true, "48571"]);
});

test("an unlisted league gets the defaults: a generic wordmark, no one's history, no one's snapshots", () => {
    const {settings: values, league: status} = resolveSettings(file, "99999");
    assert.deepEqual(values, file.defaults);
    assert.equal(values.wordmark, "MFL");
    assert.deepEqual(values.renumberedFranchises, []);
    assert.deepEqual([status.listed, status.test, status.base, status.snapshots], [false, true, null, false]);
});

test("a league's snapshots are where its own settings say, and a listed league without `data` has none", () => {
    const other = {defaults: file.defaults, leagues: {...file.leagues, 7: {wordmark: "XYZ"}, 8: {data: "https://someone.github.io/xyz-chores/data/"}}};
    assert.deepEqual([resolveSettings(other, "7").settings.data, resolveSettings(other, "7").league.snapshots], ["", false]);
    assert.deepEqual([resolveSettings(other, "8").settings.data, resolveSettings(other, "8").league.snapshots], ["https://someone.github.io/xyz-chores/data/", true]);
    // a test league reads the snapshots of the league it extends, or none
    assert.equal(resolveSettings(other, "1", {extends: "8"}).settings.data, "https://someone.github.io/xyz-chores/data/");
    assert.equal(resolveSettings(other, "1", {extends: "8"}).league.snapshots, true);
    assert.equal(resolveSettings(other, "1", {extends: "7"}).league.snapshots, false);
    // its header can't point elsewhere, with `extends` or without
    for (const line of [{data: "https://other.github.io/x/data/"}, {extends: "8", data: "https://other.github.io/x/data/"}, {extends: "8", data: ""}]) {
        const result = resolveSettings(other, "1", line);
        assert.equal(result.settings.data, line.extends ? "https://someone.github.io/xyz-chores/data/" : "", JSON.stringify(line));
        assert.deepEqual(result.league.problems, ["data comes from the listed league a test league extends"], JSON.stringify(line));
    }
    // a listed league's own must parse, as fuad.js builds a URL from it on load
    for (const bad of ["", "http://x.github.io/data/", "https://x.github.io/data", "data/", "https://x.github.io/data/?a=1", "https://a b/", "https://[/", "https://:/", "HTTPS://X.github.io/", 5]) {
        assert.equal(isDataAddress(bad), false, String(bad));
    }
    assert.equal(isDataAddress("https://someone.github.io/xyz-chores/data/"), true);
});

test("a test league's header line goes over a listed league's values, nested values merging", () => {
    const {settings: values, league: status} = resolveSettings(file, "50965", {extends: "48571", wordmark: "FUAD CLONE", salaryCap: 250, roster: {max: 28}});
    assert.deepEqual(values, {...FUAD, wordmark: "FUAD CLONE", salaryCap: 250, roster: {min: 23, max: 28, overAfterTradeHours: 12}});
    assert.deepEqual([status.test, status.base, status.baseName, status.snapshots, status.problems], [true, "48571", "FUAD", true, []]);
    assert.deepEqual(status.changes.map((change) => change.path), ["wordmark", "salaryCap", "roster.max"]);
});

test("a list and the rookie scale's positions are replaced whole", () => {
    const {settings: values} = resolveSettings(file, "1", {payouts: {places: [1]}, rookieScale: {firstPick: {QB: 3}}});
    assert.deepEqual(values.payouts.places, [1]);
    assert.deepEqual(values.rookieScale, {firstPick: {QB: 3}, dropPerPick: 0.20});
});

test("a header's unusable values are ignored and named", () => {
    const line = JSON.parse('{"extends": "1", "salaryCapp": 1, "salaryCap": "250", "roster": 5, "timeZone": "XX", "playoffs": {"byes": -1}, "__proto__": {"salaryCap": 1}, "payouts": {"places": ["a"]}, "antiTanking": "no"}');
    const {settings: values, league: status} = resolveSettings(file, "1", line);
    assert.deepEqual(values, file.defaults);
    assert.equal(status.base, null);
    assert.equal(status.snapshots, false);
    assert.equal(status.problems.length, 9);
    for (const name of ["extends", "salaryCapp", "salaryCap", "roster", "timeZone", "playoffs.byes", "__proto__", "payouts.places", "antiTanking"]) {
        assert.ok(status.problems.some((problem) => problem.includes(name)), name);
    }
    assert.equal(({}).salaryCap, undefined);
    for (const line2 of [{franchiseTag: {averageOfTop: 0}}, {contracts: {maxYears: 2.5}}, {roster: {min: 40}}, {rookieScale: {dropPerPick: 5}}, {playoffs: {teams: 0}}, {contracts: {defaultYears: 9}}, {contracts: {maxYears: 1000000}}, {payouts: {places: [55, 30, 15]}}]) {
        const unusable = resolveSettings(file, "1", line2);
        assert.deepEqual(unusable.settings, file.defaults, JSON.stringify(line2));
        assert.equal(unusable.league.problems.length, 1, JSON.stringify(line2));
        assert.deepEqual(unusable.league.changes, [], JSON.stringify(line2));
    }
    const sibling = resolveSettings(file, "1", {contracts: {defaultYears: 9, postWithinHours: 4}});
    assert.equal(sibling.settings.contracts.postWithinHours, 4);
    assert.equal(sibling.settings.contracts.defaultYears, 1);
    assert.deepEqual(resolveSettings(file, "1", 5).league.problems, ["the settings line must be an object"]);
});

test("a changed value keeps a test league's stored values apart, and each league's from another's", () => {
    const key = (id, line) => resolveSettings(file, id, line).league.keyId;
    assert.equal(key("1", {salaryCap: 250}), key("1", {salaryCap: 250}));
    assert.notEqual(key("1", {salaryCap: 250}), key("1", {salaryCap: 200}));
    assert.notEqual(key("1"), key("2"));
    assert.notEqual(key("48571"), key("1"));
});

test("the league comes from the page's address, then L=, then the page's league_id", () => {
    const at = (href) => new URL(href);
    assert.equal(leagueIdIn(at("https://x/2026/home/48571?L=2"), "3"), "48571");
    assert.equal(leagueIdIn(at("https://x/2026/lineup?L=2"), "3"), "2");
    assert.equal(leagueIdIn(at("https://x/2026/lineup"), "3"), "3");
});

test("a test league says so; its commissioner sees what's in force, escaped", () => {
    const fuad = resolveSettings(file, "48571");
    assert.equal(testLeagueNote(fuad.league, fuad.settings, true), "");
    const plain = resolveSettings(file, "1");
    assert.match(testLeagueNote(plain.league, plain.settings, false), />Test league<\/p>/);
    assert.match(testLeagueNote(plain.league, plain.settings, true), /default rules: \$300 cap, 23–30 players/);
    const line = resolveSettings(file, "1", {extends: "48571", wordmark: "C", salaryCap: 250, "<b>": 1});
    const note = testLeagueNote(line.league, line.settings, true);
    assert.match(note, /FUAD’s rules; salaryCap 250; ignored: &lt;b&gt; isn/);
    assert.ok(!note.includes("wordmark"));
});

test("what's kept is kept per league, but for what every league shares, and old copies go", async () => {
    const items = new Map();
    globalThis.window = {localStorage: {
        getItem: (key) => (items.has(key) ? items.get(key) : null),
        setItem: (key, value) => items.set(key, String(value)),
        removeItem: (key) => items.delete(key)
    }};
    try {
        const {dropUnusedKeys, save, saved} = await import("../site/v2/ui/store.js");
        save("fuad.league.power.2026", 1);
        save("fuad.playerList.2026", 2);
        assert.deepEqual([...items.keys()], ["fuad.league.power.2026@48571", "fuad.playerList.2026"]);
        assert.equal(saved("fuad.league.power.2026").value, 1);
        // the player list as the export's objects
        for (const old of ["fuad.league.power.2026", "fuad.bids.2026.1", "fuad.homeTabs", "fuad.capUsed.2026.0001", "fuad.players.2026"]) {
            items.set(old, "{}");
        }
        items.set("fuad.beta", "v2");
        items.set("fuad.home.recent.2026@48571-old", "{}");
        items.set("fuad.home.recent.2026@50965-abc", "{}");
        // Moves' copy of the league export from when it kept the owners
        items.set("fuad.league.2026.48571@48571", "{}");
        items.set("fuad.league.2026.50965@50965-abc", "{}");
        // the season's facts from before they were kept per viewer
        items.set("fuad.context.2026@48571", "{}");
        items.set("fuad.context.2026.0001@48571", "{}");
        items.set("fuad.tidied.48571", "x");
        items.set("fuad.tidied2.48571", "x");
        items.set("fuad.tidied3.48571", "x");
        items.set("fuad.tidied4.48571", "x");
        // Lineup on the home page's switch, from while it was tried out
        items.set("fuad.inPage", "lineup");
        globalThis.window.localStorage = new Proxy(globalThis.window.localStorage, {ownKeys: () => [...items.keys()], getOwnPropertyDescriptor: () => ({enumerable: true, configurable: true})});
        dropUnusedKeys();
        assert.deepEqual([...items.keys()].sort(), ["fuad.beta", "fuad.context.2026.0001@48571", "fuad.home.recent.2026@50965-abc", "fuad.league.power.2026@48571", "fuad.playerList.2026", "fuad.tidied5.48571"]);
        items.set("fuad.homeTabs", "{}");
        dropUnusedKeys();
        assert.ok(items.has("fuad.homeTabs"), "once for the settings a browser has");
    } finally {
        delete globalThis.window;
    }
});

test("what members read follows a test league's roster max and length window", () => {
    const seen = underSettings({roster: {max: 28}, contracts: {postWithinHours: 2}}, `
        const {capPanel} = await import("./site/v2/ui/rosters-view.js");
        const {blockedText} = await import("./site/v2/ui/add-model.js");
        const {CONTRACT_WINDOW_TEXT} = await import("./site/v2/lib/adds.js");
        const sheet = {active: 27, ir: 0, capUsed: 250, salaries: 240, penaltyTotal: 10, tight: false, seasons: []};
        out = {active: capPanel(sheet).match(/\\d+ \\/ \\d+/)[0], blocked: blockedText("over roster limit", false), window: CONTRACT_WINDOW_TEXT};`);
    assert.equal(seen.active, "27 / 28");
    assert.match(seen.blocked, /more than 28 active players/);
    assert.equal(seen.window, "2 hours");
    assert.equal(CONTRACT_WINDOW_TEXT_FUAD, "the hour");
});
