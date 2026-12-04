import {after, test} from "node:test";
import assert from "node:assert/strict";
import {existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import sharp from "sharp";
import {ICON_PIXELS, iconSources, stillIcon, updateIcons} from "../jobs/team-icons.mjs";
import {stillFile} from "../site/icon-still.js";
import {asArray} from "../site/v2/lib/mfl.js";

const colour = (background, width = 8, height = 8) => sharp({create: {width, height, channels: 3, background}}).png().toBuffer();
// red, then blue: an animated GIF's frames
const animated = async () => sharp([await colour("#ff0000"), await colour("#0000ff")], {join: {animated: true}}).gif().toBuffer();
const pixel = async (bytes) => [...(await sharp(bytes).raw().toBuffer()).subarray(0, 3)];

const dirs = [];
after(() => dirs.forEach((dir) => rmSync(dir, {recursive: true, force: true})));

test("an icon's still: its first frame, cropped square, small", async () => {
    const still = await stillIcon(await animated());
    const meta = await sharp(still, {pages: -1}).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.pages || 1, 1);
    assert.deepEqual([meta.width, meta.height], [ICON_PIXELS, ICON_PIXELS]);
    const [red, , blue] = await pixel(still);
    assert.ok(red > 200 && blue < 60, `first frame is red: ${red}, ${blue}`);
    // a wide picture keeps its middle
    const wide = await sharp({create: {width: 300, height: 100, channels: 3, background: "#00ff00"}})
        .composite([{input: await colour("#ff0000", 100, 100), left: 0, top: 0}]).png().toBuffer();
    const [r, g] = await pixel(await stillIcon(wide));
    assert.ok(g > 200 && r < 60);
    await assert.rejects(stillIcon(Buffer.from("<html>not a picture</html>")));
    // a picture in a format browsers don't show as an icon isn't made into a still
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>');
    await assert.rejects(stillIcon(svg), /the picture is svg/);
});

test("the league export's icons: web addresses only", () => {
    const sources = iconSources({franchises: {franchise: [
        {id: "0001", icon: "https://www44.myfantasyleague.com/fflnetdynamic2026/48571_franchise_icon0001.png"},
        {id: "0002", icon: ""},
        {id: "0003"},
        {id: "0004", icon: "javascript:alert(1)"},
        {id: "0005", icon: " http://example.com/a.jpg "}
    ]}}, asArray);
    assert.deepEqual([...sources], [
        ["0001", "https://www44.myfantasyleague.com/fflnetdynamic2026/48571_franchise_icon0001.png"],
        ["0005", "http://example.com/a.jpg"]
    ]);
    assert.equal(iconSources(null, asArray).size, 0);
});

