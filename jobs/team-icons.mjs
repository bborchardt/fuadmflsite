// Each team's icon as a small still for v2's lists (docs/design.md): MFL serves the picture an owner
// uploaded, often hundreds of KB and sometimes animated, for a spot 26–34px wide. The job keeps a
// square first frame of each in league-data's data/icons/, published with the site, named for the
// upload (site/icon-still.js). Each is kept, so a past season's site, whose page names the icon a
// team had then, finds its still; a list with none for its icon shows the upload.

import {existsSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync} from "node:fs";
import {join} from "node:path";
import sharp from "sharp";
import {withCause} from "./network-error.mjs";
// the name the job and every version's lists agree on, so not a version's lib/
import {stillFile} from "../site/icon-still.js";

// the largest spot, 34px, on a 3x screen
export const ICON_PIXELS = 96;
export const MAX_ICON_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 30000;
// most pictures are on MFL's servers, which throttle bursts
const SPACING_MS = 1000;
// what a picture may decode to: a few times the largest a phone takes, well short of a bomb
const MAX_INPUT_PIXELS = 40_000_000;

// {team: address} from the league export, for teams whose icon is a web address
export function iconSources(league, asArray) {
    const sources = new Map();
    for (const team of asArray(((league || {}).franchises || {}).franchise)) {
        const icon = team && typeof team.icon === "string" ? team.icon.trim() : "";
        if (team.id && /^https?:\/\//i.test(icon)) {
            sources.set(team.id, icon);
        }
    }
    return sources;
}

// the formats an owner's picture is made into a still from: what browsers show as a team icon. Others
// (SVG, HEIF, TIFF…) would take bytes from anywhere through sharp's less used decoders.
export const ICON_FORMATS = new Set(["jpeg", "png", "gif", "webp"]);

// the picture's first frame, centred and cropped square, as WebP (iOS 14 shows it)
export async function stillIcon(bytes) {
    const {format} = await sharp(bytes, {limitInputPixels: MAX_INPUT_PIXELS}).metadata();
    if (format && !ICON_FORMATS.has(format)) {
        throw Object.assign(new Error(`the picture is ${format}, which the job doesn't make a still of`), {lasting: true});
    }
    if (!format) {
        // an error page in its place, as often as a broken picture
        throw new Error("not a picture sharp knows");
    }
    return sharp(bytes, {pages: 1, limitInputPixels: MAX_INPUT_PIXELS})
        .rotate()
        .resize(ICON_PIXELS, ICON_PIXELS, {fit: "cover", position: "centre"})
        .webp({quality: 80})
        .toBuffer();
}

async function download(url, known, userAgent, fetchImpl) {
    // a picture can be anywhere an owner found it: nothing of the job's (its session, its name
    // registered with MFL) goes with the request
    const headers = {"User-Agent": userAgent};
    if (known && known.url === url && known.etag) {
        headers["If-None-Match"] = known.etag;
    }
    if (known && known.url === url && known.lastModified) {
        headers["If-Modified-Since"] = known.lastModified;
    }
    const response = await fetchImpl(url, {headers, signal: AbortSignal.timeout(TIMEOUT_MS)});
    if (response.status === 304) {
        return {unchanged: true};
    }
    if (!response.ok) {
        // gone until the owner changes it; any other refusal may pass
        throw Object.assign(new Error(`HTTP ${response.status}`), {lasting: [404, 410].includes(response.status)});
    }
    if (Number(response.headers.get("content-length")) > MAX_ICON_BYTES) {
        throw Object.assign(new Error("larger than the job takes"), {lasting: true});
    }
    // counted as it comes, as a reply needn't say its length
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body || []) {
        size += chunk.length;
        if (size > MAX_ICON_BYTES) {
            throw Object.assign(new Error("larger than the job takes"), {lasting: true});
        }
        chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    return {bytes, etag: response.headers.get("etag"), lastModified: response.headers.get("last-modified")};
}

