// This version's defaults (defaults.json) and the leagues' settings files that name it
// (settings/<league>/<season>.json, docs/settings.md), as {defaults, leagues: {id: {season: values}}}.
// Published, this file is replaced by that object itself (tools/build.mjs); run from the repo (tests,
// the daily job), Node reads the files. Older iPhones can't import JSON as a module.

const fs = globalThis.process && globalThis.process.getBuiltinModule && globalThis.process.getBuiltinModule("node:fs");

const version = new URL("..", import.meta.url).pathname.split("/").filter(Boolean).pop();
const root = new URL("../../../settings/", import.meta.url);
const read = (url) => JSON.parse(fs.readFileSync(url, "utf8"));

const leagues = {};
fs.readdirSync(root).filter((id) => /^\d+$/.test(id)).forEach((id) => {
    fs.readdirSync(new URL(`${id}/`, root)).forEach((name) => {
        const season = (/^(\d{4})\.json$/.exec(name) || [])[1];
        if (!season) {
            return;
        }
        const {rules, ...values} = read(new URL(`${id}/${name}`, root));
        if (rules === version) {
            leagues[id] = leagues[id] || {};
            leagues[id][season] = values;
        }
    });
});

export default {defaults: read(new URL("../defaults.json", import.meta.url)), leagues};
