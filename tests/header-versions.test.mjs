import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import vm from "node:vm";

// The versions at the top of MFL's header (mfl/message-header.html), as the commissioner edits and pastes
// them: tools/verify/header.py sets its own in each case, so only this reads the ones that ship
const HEADER = readFileSync(new URL("../mfl/message-header.html", import.meta.url), "utf8");
const KNOWN = ["default", "beta", "older", "betaTeams", "betaFeedback"];

function shipped() {
    const script = HEADER.match(/<script>([^<]*window\.fuadVersions = [^<]*)<\/script>/);
    assert.ok(script, "window.fuadVersions not found in the header");
    const window = {};
    vm.runInNewContext(script[1], {window});
    return window.fuadVersions;
}

test("the header's versions name only known settings, each a published version or null", () => {
    const versions = shipped();
    assert.equal(typeof versions, "object");
    assert.deepEqual(Object.keys(versions).filter((key) => !KNOWN.includes(key)), [], "a setting the header doesn't read");
    for (const key of ["default", "beta", "older"]) {
        const value = versions[key];
        assert.ok(key in versions, `${key} missing: write null for none`);
        if (value !== null) {
            assert.match(String(value), /^v\d+$/, `${key}: a version as "v2", or null`);
            assert.ok(existsSync(new URL(`../site/${value}/fuad.js`, import.meta.url)), `${key}: no site/${value}/ to load`);
        }
    }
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
