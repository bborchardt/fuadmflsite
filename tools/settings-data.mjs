// A version's lib/settings-data.js as it's published: the object its source reads from the settings
// files through Node, written out, as a browser can't read files (tools/build.mjs, and the preview tools).
//
//   node tools/settings-data.mjs v2     prints it
import {pathToFileURL} from "node:url";
import {join, resolve} from "node:path";

const REPO = resolve(import.meta.dirname, "..");

export async function settingsModule(version) {
    if (!/^v\d+$/.test(version)) {
        throw new Error(`not a version: ${version}`);
    }
    const {default: data} = await import(pathToFileURL(join(REPO, "site", version, "lib", "settings-data.js")).href);
    return `export default ${JSON.stringify(data)};\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
    process.stdout.write(await settingsModule(process.argv[2] || ""));
}