// Brings data/icons/ up to date with `sources`: a team's still named for its upload
// (site/icon-still.js), none ever removed. `known` (icon-sources.json) is each picture's address and
// its validators, so an unchanged one is answered 304 and not re-made; a re-upload keeps its address,
// so the address alone can't tell. A picture that can't be read is in `failed`, `lasting` when it
// won't be read until its owner changes it. Writes nothing when `write` is false.
export async function updateIcons({sources, dataDir, userAgent, fetchImpl = fetch, write = true, spacing = SPACING_MS}) {
    const dir = join(dataDir, "data", "icons");
    const knownFile = join(dataDir, "icon-sources.json");
    const known = existsSync(knownFile) ? JSON.parse(readFileSync(knownFile, "utf8")) : {};
    const next = {};
    const result = {written: [], failed: [], cleared: []};
    let first = true;
    for (const [team, url] of sources) {
        if (!first) {
            await new Promise((resolve) => setTimeout(resolve, spacing));
        }
        first = false;
        const file = join(dir, stillFile(team, url));
        const had = existsSync(file);
        try {
            const got = await download(url, had ? known[team] : null, userAgent, fetchImpl);
            if (got.unchanged) {
                next[team] = known[team];
                continue;
            }
            const still = await stillIcon(got.bytes);
            next[team] = {url, ...(got.etag ? {etag: got.etag} : {}), ...(got.lastModified ? {lastModified: got.lastModified} : {})};
            if (!had || !readFileSync(file).equals(still)) {
                result.written.push(team);
                if (write) {
                    mkdirSync(dir, {recursive: true});
                    writeFileSync(file, still);
                }
            }
        } catch (error) {
            result.failed.push({team, reason: withCause(error), lasting: Boolean(error.lasting), had});
            if (known[team]) {
                next[team] = known[team];
            }
        }
    }
    // <team>.webp: stills from before they were named for the upload, which nothing asks for
    for (const file of existsSync(dir) ? readdirSync(dir).filter((name) => /^\d{4}\.webp$/.test(name)) : []) {
        result.cleared.push(file);
        if (write) {
            rmSync(join(dir, file));
        }
    }
    const text = JSON.stringify(next, null, 2) + "\n";
    result.knownChanged = text !== (existsSync(knownFile) ? readFileSync(knownFile, "utf8") : "{}\n");
    if (write && result.knownChanged) {
        writeFileSync(knownFile, text);
    }
    return result;
}

// The chore: the stills of the team icons v2's lists show. A picture that won't become a still is its
// owner's to change, so the commissioner's, each team's item kept while it lasts; one that may be read
// tomorrow is a warning. Either way lists show the upload.
export async function run(ctx, {league}) {
    const {lib, session, dryRun, dataDir, repo, repoName, choreLog, forCommissioner, warning} = ctx;
    const {asArray} = lib.mfl;
    const names = new Map(asArray(((league || {}).franchises || {}).franchise).map((team) => [team.id, team.name]));
    const named = (teams) => teams.map((team) => names.get(team) || team).join(", ");
    const sources = iconSources(league, asArray);
    const {written, failed, cleared, knownChanged} = await updateIcons({
        sources, dataDir, userAgent: `${repoName || "league-site"}-icons${repo ? ` (github.com/${repo})` : ""}`, write: !dryRun,
        // a picture on MFL's servers counts in the run's requests to MFL
        fetchImpl: session.countedFetch()
    });
    if (written.length) {
        choreLog(`${dryRun ? "Dry run: would update" : "Updated"} the team icons of ${named(written)}.`);
    }
    for (const {team, reason, lasting, had} of failed) {
        const text = `Team icons: ${named([team])}'s icon (${sources.get(team)}) can't be made into a still for lists (${reason}), so they show ${had ? "its earlier still" : "the picture as uploaded"}`;
        if (lasting) {
            forCommissioner(`${text}. A JPEG, PNG, GIF or WebP under ${MAX_ICON_BYTES / 1024 / 1024} MB, at an address that answers, fixes it.`, `Team icons: ${team}`);
        } else {
            warning(`${text} today. Nothing to do if the next run makes it.`);
        }
    }
    const files = written.length > 0 || cleared.length > 0;
    return {changed: !dryRun && (files || knownChanged), publish: !dryRun && files};
}

// icon stills on league-data that the site doesn't have, as for snapshots
export async function toPublish({dataDir, pagesData, userAgent, log}) {
    const dir = join(dataDir, "data", "icons");
    const stale = [];
    for (const file of existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".webp")) : []) {
        try {
            const response = await fetch(new URL(`icons/${file}`, pagesData), {headers: {"User-Agent": userAgent}, cache: "no-store"});
            if (response.status === 404 || (response.ok && !Buffer.from(await response.arrayBuffer()).equals(readFileSync(join(dir, file))))) {
                stale.push(file);
            }
        } catch (error) {
            log(`Couldn't check whether icons/${file} is published (${withCause(error)}); will check again tomorrow.`);
        }
    }
    return stale;
}