test("stills are made when a picture is new or changed, and kept, whether it can't be read or is gone", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "fuad-icons-"));
    dirs.push(dataDir);
    const pictures = {"https://a.example/1.png": {bytes: await colour("#ff0000"), etag: '"r"'}, "https://a.example/2.gif": {bytes: await animated()}};
    const sent = [];
    const fetchImpl = async (url, init) => {
        sent.push({url, headers: init.headers});
        const picture = pictures[url];
        if (typeof picture === "number") {
            return new Response("", {status: picture});
        }
        if (picture.etag && init.headers["If-None-Match"] === picture.etag) {
            return new Response(null, {status: 304});
        }
        return new Response(picture.bytes, {headers: picture.etag ? {ETag: picture.etag} : {}});
    };
    const sources = new Map([["0001", "https://a.example/1.png"], ["0002", "https://a.example/2.gif"]]);
    const update = (options = {}) => updateIcons({sources, dataDir, userAgent: "league-site-icons", fetchImpl, spacing: 0, ...options});
    const file = (team) => join(dataDir, "data", "icons", stillFile(team, sources.get(team) || `https://a.example/${Number(team)}.gif`));

    let result = await update();
    assert.deepEqual(result.written, ["0001", "0002"]);
    assert.ok(existsSync(file("0001")) && existsSync(file("0002")));
    assert.deepEqual(JSON.parse(readFileSync(join(dataDir, "icon-sources.json"), "utf8")),
        {"0001": {url: "https://a.example/1.png", etag: '"r"'}, "0002": {url: "https://a.example/2.gif"}});
    // nothing of the job's goes with the request
    assert.deepEqual(sent[0].headers, {"User-Agent": "league-site-icons"});

    // the next day: the first answered 304, the second the same picture again
    sent.length = 0;
    result = await update();
    assert.deepEqual([result.written, result.failed, result.knownChanged], [[], [], false]);
    assert.equal(sent[0].headers["If-None-Match"], '"r"');

    // a re-upload at the same address, and a picture that's gone
    pictures["https://a.example/1.png"] = {bytes: await colour("#0000ff"), etag: '"b"'};
    pictures["https://a.example/2.gif"] = 404;
    const before = readFileSync(file("0002"));
    result = await update();
    assert.deepEqual(result.written, ["0001"]);
    // gone until its owner changes it
    // a warning the first time: it may pass
    assert.deepEqual(result.failed, [{team: "0002", reason: "HTTP 404", again: false, had: true}]);
    assert.ok(readFileSync(file("0002")).equals(before));
    assert.ok((await pixel(readFileSync(file("0001"))))[2] > 200);

    // a still the job didn't make (deleted by hand) is made again, though MFL says 304; the picture
    // that's gone fails again, the commissioner's now
    rmSync(file("0001"));
    result = await update();
    assert.deepEqual(result.written, ["0001"]);
    assert.deepEqual(result.failed, [{team: "0002", reason: "HTTP 404", again: true, had: true}]);

    // an owner who took their icon away: its still stays, for a past season's page that names it
    sources.delete("0002");
    result = await update();
    assert.ok(existsSync(file("0002")));
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dataDir, "icon-sources.json"), "utf8"))), ["0001"]);
    // a dry run writes nothing
    pictures["https://a.example/1.png"] = {bytes: await colour("#00ff00"), etag: '"g"'};
    const blue = readFileSync(file("0001"));
    result = await update({write: false});
    assert.deepEqual(result.written, ["0001"]);
    assert.ok(readFileSync(file("0001")).equals(blue));

    // too large to take, though the reply doesn't say its length
    pictures["https://a.example/1.png"] = {bytes: new ReadableStream({
        pull(controller) {
            controller.enqueue(new Uint8Array(1024 * 1024));
        }
    }), etag: '"big"'};
    result = await update();
    assert.deepEqual(result.failed, [{team: "0001", reason: "larger than the job takes", again: false, had: true}]);
    // a picture the job doesn't make a still of
    pictures["https://a.example/1.png"] = {bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'), etag: '"svg"'};
    result = await update();
    assert.equal(result.failed[0].again, true);
    assert.match(result.failed[0].reason, /svg/);
    // a busy server may answer tomorrow
    pictures["https://a.example/1.png"] = 503;
    result = await update();
    assert.deepEqual(result.failed, [{team: "0001", reason: "HTTP 503", again: true, had: true}]);
    // one that reads again clears the count: the next failure is a warning
    pictures["https://a.example/1.png"] = {bytes: await colour("#ff00ff"), etag: '"m"'};
    result = await update();
    assert.deepEqual([result.written, result.failed], [["0001"], []]);
    assert.equal(JSON.parse(readFileSync(join(dataDir, "icon-sources.json"), "utf8"))["0001"].failed, undefined);
    // a request that fails outright, with the code Node gives under it
    pictures["https://a.example/1.png"] = {get bytes() {
        throw new TypeError("fetch failed", {cause: Object.assign(new Error("Connect Timeout Error"), {code: "UND_ERR_CONNECT_TIMEOUT"})});
    }};
    result = await update();
    assert.deepEqual(result.failed, [{team: "0001", reason: "fetch failed: UND_ERR_CONNECT_TIMEOUT", again: false, had: true}]);
    assert.ok(existsSync(file("0001")));
});

