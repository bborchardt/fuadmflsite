// The NFL data hub (docs/design.md: NFL data): data every league's site reads and no league owns,
// published to its own repository's GitHub Pages (bborchardt/fuad-nfl-data), so publishing never
// redeploys the site. The hub's workflow calls .github/workflows/nfl-data.yml, which runs this with
// this repository's code. Each source (the NFL contracts, the dynasty values, the usage stats) writes its own versioned
// files; as a deploy replaces the whole site, a run republishes every file, keeping as it was any
// whose source failed, an index.json saying when each last changed, and a page crediting each source.
//
// Environment, run as a script:
//   NFL_DATA_HUB    the hub's Pages address, e.g. https://bborchardt.github.io/fuad-nfl-data/
//   OUT_DIR         where to write the site the workflow publishes
//   DRY_RUN         "true" on a run that publishes nothing, which a source may not ask its own source on
//   GITHUB_OUTPUT   set by GitHub Actions; receives changed=true|false and failed=true|false

import {appendFileSync, mkdirSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {pathToFileURL} from "node:url";
import * as nflContracts from "./nfl-contracts.mjs";
import * as nflValues from "./nfl-values.mjs";
import * as nflUsage from "./nfl-usage.mjs";
import {networkError} from "./network-error.mjs";

export const SOURCES = [nflContracts, nflValues, nflUsage];
export const INDEX = "index.json";
export const PAGE = "index.html";

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"})[c]);

// the hub's page: plain HTML, with no script, crediting each source's data to whom it's from
export function creditsPage(sources) {
    const lines = sources.flatMap((source) => source.CREDITS).map(({what, by}) =>
        `<li>${esc(what)}: ${by.map(([name, url]) => `<a href="${esc(url)}">${esc(name)}</a>`).join(", ")}</li>`);
    return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>NFL data</title></head>
<body>
<h1>NFL data</h1>
<p>Data the league sites read, published each morning. It comes from:</p>
<ul>
${lines.join("\n")}
</ul>
</body>
</html>
`;
}

// the hub's copy of a file: its text, null when it isn't there (404), or a throw for anything else, as a
// hub that can't be read can't be republished without losing what's on it
async function hubFile(url, fetchImpl, now) {
    // past the CDN's copy, which may be up to 10 minutes behind the last deploy
    const response = await fetchImpl(`${url}?t=${now.getTime()}`, {signal: AbortSignal.timeout(60000)}).catch((error) => {
        throw new Error(`Couldn't read the hub's ${url}: ${networkError(error)}`);
    });
    if (response.status === 404) {
        return null;
    }
    if (!response.ok) {
        throw new Error(`Couldn't read the hub's ${url}: HTTP ${response.status}`);
    }
    return response.text();
}

// {files: Map(path → text), changed, failed: [message]}: the hub's files as they should be published
export async function build({hub, sources = SOURCES, fetchImpl = fetch, now = new Date(), log = console.log, dryRun = false}) {
    const indexText = await hubFile(`${hub}${INDEX}`, fetchImpl, now);
    const index = indexText === null ? {files: {}} : JSON.parse(indexText);
    if (!index || !index.files || typeof index.files !== "object" || Array.isArray(index.files)) {
        throw new Error(`The hub's ${INDEX} isn't as this job writes it`);
    }
    const written = new Set(sources.flatMap((source) => source.FILES));
    const files = new Map();
    const entries = {};
    let changed = indexText === null;
    for (const [path, entry] of Object.entries(index.files)) {
        // a file no source writes any more is retired
        if (!written.has(path)) {
            log(`Retiring ${path}.`);
            changed = true;
            continue;
        }
        const text = await hubFile(`${hub}${path}`, fetchImpl, now);
        if (text === null) {
            throw new Error(`The hub's ${INDEX} lists ${path}, which isn't there`);
        }
        files.set(path, text);
        entries[path] = entry;
    }
    // a page that names a source no longer, or not yet, is published again
    const page = creditsPage(sources);
    if (await hubFile(`${hub}${PAGE}`, fetchImpl, now) !== page) {
        changed = true;
    }
    files.set(PAGE, page);
    const failed = [];
    for (const source of sources) {
        try {
            const made = await source.make({now, fetchImpl, published: {...entries}, current: new Map(files), dryRun});
            const differ = Object.entries(made.files).filter(([path, text]) => files.get(path) !== text);
            for (const [path, text] of differ) {
                files.set(path, text);
                entries[path] = {source: source.NAME, updated: now.toISOString()};
            }
            changed = changed || differ.length > 0;
            log(`${source.NAME}: ${made.summary}, ${differ.length ? `${differ.map(([path]) => path).join(", ")} changed` : "unchanged"}.`);
            // a source that failed in part: a file it didn't make stays as the hub has it, and its
            // message says what it published without
            for (const message of made.failed || []) {
                failed.push(`${source.NAME}: ${message}`);
                log(`${source.NAME} failed in part: ${message}`);
            }
        } catch (error) {
            // its files stay as the hub has them
            failed.push(`${source.NAME}: ${error.message}`);
            log(`${source.NAME} failed, so its files stay as they are: ${error.message}`);
        }
    }
    // a hub with no index is published afresh only whole: one that only seemed empty (Pages answering
    // 404 for a moment) would otherwise lose a failed source's files
    if (indexText === null && failed.length) {
        changed = false;
        log("The hub has no index and a source failed, so nothing is published.");
    }
    const sorted = Object.fromEntries(Object.keys(entries).sort().map((path) => [path, entries[path]]));
    files.set(INDEX, `${JSON.stringify({files: sorted}, null, 2)}\n`);
    return {files, changed, failed};
}

export function write(outDir, files) {
    for (const [path, text] of files) {
        mkdirSync(dirname(join(outDir, path)), {recursive: true});
        writeFileSync(join(outDir, path), text);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const hub = process.env.NFL_DATA_HUB;
    const outDir = process.env.OUT_DIR;
    if (!hub || !hub.endsWith("/") || !outDir) {
        throw new Error("NFL_DATA_HUB (ending in /) and OUT_DIR must be set");
    }
    const {files, changed, failed} = await build({hub, dryRun: process.env.DRY_RUN === "true"});
    write(outDir, files);
    for (const message of failed) {
        console.error(`::error title=NFL data::${message}`);
    }
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nfailed=${failed.length > 0}\n`);
    }
}
