// The manual-run inputs of a league repository's daily.yml (bborchardt/fuad-league's) apply only to a
// dry run, so the chores' step that refuses them on a real run (chores.yml) must know each one, or a
// new input is silently ignored. This repository's daily.yml has the same inputs, passed the same way,
// so it stands in for a league's here; a league's copy that adds one needs it added here too.

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";

const read = (name) => readFileSync(join(import.meta.dirname, "..", ".github", "workflows", name), "utf8");
const caller = read("daily.yml");
const chores = read("chores.yml");

test("the real run's refusal names every manual-run input but Dry run, as the chores get it", () => {
    const inputs = /workflow_dispatch:\n {4}inputs:\n([\s\S]*?)\n\S/.exec(caller);
    assert.ok(inputs, "daily.yml's workflow_dispatch inputs");
    const names = [...inputs[1].matchAll(/^ {6}([a-z_]+):$/gm)].map(([, name]) => name).filter((name) => name !== "dry_run");
    assert.ok(names.length >= 7, names.join());
    const step = /- name: Refuse a dry run's inputs on a real run\n([\s\S]*?)\n {6}- /.exec(chores);
    assert.ok(step, "chores.yml's refusal step");
    const loop = (/for pair in ([^;]+);/.exec(step[1]) || [])[1] || "";
    const checked = new Map(loop.trim().split(/\s+/).map((pair) => pair.split(":")));
    for (const name of names) {
        // the chores' input daily.yml passes it as
        const passed = (new RegExp(`^ {6}([a-z_]+): \\$\\{\\{ inputs\\.${name}\\b`, "m").exec(caller) || [])[1];
        assert.ok(passed, `${name} is passed to the chores`);
        const variable = (new RegExp(`^ {10}([A-Z_]+): \\$\\{\\{ inputs\\.${passed}\\b`, "m").exec(step[1]) || [])[1];
        assert.ok(variable, `${name} (${passed}) is passed to the refusal step`);
        assert.ok(checked.has(variable), `${name} (${variable}) is checked by the refusal step`);
    }
});

test("the chores take every input they read, and daily.yml passes each chore's variable", () => {
    const declared = [...(/workflow_call:\n {4}inputs:\n([\s\S]*?)\n {4}secrets:/.exec(chores) || [])[1].matchAll(/^ {6}([a-z_]+):$/gm)].map(([, name]) => name);
    const read = [...new Set([...chores.matchAll(/inputs\.([a-z_]+)/g)].map(([, name]) => name))];
    assert.deepEqual(read.filter((name) => !declared.includes(name)), [], "read but not declared");
    for (const variable of ["MFL_LEAGUE_ID", "MFL_HOST", "JOB_BETA", "DROP_PENALTIES", "CONTRACT_YEARS", "PAYOUTS", "RFA_SALARIES", "BACKUP_STARTERS", "IR_ACTIVATIONS", "PAGES_DATA_URL", "DATA_REPOSITORY"]) {
        assert.match(caller, new RegExp(`\\$\\{\\{ vars\\.${variable} \\}\\}`), variable);
    }
    assert.doesNotMatch(chores, /vars\./, "the chores take the caller's variables as inputs");
});