test("a new address has its own still, the earlier one's kept for the pages that name it", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "fuad-icons-"));
    dirs.push(dataDir);
    const icons = join(dataDir, "data", "icons");
    mkdirSync(icons, {recursive: true});
    const earlier = stillFile("0001", "https://a.example/old.png");
    writeFileSync(join(icons, earlier), await stillIcon(await colour("#ff0000")));
    writeFileSync(join(dataDir, "icon-sources.json"), JSON.stringify({"0001": {url: "https://a.example/old.png", etag: '"r"'}}));
    const sent = [];
    const update = (fetchImpl) => updateIcons({sources: new Map([["0001", "https://a.example/new.png"]]), dataDir, userAgent: "x", spacing: 0, fetchImpl});
    // the earlier address's validators aren't the new one's
    let result = await update(async (url, init) => {
        sent.push(init.headers);
        return new Response(null, {status: 404});
    });
    assert.equal(sent[0]["If-None-Match"], undefined);
    assert.deepEqual(result.written, []);
    result = await update(async () => new Response(await colour("#0000ff"), {headers: {ETag: '"r"'}}));
    assert.deepEqual(result.written, ["0001"]);
    assert.deepEqual(readdirSync(icons).sort(), [earlier, stillFile("0001", "https://a.example/new.png")].sort());
    // a new address that fails twice is the commissioner's the second time
    const failing = async () => (await updateIcons({sources: new Map([["0001", "https://a.example/newer.png"]]), dataDir, userAgent: "x", spacing: 0,
        fetchImpl: async () => new Response(null, {status: 404})})).failed[0].again;
    assert.deepEqual([await failing(), await failing()], [false, true]);
    // a still named for its team alone is cleared
    writeFileSync(join(icons, "0001.webp"), await stillIcon(await colour("#ff0000")));
    result = await update(async () => new Response(null, {status: 304}));
    assert.deepEqual(result.cleared, ["0001.webp"]);
    assert.ok(!existsSync(join(icons, "0001.webp")));
});

test("a still's name is its team's and its upload's, the same however the address is spaced", () => {
    assert.match(stillFile("0001", "https://a.example/1.png"), /^0001-[0-9a-f]{8}\.webp$/);
    assert.equal(stillFile("0001", " https://a.example/1.png "), stillFile("0001", "https://a.example/1.png"));
    assert.notEqual(stillFile("0001", "https://a.example/2.png"), stillFile("0001", "https://a.example/1.png"));
    // pinned: the job's names and v2's must agree, and members' lists ask for these
    assert.equal(stillFile("0001", "https://www.myfantasyleague.com/fflnetdynamic2026/48571_franchise_icon0001.png"), "0001-98c03676.webp");
});

// MFL's pages write each team as `new Franchise(id, name, division, icon, logo, abbrev)`, JavaScript
// strings that v2 reads as `franchiseDatabase`
const pageIcons = (html) => new Map([...html.matchAll(/new Franchise\('(\d{4})',\s*'(?:[^'\\]|\\.)*',\s*'[^']*'\s*,\s*'((?:[^'\\]|\\.)*)'/g)]
    .map(([, team, icon]) => [team, icon.replace(/\\(.)/g, "$1")]));

test("a page's icon addresses name the same stills as the league export's, on each saved stage", () => {
    const stages = join(import.meta.dirname, "fixtures", "pages", "stages");
    let compared = 0;
    for (const stage of readdirSync(stages)) {
        for (const league of readdirSync(join(stages, stage))) {
            const exported = join(stages, stage, league, "exports", "league.json");
            const pages = join(stages, stage, league, "member");
            if (!existsSync(exported) || !existsSync(pages)) {
                continue;
            }
            const sources = iconSources(JSON.parse(readFileSync(exported, "utf8")).league, asArray);
            for (const page of readdirSync(pages).filter((name) => name.endsWith(".html"))) {
                for (const [team, icon] of pageIcons(readFileSync(join(pages, page), "utf8"))) {
                    if (sources.has(team)) {
                        assert.equal(stillFile(team, icon), stillFile(team, sources.get(team)), `${stage}/${league}/${page} ${team}`);
                        compared++;
                    }
                }
            }
        }
    }
    assert.ok(compared > 20, `only ${compared} compared`);
});
