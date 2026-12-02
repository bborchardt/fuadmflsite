import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import vm from "node:vm";
import {seasonVersions, startScript} from "../tools/start.mjs";

// The beta at the top of MFL's header (mfl/message-header.html), as the commissioner edits and pastes
// it, and the seasons' versions site/start.js is published with: tools/verify/header.py sets its own in
// each case, so only this reads the ones that ship
const HEADER = readFileSync(new URL("../mfl/message-header.html", import.meta.url), "utf8");
const KNOWN = ["beta", "betaTeams", "betaFeedback"];

function shipped() {
    const script = HEADER.match(/<script>([^<]*window\.fuadVersions = [^<]*)<\/script>/);
    assert.ok(script, "window.fuadVersions not found in the header");
    const window = {};
    vm.runInNewContext(script[1], {window});
    return window.fuadVersions;
}

const published = (version) => existsSync(new URL(`../site/${version}/fuad.js`, import.meta.url));

test("the header's beta is a published version or null, and it loads site/start.js", () => {
    const versions = shipped();
    assert.equal(typeof versions, "object");
    assert.deepEqual(Object.keys(versions).filter((key) => !KNOWN.includes(key)), [], "a setting the header doesn't read");
    assert.ok("beta" in versions, "beta missing: write null for none");
    if (versions.beta !== null) {
        assert.match(String(versions.beta), /^v\d+$/, "beta: a version as \"v2\", or null");
        assert.ok(published(versions.beta), `beta: no site/${versions.beta}/ to load`);
    }
    // last, the start.js tag and what takes over should it not load or run
    assert.match(HEADER, /<script src="https:\/\/bborchardt\.github\.io\/fuadmflsite\/start\.js"><\/script>\s*<script>\s*\/\/ start\.js didn't load[\s\S]*if \(!window\.fuadLoad\)[\s\S]*<\/script>\s*$/);
});

test("site/start.js is published with each listed league's seasons and the published version each names", () => {
    const seasons = seasonVersions();
    assert.ok(seasons["48571"] && seasons["48571"]["2026"]);
    for (const [id, each] of Object.entries(seasons)) {
        for (const [season, version] of Object.entries(each)) {
            assert.ok(published(version), `settings/${id}/${season}.json names ${version}, which start.js can't load`);
        }
    }
    // a test league's version reads its settings line, and a browser below the minimum's is published
    const source = readFileSync(new URL("../site/start.js", import.meta.url), "utf8");
    const unlisted = JSON.parse(source.match(/var UNLISTED = ("v\d+");/)[1]);
    assert.ok(existsSync(new URL(`../site/${unlisted}/lib/settings-data.js`, import.meta.url)), `UNLISTED: ${unlisted} reads no settings`);
    for (const [league, version] of Object.entries(JSON.parse(source.match(/var OLDER = (\{.*?\});/)[1]))) {
        assert.ok(version === null || published(version), `OLDER: ${league}'s ${version} isn't published`);
    }
    const script = startScript();
    assert.ok(script.includes(`var SEASONS = ${JSON.stringify(seasons)};`));
    // it runs in any browser that loads MFL: ES5, which the lint holds it to, and parses
    assert.doesNotThrow(() => new vm.Script(script));
});

test("the beta's teams and feedback, when set, are as the header reads them", () => {
    const versions = shipped();
    if ("betaTeams" in versions) {
        assert.ok(Array.isArray(versions.betaTeams), "betaTeams: a list, as [\"0001\"]");
        for (const team of versions.betaTeams) {
            assert.match(String(team), /^(\d{1,4}|guest)$/, `betaTeams: ${team} is no franchise id`);
        }
    }
    if ("betaFeedback" in versions) {
        assert.match(String(versions.betaFeedback), /^https:\/\//, "betaFeedback: an https link, or the beta shows none");
    }
});

// the commented-out settings below the versions are meant to be uncommented as they are
test("the header's commented-out beta settings can be uncommented as they stand", () => {
    const opened = HEADER.replace(/^(\s*)\/\/ (beta(?:Teams|Feedback): )/gm, "$1$2");
    assert.notEqual(opened, HEADER, "no commented-out beta settings found");
    const script = opened.match(/<script>([^<]*window\.fuadVersions = [^<]*)<\/script>/)[1];
    const window = {};
    vm.runInNewContext(script, {window});
    assert.deepEqual(Object.keys(window.fuadVersions), KNOWN);
});
