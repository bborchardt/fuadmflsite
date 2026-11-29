// A test under another league's settings (docs/settings.md), in one of two ways:
//   withSettings  changes the live settings object for the time of `run`, for code that reads the
//                 settings when it's called (lib/payouts.js, lib/rounds.js)
//   underSettings runs a module body in a child process under a test league's settings line, for
//                 values lib/ fixes when it's imported (lib/rules.js ROOKIE_RANKED, SALARY_CAP)

import {execFileSync} from "node:child_process";
import settings from "../../site/v2/lib/settings.js";

// the friend's league's payouts, in dollars (tests/payouts-amounts.test.mjs)
export const DOLLAR_PAYOUTS = {
    payouts: {weeklyHighScore: 20, allPlayTop: [150, 100, 50], placeAmounts: [250, 200, 150, 100, 60, 60], divisionWinner: 100},
    "playoffs.allPlayTiesBy": "points"
};

// `changes`: {"payouts": {...}, "playoffs.allPlayTiesBy": "points"}, each path's value replaced whole.
// `run` may be async; the settings are put back once it settles.
export function withSettings(changes, run) {
    const undo = Object.entries(changes).map(([path, value]) => {
        const keys = path.split(".");
        const parent = keys.slice(0, -1).reduce((object, key) => object[key], settings);
        const key = keys[keys.length - 1];
        const before = parent[key];
        parent[key] = value;
        return () => {
            parent[key] = before;
        };
    });
    const restore = () => undo.reverse().forEach((put) => put());
    let result;
    try {
        result = run();
    } catch (error) {
        restore();
        throw error;
    }
    if (result && typeof result.then === "function") {
        return result.finally(restore);
    }
    restore();
    return result;
}

// What `script` (a module body that sets `out`) gives when league 99999's header has `line`. Imports
// in it are from the repository's root (`./site/v2/lib/rules.js`).
export function underSettings(line, script) {
    const body = `globalThis.window = {location: {pathname: "/", search: ""}}; let out; ${script}; console.log(JSON.stringify(out));`;
    const text = execFileSync(process.execPath, ["--input-type=module", "-e", body], {
        cwd: new URL("../..", import.meta.url),
        env: {...process.env, MFL_LEAGUE_ID: "99999", DRY_RUN: "true", MFL_SETTINGS: JSON.stringify(line)},
        encoding: "utf8"
    });
    return JSON.parse(text.trim().split("\n").pop());
}
