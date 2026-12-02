// This version's defaults (defaults.json) and the leagues' settings files, as {defaults, leagues: {id:
// {season: values}}} (docs/settings.md): a season's copy in this version's format
// (<season>.<version>.json), which this version runs as a beta, else its file if it names this
// version, else null: the season has a file, which this version can't read.
// Published, this file is replaced by that object itself (tools/build.mjs); run from the repo (tests,
// the daily job), Node reads the files. Older iPhones can't import JSON as a module.

const fs = globalThis.process && globalThis.process.getBuiltinModule && globalThis.process.getBuiltinModule("node:fs");

const version = new URL("..", import.meta.url).pathname.split("/").filter(Boolean).pop();
const root = new URL("../../../settings/", import.meta.url);
const read = (url) => JSON.parse(fs.readFileSync(url, "utf8"));

const leagues = {};
// none at all is a repo with no listed league, whose leagues are all test leagues
const ids = fs.existsSync(root) ? fs.readdirSync(root, {withFileTypes: true}).filter((entry) => entry.isDirectory()).map((entry) => entry.name) : [];
ids.filter((id) => /^\d+$/.test(id)).forEach((id) => {
    const names = fs.readdirSync(new URL(`${id}/`, root));
    names.forEach((name) => {
        const season = (/^(\d{4})\.json$/.exec(name) || [])[1];
        if (!season) {
            return;
        }
        const {rules, ...values} = read(new URL(`${id}/${name}`, root));
        const copy = `${season}.${version}.json`;
        leagues[id] = leagues[id] || {};
        const copied = names.includes(copy) ? read(new URL(`${id}/${copy}`, root)) : null;
        // a copy's version is in its name: a `rules` left in it isn't a setting
        if (copied) {
            delete copied.rules;
        }
        leagues[id][season] = copied || (rules === version ? values : null);
    });
});

const defaults = read(new URL("../defaults.json", import.meta.url));
// listed leagues' values belong in settings/, where every version that names them finds them
if ("defaults" in defaults || "leagues" in defaults) {
    throw new Error(`site/${version}/defaults.json holds "defaults" or "leagues": a listed league's values go in settings/<league>/<season>.json (docs/settings.md)`);
}

export default {defaults, leagues};
