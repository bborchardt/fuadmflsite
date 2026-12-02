// site/start.js as it's published: with each listed league's seasons and the version each season's
// settings file names (settings/<league>/<season>.json), which it picks a page's version from
// (tools/build.mjs, and the preview tools).
//
//   node tools/start.mjs     prints it
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join, resolve} from "node:path";

const REPO = resolve(import.meta.dirname, "..");
const EMPTY = "var SEASONS = {};";
const UNLISTED = /var UNLISTED = "v\d+";/;

export function seasonVersions(root = REPO) {
    const folder = join(root, "settings");
    const seasons = {};
    for (const id of existsSync(folder) ? readdirSync(folder).filter((name) => /^\d+$/.test(name)) : []) {
        for (const name of readdirSync(join(folder, id))) {
            const season = (/^(\d{4})\.json$/.exec(name) || [])[1];
            if (season) {
                seasons[id] = seasons[id] || {};
                seasons[id][season] = JSON.parse(readFileSync(join(folder, id, name), "utf8")).rules;
            }
        }
    }
    return seasons;
}

// a test league's: its settings line needs a version that reads settings
export function newestWithSettings(root = REPO) {
    const versions = readdirSync(join(root, "site")).filter((name) => /^v\d+$/.test(name) && existsSync(join(root, "site", name, "lib", "settings-data.js")));
    return versions.sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).pop();
}

export function startScript(root = REPO) {
    const source = readFileSync(join(root, "site", "start.js"), "utf8");
    if (!source.includes(EMPTY) || !UNLISTED.test(source)) {
        throw new Error(`site/start.js has no "${EMPTY}" or UNLISTED to fill`);
    }
    return source.replace(EMPTY, `var SEASONS = ${JSON.stringify(seasonVersions(root))};`)
        .replace(UNLISTED, `var UNLISTED = ${JSON.stringify(newestWithSettings(root))};`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
    process.stdout.write(startScript());
}
