// The daily job end to end, against tests/fixtures/fake-mfl.mjs in place of MFL: which chores run when
// another fails, what's held, what's posted, and what the run leaves for GitHub and the chore log.

import {after, test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import sharp from "sharp";
import {stillFile} from "../site/icon-still.js";
import {keptReport} from "../jobs/injury-reports.mjs";
import {asArray} from "../site/v2/lib/mfl.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const at = (iso) => Date.parse(iso) / 1000;
// week 1 kicks off Thursday 10 Sep 2026; the trade deadline (week 12) on 26 Nov
const WEEK1 = at("2026-09-11T00:20:00Z");
const MID_SEASON = "2026-10-24T12:00:00Z";
const DROPPED = at("2026-10-23T16:00:00Z");
const SNAPSHOT_2025 = '{"season":2025}\n';

// two teams of 23: Alpha's QB at `alphaSalary`; Beta dropped Gordon ($10, 2 years: an $8 penalty) and
// Alpha dropped Mixon ($1, 1 year: $1)
function league({alphaSalary = 100} = {}) {
    const players = [{id: "4", name: "Gordon, Ollie", position: "RB", team: "MIA"}, {id: "5", name: "Mixon, Joe", position: "RB", team: "HOU"}];
    const roster = (team, first) => Array.from({length: 23}, (_, i) => {
        const id = String(first + i);
        players.push({id, name: `Player, ${team}${i}`, position: "WR", team: "BUF"});
        return {id, salary: i === 0 && team === "A" ? String(alphaSalary) : "1", contractYear: "1", status: "ROSTER"};
    });
    const rosters = {franchise: [{id: "0001", player: roster("A", 100)}, {id: "0002", player: roster("B", 200)}]};
    return {
        players: {player: players},
        league: {lastRegularSeasonWeek: "14", endWeek: "17", franchises: {franchise: [{id: "0001", name: "Alpha"}, {id: "0002", name: "Beta"}]}},
        rosters,
        salaryAdjustments: {},
        transactions: {transaction: [
            {type: "FREE_AGENT", franchise: "0002", transaction: "|4,", timestamp: String(DROPPED)},
            {type: "FREE_AGENT", franchise: "0001", transaction: "|5,", timestamp: String(DROPPED)}
        ]},
        freeAgents: {leagueUnit: {player: [{id: "4", salary: "10", contractYear: "2"}, {id: "5", salary: "1", contractYear: "1"}]}},
        weeklyResults: {},
        // a full report, as MFL gives in season, of players on no roster
        injuries: {injury: Array.from({length: 50}, (_, i) => ({id: String(9000 + i), status: "Questionable"}))},
        draftResults: {}
    };
}

// an hour before DROPPED, so each add's hour to post its length has closed by MID_SEASON
const ADDED = DROPPED - 3600;

// `exports` with two adds waiting for a length: Beta picked up Olave as a free agent and posted
// "Olave: 3 years"; Alpha won Waddle by blind bid, its comment on MFL's processed waivers page
function withAdds(exports, {post = "Olave: 3 years"} = {}) {
    const rosters = structuredClone(exports.rosters);
    rosters.franchise[1].player.push({id: "300", salary: "1", contractYear: "0", status: "ROSTER"});
    rosters.franchise[0].player.push({id: "301", salary: "4", contractYear: "0", status: "ROSTER"});
    return {
        ...exports,
        players: {player: [...exports.players.player, {id: "300", name: "Olave, Chris", position: "WR", team: "NOS"}, {id: "301", name: "Waddle, Jaylen", position: "WR", team: "MIA"}]},
        rosters,
        transactions: {transaction: [
            ...exports.transactions.transaction,
            {type: "FREE_AGENT", franchise: "0002", transaction: "300,|", timestamp: String(ADDED)},
            {type: "BBID_WAIVER", franchise: "0001", transaction: "301,|4.00|", timestamp: String(ADDED)}
        ]},
        messageBoard: {thread: [{id: "7001", subject: "Contract lengths", lastPostTime: String(ADDED + 600)}]},
        messageBoardThread: {post: post ? [{franchise: "0002", postTime: String(ADDED + 600), body: post}] : []}
    };
}
const waiversPage = (comment) => `<a href="#">Logout</a><table class="report"><tr><th>Original Waiver Request</th></tr>
<tr><td>1</td><td><a class="franchise_0001" href="#">Alpha</a></td><td>Waddle, Jaylen MIA WR ($4.00)</td><td>None</td>
<td>Add Waddle, Jaylen MIA WR for $4.00 and drop None<br />Submitted Fri Oct 23 9:00:00 a.m. CT 2026<br />${comment ? `Comments: ${comment}<br />` : ""}</td><td></td></tr></table>`;

const dirs = [];
after(() => dirs.forEach((dir) => rmSync(dir, {recursive: true, force: true})));

// runs the job in a fresh league-data checkout; `files` are put in it first
function run({scenario = {}, env = {}, files = {"data/franchise-2025.json": SNAPSHOT_2025}, now = MID_SEASON, repo = root} = {}) {
    const dir = mkdtempSync(join(tmpdir(), "fuad-daily-"));
    dirs.push(dir);
    const dataDir = join(dir, "league-data");
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dataDir, path)), {recursive: true});
        writeFileSync(join(dataDir, path), text);
    }
    mkdirSync(dataDir, {recursive: true});
    const paths = {fake: join(dir, "scenario.json"), log: join(dir, "requests.jsonl"), output: join(dir, "output"), summary: join(dir, "summary.md"), items: join(dir, "commissioner.json")};
    writeFileSync(paths.fake, JSON.stringify({seasons: [2025, 2026], week1: WEEK1, exports: league(), published: {"franchise-2025.json": SNAPSHOT_2025}, ...scenario}));
    writeFileSync(paths.log, "");
    const result = spawnSync(process.execPath, ["--import", join(root, "tests", "fixtures", "fake-mfl.mjs"), join(repo, "jobs", "daily.mjs")], {
        encoding: "utf8",
        timeout: 60000,
        // nothing from the real environment: no login, no live league
        env: {PATH: process.env.PATH, DATA_DIR: dataDir, MFL_LEAGUE_ID: "48571", MFL_HOST: "https://www44.myfantasyleague.com", GITHUB_REPOSITORY: "bborchardt/fuadmflsite", NOW: now, FAKE_MFL: paths.fake, FAKE_MFL_LOG: paths.log, GITHUB_OUTPUT: paths.output, GITHUB_STEP_SUMMARY: paths.summary, COMMISSIONER_ITEMS: paths.items, MFL_CHECK: "off",
            // as the repository sets it, while 2026's file names v1 and v2 is the beta
            JOB_BETA: "v2", ...env}
    });
    const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");
    const choreLog = read(join(dataDir, "chore-log.md"));
    return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        entries: choreLog.split("\n").filter((line) => line.startsWith("- ")).map((line) => line.replace(/^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC: /, "")),
        choreLog,
        requests: read(paths.log).split("\n").filter(Boolean).map((line) => JSON.parse(line)),
        output: Object.fromEntries(read(paths.output).split("\n").filter(Boolean).map((line) => line.split("="))),
        summary: read(paths.summary),
        // what's for the commissioner (jobs/commissioner-issue.mjs): {season, items: [{key, text}]}, or null
        commissioner: read(paths.items) ? JSON.parse(read(paths.items)) : null,
        dataDir
    };
}

const LOGIN = {MFL_USERNAME: "commish", MFL_PASSWORD: "secret"};
// The run's requests to MFL, which throttles by machine. The tests below fix the count for a day in
// season and one in the offseason, so a chore that reads more fails them: a read added on purpose
// changes the number with it, as a pull request labelled "more requests" does for v2's (requests.py).
const mflRequests = (result) => result.requests.filter((request) => new URL(request.url).hostname.endsWith("myfantasyleague.com")).length;
const imports = (result) => result.requests.filter((request) => request.method === "POST" && request.url.includes("/import"))
    .map((request) => Object.fromEntries(new URLSearchParams(request.body)));

test("an ordinary day without the login: penalties only logged, nothing posted, the run passes", () => {
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Working on the 2026 league site, with v2's rules \(JOB_BETA\)\./);
    assert.deepEqual(result.entries, [
        "DROP_PENALTIES isn't \"apply\": would charge $1 to Alpha for Joe Mixon (1yrs@1, 10/23), then clear the player's contract.",
        "DROP_PENALTIES isn't \"apply\": would charge $8 to Beta for Ollie Gordon (2yrs@10, 10/23), then clear the player's contract."
    ]);
    assert.ok(!result.requests.some((request) => request.method === "POST"));
    assert.deepEqual(result.output, {changed: "true", publish: "false"});
    assert.deepEqual(result.commissioner, {season: 2026, items: []});
    // today's NFL injury report, kept for the anti-tanking rule, is in what's committed
    assert.equal(readFileSync(join(result.dataDir, "injuries", "2026", "2026-10-24-0700.json"), "utf8"), keptReport(league().injuries, new Date(MID_SEASON), asArray));
    // what each switch does, as the lines don't say a dry run's "Dry run:" on a real one
    assert.match(result.summary, /^## Daily chores: OK\n\nChore switches: DROP_PENALTIES log only \(unset\), CONTRACT_YEARS log only \(unset\), PAYOUTS log only \(unset\), RFA_SALARIES log only \(unset\), BACKUP_STARTERS off \(unset\), IR_ACTIVATIONS log only \(unset\)\.\n\n- DROP_PENALTIES isn't "apply": would charge \$1 to Alpha/);
    assert.doesNotMatch(result.summary + result.choreLog, /Dry run/);
    assert.doesNotMatch(result.stdout, /::error/);
    // the run's load on MFL, its last line
    assert.equal(mflRequests(result), 13);
    assert.ok(result.summary.endsWith(`\n${mflRequests(result)} requests to MFL.\n`), result.summary);
});

test("a switch the job doesn't know fails the run, as a mistyped apply would only log; apply, log or unset doesn't", () => {
    const mistyped = run({env: {DROP_PENALTIES: "Apply", BACKUP_STARTERS: "true", PAYOUTS: "log", CONTRACT_YEARS: "apply"}});
    assert.equal(mistyped.status, 1);
    assert.deepEqual(mistyped.entries.filter((entry) => /doesn't know/.test(entry)), [
        "DROP_PENALTIES is \"Apply\", which the job doesn't know, so the chore only logs. Set it to apply or log, or remove it, in the repository's variables (Settings › Secrets and variables › Actions).",
        "BACKUP_STARTERS is \"true\", which the job doesn't know, so the chore is off. Set it to apply or log, or remove it, in the repository's variables (Settings › Secrets and variables › Actions)."
    ]);
    assert.ok(mistyped.entries.includes("DROP_PENALTIES isn't \"apply\": would charge $1 to Alpha for Joe Mixon (1yrs@1, 10/23), then clear the player's contract."));
    assert.match(mistyped.summary, /Chore switches: DROP_PENALTIES log only \("Apply"\), CONTRACT_YEARS apply, PAYOUTS log only \("log"\), RFA_SALARIES log only \(unset\), BACKUP_STARTERS off \("true"\), IR_ACTIVATIONS log only \(unset\)\./);
    // a dry run says so of every switch
    const dry = run({env: {DRY_RUN: "true", DATA_LEAGUE_ID: "48571", DROP_PENALTIES: "apply", BACKUP_STARTERS: "log"}});
    assert.equal(dry.status, 0, dry.stdout);
    assert.match(dry.summary, /Chore switches: DROP_PENALTIES apply, .*, BACKUP_STARTERS log only \("log"\), IR_ACTIVATIONS log only \(unset\); a dry run writes nothing, whatever they say\./);
    assert.match(dry.stdout, /Dry run: would charge \$1 to Alpha/);
});

test("a player cut while his length is due costs the 1-year penalty; this season's rookie's only from the cut-down", () => {
    const base = league();
    const exports = {
        ...base,
        players: {player: [...base.players.player, {id: "6", name: "Kamara, Alvin", position: "RB", team: "NOS"}, {id: "7", name: "Rookie, Ray", position: "WR", team: "BUF"}]},
        transactions: {transaction: [...base.transactions.transaction,
            {type: "FREE_AGENT", franchise: "0002", transaction: "|6,", timestamp: String(DROPPED)},
            {type: "FREE_AGENT", franchise: "0001", transaction: "|7,", timestamp: String(DROPPED)}]},
        freeAgents: {leagueUnit: {player: [...base.freeAgents.leagueUnit.player, {id: "6", salary: "20", contractYear: "0"}, {id: "7", salary: "6", contractYear: "0"}]}},
        draftResults: {draftUnit: {draftPick: [{round: "01", pick: "01", player: "7"}]}}
    };
    const cutDown = (iso) => ({event: [{type: "CUSTOM", title: "Final cut-down", start_time: String(at(iso))}]});
    const lengthDue = (result) => result.entries.filter((entry) => /Kamara|Rookie/.test(entry));
    // cut after the cut-down date: both pay a year's, 20 × 0.4 and 6 × 0.4 rounded up
    const after = run({scenario: {exports: {...exports, calendar: cutDown("2026-09-08T23:00:00Z")}}, env: LOGIN});
    assert.equal(after.status, 0, after.stderr);
    assert.deepEqual(lengthDue(after), [
        "DROP_PENALTIES isn't \"apply\": would charge $3 to Alpha for Ray Rookie (0yrs@6, length due, 10/23), then clear the player's contract.",
        "DROP_PENALTIES isn't \"apply\": would charge $8 to Beta for Alvin Kamara (0yrs@20, length due, 10/23), then clear the player's contract."
    ]);
    // cut before it: the rookie goes free
    const before = run({scenario: {exports: {...exports, calendar: cutDown("2026-10-30T23:00:00Z")}}, env: LOGIN});
    assert.deepEqual(lengthDue(before), [
        "DROP_PENALTIES isn't \"apply\": would clear Ray Rookie's contract (no penalty owed).",
        "DROP_PENALTIES isn't \"apply\": would charge $8 to Beta for Alvin Kamara (0yrs@20, length due, 10/23), then clear the player's contract."
    ]);
    // Kamara ended last season at 1 year on $20: the rollover left him an RFA not yet at $0.01, whose
    // contract ran out
    const lastSeason = {franchise: [{id: "0002", player: [{id: "6", status: "ROSTER", salary: "20", contractYear: "1"}]}]};
    // contract ran out, or won back at the auction on the same salary: left for the commissioner
    const rfa = run({scenario: {exports: {...exports, "rosters@2025": lastSeason, calendar: cutDown("2026-09-08T23:00:00Z")}}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(rfa.status, 0, rfa.stdout);
    assert.deepEqual(rfa.commissioner.items.map((item) => item.key), [`Cap chores: unpriced 0002 6 ${DROPPED}`]);
    assert.ok(rfa.entries.includes("Cap chores: left as it is, since it can't be told whether it owes a penalty (each ended last season "
        + "at 1 year on the same salary: an RFA whose contract ran out owes nothing, one won back at the auction a year's): "
        + "Alvin Kamara (0yrs@20, length due, 10/23). Charge any owed by hand with his full name, as here, and the next run clears his contract; "
        + "clear the salary and years of one who owes nothing on MFL's Edit Player Salaries and Contracts page."), rfa.entries.join("\n"));
    assert.ok(!imports(rfa).some((data) => /id="6"/.test(data.DATA || "")));
    // charged by hand as the flag asks: the next run only resets him
    const byHand = {salaryAdjustment: [{franchise_id: "0002", amount: "8", description: "Alvin Kamara (1yr@20)", timestamp: String(DROPPED + 3600)}]};
    const charged = run({scenario: {exports: {...exports, salaryAdjustments: byHand, "rosters@2025": lastSeason, calendar: cutDown("2026-09-08T23:00:00Z")}}, env: LOGIN});
    assert.ok(charged.entries.includes("DROP_PENALTIES isn't \"apply\": would clear Alvin Kamara's contract (penalty already charged)."), charged.entries.join("\n"));
    assert.ok(!charged.entries.some((entry) => /can't be told/.test(entry)));
    // one the job set to $0.01 this season isn't one of them: he was settled, then won back
    const settled = run({scenario: {exports: {...exports, "rosters@2025": lastSeason, calendar: cutDown("2026-09-08T23:00:00Z")}}, env: LOGIN,
        files: {"data/franchise-2025.json": SNAPSHOT_2025, "rfa-salaries.json": '{"2026": ["6"]}'}});
    assert.ok(settled.entries.includes("DROP_PENALTIES isn't \"apply\": would charge $8 to Beta for Alvin Kamara (0yrs@20, length due, 10/23), then clear the player's contract."), settled.entries.join("\n"));
    // without the draft's results, length-due drops are left for the commissioner; the rest go on
    const unknown = run({scenario: {exports: {...exports, draftResults: 500, calendar: cutDown("2026-09-08T23:00:00Z")}}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(unknown.status, 1, unknown.stdout);
    // one to-do a drop
    for (const drop of ["Ray Rookie \\(0yrs@6, length due, 10\\/23\\)", "Alvin Kamara \\(0yrs@20, length due, 10\\/23\\)"]) {
        const line = new RegExp(`^Cap chores: left as it is, since it can't be told whether it owes a penalty \\(this season's draft couldn't be read: .*\\): ${drop}\\. Charge any owed by hand .*$`);
        assert.ok(unknown.entries.some((entry) => line.test(entry)), unknown.entries.join("\n"));
    }
    assert.ok(!imports(unknown).some((data) => /id="[67]"/.test(data.DATA || "")));
    assert.ok(unknown.entries.includes("Charged $8 to Beta for Ollie Gordon (2yrs@10, 10/23), and cleared the player's contract."), unknown.entries.join("\n"));
});

test("a team over the cap only by its unsigned rookies (4.6) isn't flagged or held", () => {
    const base = league({alphaSalary: 270});
    const rosters = structuredClone(base.rosters);
    rosters.franchise[0].player.push({id: "8", salary: "10", contractYear: "0", status: "ROSTER"});
    const exports = {
        ...base,
        players: {player: [...base.players.player, {id: "8", name: "Rookie, Ray", position: "WR", team: "BUF"}]},
        rosters,
        draftResults: {draftUnit: {draftPick: [{round: "01", pick: "01", player: "8"}]}}
    };
    // $270 + 22 × $1 + $10, and Mixon's $1 penalty not yet charged: $303, $293 without him
    const result = run({scenario: {exports}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.entries.some((entry) => /Over the cap/.test(entry)), result.entries.join("\n"));
    assert.match(result.stdout, /Alpha is at \$303 of \$300 only by its unsigned rookies' \$10, which count once their lengths are set \(bylaw 4\.6\); its chores aren't held\./);
    // Alpha's penalty for Mixon is charged, not held
    assert.ok(result.entries.includes("Charged $1 to Alpha for Joe Mixon (1yrs@1, 10/23), and cleared the player's contract."), result.entries.join("\n"));
    // without the draft's results he counts as any player does
    const unknown = run({scenario: {exports: {...exports, draftResults: 500}}, env: LOGIN});
    assert.match(unknown.entries[0], /^Over the cap: Alpha/);
});

test("a team over the cap is for the commissioner, not a failed run, and holds its penalty; the other team's is charged", () => {
    const result = run({scenario: {exports: league({alphaSalary: 290})}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    // one item a team, whatever its moves
    assert.deepEqual(result.commissioner.items.map((item) => item.key), ["Over the cap: 0001"]);
    assert.match(result.commissioner.items[0].text, /^Over the cap: Alpha/);
    assert.match(result.entries[0], /^Over the cap: Alpha/);
    assert.match(result.entries[0], /Joe Mixon/);
    assert.deepEqual(result.entries.slice(1), ["Charged $8 to Beta for Ollie Gordon (2yrs@10, 10/23), and cleared the player's contract."]);
    // the charge, then the reset, Beta's only, with the session MFL gave the login
    const posted = imports(result);
    assert.deepEqual(posted.map((data) => data.TYPE), ["salaryAdj", "salaries"]);
    assert.match(posted[0].DATA, /franchise_id="0002"/);
    assert.match(posted[1].DATA, /id="4"/);
    assert.equal(posted[1].APPEND, "1");
    assert.ok(result.requests.filter((request) => request.url.includes("/import"))
        .every((request) => request.url.startsWith("https://www44.myfantasyleague.com/2026/import") && request.cookie === "MFL_USER_ID=abc+def="));
    // GitHub's annotation, one line, a warning: the run hasn't failed
    assert.match(result.stdout, /::warning title=For the commissioner::- Over the cap: Alpha/);
    assert.doesNotMatch(result.stdout, /::error/);
    assert.match(result.summary, /^## Daily chores: OK, with items for the commissioner/);
});

test("an import MFL refuses fails the cap chores, and the rest still run", () => {
    const result = run({scenario: {importError: "Invalid data"}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(result.status, 1);
    assert.deepEqual(result.entries, ["Cap chores: MFL's salaryAdj import failed: Invalid data"]);
    // the first refusal stops the penalties: nothing reset without its charge
    assert.deepEqual(imports(result).map((data) => data.TYPE), ["salaryAdj"]);
    assert.match(result.stdout, /No added players are waiting for contract years\./);
    assert.match(result.stdout, /The 2025 franchise snapshot already exists\./);
});

test("an import MFL turns away fails at once, as one sent twice could charge a penalty twice", () => {
    const result = run({scenario: {turnedAway: {"/2026/import": 1}}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(result.status, 1);
    assert.deepEqual(result.entries, ["Cap chores: MFL's salaryAdj import failed: MFL turned it away with its home page"]);
    assert.equal(imports(result).length, 1);
    assert.doesNotMatch(result.stdout, /asking again/);
});

test("when the league's exports can't be read, the run fails but the snapshots are still seen to", () => {
    const result = run({scenario: {exports: {...league(), rosters: 500}}, files: {"data/franchise-2025.json": SNAPSHOT_2025, "mfl-check-missed.json": JSON.stringify(["page options-O208.html"])}});
    assert.equal(result.status, 1);
    assert.deepEqual(result.entries, ['League chores: Couldn\'t load rosters: HTTP 500']);
    assert.ok(result.requests.some((request) => request.url.startsWith("https://bborchardt.github.io/")));
    // a run that broke leaves the commissioner's issue as it was
    assert.equal(result.commissioner, null);
    // the MFL check didn't run, so it forgets what the last run missed
    assert.equal(readFileSync(join(result.dataDir, "mfl-check-missed.json"), "utf8"), "[]\n");
});

test("the league is named by the repository's variables, never assumed", () => {
    const result = run({env: {MFL_LEAGUE_ID: ""}});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /MFL_LEAGUE_ID and MFL_HOST must name the league/);
    assert.equal(result.requests.length, 0);
    assert.equal(run({env: {MFL_HOST: "www44.myfantasyleague.com"}}).status, 1);
});

test("a league with no entry in the settings gets no run, as its rules are only assumed", () => {
    const result = run({env: {MFL_LEAGUE_ID: "99999"}});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /League 99999 isn't listed/);
    assert.equal(result.requests.length, 0);
});

test("a penalty charged whose reset then failed is only reset the next day, not charged again", () => {
    // Alpha is over the cap, so only Beta's penalty goes: the charge lands, the reset is refused
    const exports = league({alphaSalary: 290});
    const first = run({scenario: {exports, importError: [null, "Invalid data"]}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(first.status, 1);
    assert.deepEqual(imports(first).map((data) => data.TYPE), ["salaryAdj", "salaries"]);
    assert.ok(first.entries.includes("Cap chores: MFL's salaries import failed: Invalid data"), first.entries.join("\n"));
    // the next day MFL has the charge, and Gordon still carries his contract
    const charged = {salaryAdjustment: [{franchise_id: "0002", amount: "8", description: "Ollie Gordon (2yrs@10, 10/23)", timestamp: String(DROPPED + 3600)}]};
    const next = run({scenario: {exports: {...exports, salaryAdjustments: charged}}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.deepEqual(imports(next).map((data) => data.TYPE), ["salaries"]);
    assert.match(imports(next)[0].DATA, /<player id="4" salary="" contractYear=""\/>/);
    assert.ok(next.entries.includes("Cleared Ollie Gordon's contract (penalty already charged)."), next.entries.join("\n"));
});

test("an export missing a field the job relies on is flagged, and nothing is written from it", () => {
    const renamed = league({alphaSalary: 290});
    const player = renamed.rosters.franchise[1].player[0];
    player.contractYears = player.contractYear;
    delete player.contractYear;
    const result = run({scenario: {exports: renamed}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(result.status, 1);
    assert.ok(result.entries.some((entry) => entry.includes("Couldn't load rosters: MFL's export has changed: franchise 0002 player 200 has no contractYear")), result.entries.join("\n"));
    assert.deepEqual(imports(result), []);

    // a charge without its description can't be matched to a penalty, which would be charged again
    const charged = {salaryAdjustment: [{franchise_id: "0002", amount: "8", timestamp: String(DROPPED + 3600)}]};
    const unmatched = run({scenario: {exports: {...league({alphaSalary: 290}), salaryAdjustments: charged}}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(unmatched.status, 1);
    assert.ok(unmatched.entries.some((entry) => entry.includes("salaryAdjustment 1 has no description")), unmatched.entries.join("\n"));
    assert.deepEqual(imports(unmatched), []);
});

test("a changed injury report is flagged, and the chores that don't need it carry on", () => {
    const exports = {...league({alphaSalary: 290}), injuries: {injury: [{id: "4"}]}};
    const result = run({scenario: {exports}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(result.status, 1);
    assert.ok(result.entries.some((entry) => /^Couldn't load today's NFL injury report \(.*injury 4 has no status\); the injured reserve check is skipped\.$/.test(entry)), result.entries.join("\n"));
    assert.deepEqual(imports(result).map((data) => data.TYPE), ["salaryAdj", "salaries"]);
});

test("a refused login is flagged, and no penalty is charged without it", () => {
    const result = run({scenario: {login: "refused"}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(result.status, 1);
    assert.deepEqual(result.entries, [
        "MFL login failed: Invalid password. Continuing with public league data.",
        "Cap chores: 2 dropped player(s) owe a cap penalty, but the job isn't logged in, so none were charged."
    ]);
    assert.deepEqual(imports(result), []);
});

test("a session cookie MFL takes only escaped is escaped", () => {
    const result = run({scenario: {login: "escaped", exports: league({alphaSalary: 290})}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.match(result.stdout, /Logged in to MFL as commissioner\./);
    assert.ok(imports(result).length);
    assert.ok(result.requests.filter((request) => request.url.includes("/import")).every((request) => request.cookie === "MFL_USER_ID=abc%2Bdef%3D"));
});

test("before the league renews, the job works on last season's site", () => {
    const result = run({scenario: {seasons: [2025]}, now: "2026-03-01T12:00:00Z"});
    assert.match(result.stdout, /Working on the 2025 league site, with v2's rules\./);
    assert.equal(mflRequests(result), 16);
});

test("after the trade deadline the snapshot is taken, and the site is to be published", () => {
    const result = run({now: "2026-11-27T12:00:00Z"});
    const snapshot = JSON.parse(readFileSync(join(result.dataDir, "data", "franchise-2026.json"), "utf8"));
    assert.equal(snapshot.season, 2026);
    assert.equal(snapshot.source, "Daily job, after the trade deadline");
    assert.ok(result.entries.some((entry) => /^Took the 2026 franchise salary snapshot \(WR \$\d+\)\.$/.test(entry)));
    assert.deepEqual(result.output, {changed: "true", publish: "true"});
    // a week late, it says to check it
    const late = run({now: "2026-12-05T12:00:00Z"});
    assert.ok(late.entries.some((entry) => /^Took the 2026 franchise salary snapshot 8 days late .*check it\.$/.test(entry)));
});

test("a snapshot changed by hand on league-data is published again", () => {
    const result = run({scenario: {published: {"franchise-2025.json": '{"season":2025,"old":true}\n'}}});
    assert.ok(result.entries.includes("Publishing files that are new or changed since the site was last published: franchise-2025.json."));
    assert.equal(result.output.publish, "true");
});

test("the day's trade values are kept as the season's copy, committed and published; once renewed, left as they were", () => {
    const hub = JSON.stringify({asked: "2026-10-20T08:10:00.000Z", players: {"13589": {value: 4927, trend: null, tier: 9, redraft: 2214, redraftTrend: null}}, picks: {}});
    const result = run({scenario: {published: {"franchise-2025.json": SNAPSHOT_2025, "sf-half-tep.json": hub}}});
    assert.equal(result.status, 0, result.stdout);
    assert.equal(readFileSync(join(result.dataDir, "data", "values-2026-sf-half-tep-v1.json"), "utf8"), hub);
    assert.match(result.stdout, /Copied the values to values-2026-sf-half-tep-v1\.json\./);
    assert.deepEqual(result.output, {changed: "true", publish: "true"});
    assert.ok(result.requests.some((request) => request.url === "https://bborchardt.github.io/fuad-nfl-data/values/v1/sf-half-tep.json"));
    // the league's export listing 2027: renewed in December, while the run's season is still 2026's
    const exports = league();
    const renewed = {...exports.league, history: {league: [{year: "2026"}, {year: "2027"}]}};
    const later = run({scenario: {exports: {...exports, league: renewed}, published: {"franchise-2025.json": SNAPSHOT_2025, "sf-half-tep.json": hub}}});
    assert.equal(later.status, 0, later.stdout);
    assert.equal(existsSync(join(later.dataDir, "data", "values-2026-sf-half-tep-v1.json")), false);
});

test("GitHub Pages unreachable: what's published isn't known, so nothing is published, the run passes, and the next run checks again", () => {
    const result = run({scenario: {pagesUnreachable: true}});
    assert.equal(result.status, 0, result.stdout);
    assert.match(result.stdout, /Couldn't check whether franchise-2025\.json is published \(fetch failed: ENOTFOUND\); will check again tomorrow\./);
    assert.equal(result.output.publish, "false");
    assert.ok(!result.entries.some((entry) => /Publishing files/.test(entry)), result.entries.join("\n"));
});

test("with nothing to do the chore log is left alone, but gets a heartbeat once a month", () => {
    const quiet = {...league(), transactions: {transaction: []}};
    const recent = "# Chore log\n\n- 2026-10-10 06:00 UTC: Set Joe Mixon to 2 years (bid comment).\n";
    // today's injury report as an earlier run kept it
    const report = {"injuries/2026/2026-10-24-0700.json": keptReport(quiet.injuries, new Date(MID_SEASON), asArray)};
    const fresh = run({scenario: {exports: quiet}, files: {"data/franchise-2025.json": SNAPSHOT_2025, "chore-log.md": recent, ...report}});
    assert.equal(fresh.status, 0, fresh.stderr);
    assert.equal(fresh.choreLog, recent);
    assert.deepEqual(fresh.output, {changed: "false", publish: "false"});
    assert.match(fresh.summary, /Nothing to do\./);
    const old = run({scenario: {exports: quiet}, files: {"data/franchise-2025.json": SNAPSHOT_2025, "chore-log.md": recent.replace("2026-10-10", "2026-09-01"), ...report}});
    assert.match(old.choreLog, /- 2026-10-24 12:00 UTC: Heartbeat\. Nothing to do; the daily job is running\.\n$/);
    assert.equal(old.output.changed, "true");
});

test("before week 1 the roster limits start at the cut-down date on MFL's calendar, as League Alerts' do", () => {
    const crowded = league();
    for (let i = 0; i < 8; i++) {
        crowded.players.player.push({id: String(400 + i), name: `Player, Extra${i}`, position: "WR", team: "BUF"});
        crowded.rosters.franchise[0].player.push({id: String(400 + i), salary: "1", contractYear: "1", status: "ROSTER"});
    }
    const calendar = {event: [{type: "CUSTOM", title: "Final cut down", start_time: String(at("2026-09-08T04:59:00Z")), happens: ""}]};
    const preseason = "2026-09-09T12:00:00Z";
    const flagged = (result) => result.entries.filter((entry) => /over the roster limit with 31 players/.test(entry));
    const after = run({scenario: {exports: {...crowded, calendar}}, env: LOGIN, now: preseason});
    assert.equal(flagged(after).length, 1, after.stdout);
    assert.equal(after.status, 0);
    assert.deepEqual(flagged(run({scenario: {exports: {...crowded, calendar}}, env: LOGIN, now: "2026-09-07T12:00:00Z"})), []);
    // without the calendar (MFL shows it only to a member), from week 1; a renewed league's calendar
    // may still hold last season's date
    assert.deepEqual(flagged(run({scenario: {exports: {...crowded, calendar}}, now: preseason})), []);
    assert.deepEqual(flagged(run({scenario: {exports: crowded}, env: LOGIN, now: preseason})), []);
    const stale = {event: [{...calendar.event[0], start_time: String(at("2025-09-08T04:59:00Z"))}]};
    assert.deepEqual(flagged(run({scenario: {exports: {...crowded, calendar: stale}}, env: LOGIN, now: preseason})), []);
});

test("when the season's phase can't be told, the League Alerts checks are skipped and a team over 30 is still held", () => {
    const crowded = league();
    for (let i = 0; i < 8; i++) {
        crowded.players.player.push({id: String(400 + i), name: `Player, Extra${i}`, position: "WR", team: "BUF"});
        crowded.rosters.franchise[0].player.push({id: String(400 + i), salary: "1", contractYear: "1", status: "ROSTER"});
    }
    const result = run({scenario: {exports: crowded, nflSchedule: 500}, env: {...LOGIN, DROP_PENALTIES: "apply"}});
    assert.equal(result.status, 1);
    assert.ok(result.entries.some((entry) => /^Couldn't tell where the 2026 season is \(.*\); the League Alerts checks were skipped, and teams over 30 are held\.$/.test(entry)), result.entries.join("\n"));
    assert.ok(!result.entries.some((entry) => /over the roster limit/.test(entry)));
    // Alpha, over 30, keeps Mixon's penalty held; Beta's is charged
    assert.deepEqual(imports(result).map((data) => data.TYPE), ["salaryAdj", "salaries"]);
    assert.match(imports(result)[0].DATA, /franchise_id="0002"/);
});

test("v1's lib is refused: it lacks what the job needs", () => {
    const result = run({scenario: {exports: league()}, env: {...DRY, ...LOGIN, RULES_VERSION: "v1"}});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /from v2 on/);
    assert.equal(result.requests.length, 0);
});

// a copy of what the job runs from, with settings/48571/ holding `files` ({"2027.json": {...}})
function repoWith(files) {
    const repo = mkdtempSync(join(tmpdir(), "fuad-repo-"));
    dirs.push(repo);
    for (const part of ["site", "jobs", "settings", "package.json"]) {
        cpSync(join(root, part), join(repo, part), {recursive: true});
    }
    symlinkSync(join(root, "node_modules"), join(repo, "node_modules"));
    for (const [name, values] of Object.entries(files)) {
        const file = join(repo, "settings", "48571", name);
        if (values === null) {
            rmSync(file);
        } else {
            writeFileSync(file, JSON.stringify(values));
        }
    }
    return repo;
}

test("before MFL renews, the run takes its season's settings file, not next season's", () => {
    const fuad = JSON.parse(readFileSync(join(root, "settings", "48571", "2026.v2.json"), "utf8"));
    const early = run({scenario: {exports: league()}, env: LOGIN, repo: repoWith({"2027.json": {rules: "v2", ...fuad, salaryCap: 1}})});
    assert.equal(early.status, 0, early.stdout);
    assert.ok(!early.entries.some((entry) => /Over the cap/.test(entry)), early.entries.join("\n"));
    // the copy's files are the ones read: the same cap in the season's own file is over
    const own = run({scenario: {exports: league()}, env: LOGIN, repo: repoWith({"2026.v2.json": {...fuad, salaryCap: 1}})});
    assert.equal(own.status, 0);
    assert.match(own.entries[0], /^Over the cap/);
});

test("a season whose file names v1 runs on JOB_BETA, from its copy in that version's format, and stops without it", () => {
    const fuad = JSON.parse(readFileSync(join(root, "settings", "48571", "2026.v2.json"), "utf8"));
    const repo = repoWith({"2026.json": {rules: "v1"}, "2026.v2.json": {...fuad, salaryCap: 1}});
    const beta = run({scenario: {exports: league()}, env: {...LOGIN, JOB_BETA: "v2"}, repo});
    assert.equal(beta.status, 0);
    // the copy's values: its cap is the one over
    assert.match(beta.entries[0], /^Over the cap/);
    // next season's file, written before MFL renews, with no copy: the season MFL is on decides
    const ahead = run({scenario: {exports: league()}, env: {...LOGIN, JOB_BETA: " v2 "}, repo: repoWith({"2026.json": {rules: "v1"}, "2026.v2.json": fuad, "2027.json": {rules: "v1"}})});
    assert.equal(ahead.status, 0, ahead.stderr);
    assert.match(ahead.stdout, /Working on the 2026 league site, with v2's rules \(JOB_BETA\)\./);
    assert.match(beta.stdout, /with v2's rules \(JOB_BETA\)\./);
    // next season's file naming v1, written before MFL renews, needs no beta for this season's run
    const early = run({scenario: {exports: league()}, env: {...LOGIN, JOB_BETA: ""}, repo: repoWith({"2026.json": {rules: "v2", ...fuad}, "2026.v2.json": null, "2027.json": {rules: "v1"}, "2027.v2.json": fuad})});
    assert.equal(early.status, 0, early.stderr);
    // without it, the season MFL is on stops the run, having written nothing
    const none = run({scenario: {exports: league()}, env: {...LOGIN, JOB_BETA: ""}, repo});
    assert.notEqual(none.status, 0);
    assert.match(none.stdout + none.stderr + none.entries.join("\n"), /2026\.json names "v1".*set JOB_BETA/);
    assert.deepEqual(imports(none), []);
    // a beta that isn't a version stops it before any request
    const missing = run({scenario: {exports: league()}, env: {...LOGIN, JOB_BETA: "v9"}});
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /JOB_BETA is v9, which isn't a version in site\//);
    assert.deepEqual(missing.requests, []);
});

test("a real run takes its version from the season's settings file, whatever RULES_VERSION says", () => {
    const result = run({scenario: {exports: league()}, env: {...LOGIN, RULES_VERSION: "v1"}});
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.requests.length);
});

const contractEntries = (result) => result.entries.filter((entry) => /Contract years|would set|^Set /.test(entry));

test("contract years: a posted length and a bid comment's, logged in a dry run and set when applied", () => {
    const day = {scenario: {exports: withAdds(league()), waivers: waiversPage("2 years")}, env: LOGIN};
    const dry = run(day);
    assert.equal(dry.status, 0, dry.stderr);
    assert.deepEqual(contractEntries(dry), [
        "CONTRACT_YEARS isn't \"apply\": would set Jaylen Waddle to 2 years (blind bid comment \"2 years\").",
        "CONTRACT_YEARS isn't \"apply\": would set Chris Olave to 3 years (post \"Olave: 3 years\")."
    ]);
    // the bid's own week's page, by its period
    assert.ok(dry.requests.some((request) => request.url.endsWith(`/processed_waivers?LEAGUE_ID=48571&PERIOD=${ADDED}`)));
    assert.deepEqual(imports(dry), []);
    const applied = run({...day, env: {...LOGIN, CONTRACT_YEARS: "apply"}});
    const posted = imports(applied);
    assert.deepEqual(posted.map((data) => data.TYPE), ["salaries"]);
    assert.equal(posted[0].APPEND, "1");
    // each at the salary MFL has, so only the years change
    assert.match(posted[0].DATA, /<player id="301" salary="4" contractYear="2"\/><player id="300" salary="1" contractYear="3"\/>/);
    assert.deepEqual(contractEntries(applied), [
        "Set Jaylen Waddle to 2 years (blind bid comment \"2 years\").",
        "Set Chris Olave to 3 years (post \"Olave: 3 years\")."
    ]);
});

test("contract years: what can't be read is left for the commissioner, never guessed", () => {
    const result = run({scenario: {exports: withAdds(league(), {post: "Olave: 3 years\nOlave: 4 years"}), waivers: waiversPage("")}, env: {...LOGIN, CONTRACT_YEARS: "apply"}});
    assert.equal(result.status, 0);
    const entries = contractEntries(result);
    assert.ok(entries.some((entry) => /^Contract years: Chris Olave: .*Set the years on MFL's Edit Player Salaries and Contracts page\.$/.test(entry)), entries.join("\n"));
    assert.ok(!imports(result).some((data) => /id="300"/.test(data.DATA)));
    const hedged = run({scenario: {exports: withAdds(league(), {post: "Olave: 3 or 4 years"}), waivers: waiversPage("")}, env: {...LOGIN, CONTRACT_YEARS: "apply"}});
    assert.ok(contractEntries(hedged).some((entry) => /^Contract years: Chris Olave: .*more than one length\. Set the years on MFL's Edit Player Salaries and Contracts page\.$/.test(entry)),
        contractEntries(hedged).join("\n"));
    assert.ok(!imports(hedged).some((data) => /id="300"/.test(data.DATA)));
    // a bid without a comment takes the default length
    assert.ok(entries.includes("Set Jaylen Waddle to 1 year (no length stated: the default)."), entries.join("\n"));
    const missing = run({scenario: {exports: withAdds(league()), waivers: '<a href="#">Logout</a><table class="report"><tr><th>Original Waiver Request</th></tr></table>'}, env: LOGIN});
    assert.ok(missing.entries.includes("Contract years: Jaylen Waddle: its blind bid isn't on MFL's processed waivers page, so its comment couldn't be read. Set the years on MFL's Edit Player Salaries and Contracts page."), missing.entries.join("\n"));
});

test("contract years: held for a team over the cap, and none set without the login or a readable bids page", () => {
    const over = run({scenario: {exports: withAdds(league({alphaSalary: 290})), waivers: waiversPage("2 years")}, env: LOGIN});
    assert.ok(over.entries.includes("Contract years: Waddle, Jaylen held, since the team is over the cap or the roster limit. Left for the commissioner."), over.entries.join("\n"));
    assert.ok(contractEntries(over).some((entry) => /would set Chris Olave/.test(entry)));
    const anonymous = run({scenario: {exports: withAdds(league())}});
    assert.ok(anonymous.entries.includes("Contract years: 2 added player(s) are waiting for contract years, but reading the bids and the message board needs the commissioner login, so none were set."), anonymous.entries.join("\n"));
    const loggedOut = run({scenario: {exports: withAdds(league()), waivers: "<p>Login</p>"}, env: LOGIN});
    assert.ok(loggedOut.entries.some((entry) => /^Contract years: MFL's processed waivers for period \d+ came back logged out/.test(entry)), loggedOut.entries.join("\n"));
    // still inside the hour: decided at the next run
    const early = run({scenario: {exports: withAdds(league())}, now: new Date((ADDED + 1800) * 1000).toISOString()});
    assert.deepEqual(contractEntries(early), []);
    assert.match(early.stdout, /2 add\(s\) still in their posting window will be decided at the next run\./);
});

// weeks 1..`weeks` scored: Alpha's high score through week 10, Beta's after; week 2 a tie
function scoredWeeks(weeks) {
    return {weeklyResults: Array.from({length: 17}, (_, i) => {
        const week = i + 1;
        const scores = week > weeks ? [{id: "0001"}, {id: "0002"}]
            : [{id: "0001", score: week <= 10 ? "120" : "90"}, {id: "0002", score: week === 2 ? "120" : week <= 10 ? "100" : "130"}];
        return {week: String(week), matchup: [{franchise: scores}]};
    })};
}
const payoutEntries = (result) => result.entries.filter((entry) => /^Payouts|would record|^Recorded /.test(entry));
const handWeek1 = {entry: [{franchise_id: "0001", amount: "15", description: "Most Points Week 1"}]};

test("payouts: each week's high score once the next week has kicked off, logged in a dry run and recorded when applied", () => {
    // week 7 is under way at MID_SEASON, so week 6 is the last final one; week 1 was entered by hand
    const exports = {...league(), "weeklyResults:YTD": scoredWeeks(7), accounting: handWeek1};
    const dry = run({scenario: {exports}, env: LOGIN});
    assert.equal(dry.status, 0, dry.stderr);
    assert.deepEqual(payoutEntries(dry), [
        "PAYOUTS isn't \"apply\": would record \"Most Points Week 2\" $7.50 to Alpha.",
        "PAYOUTS isn't \"apply\": would record \"Most Points Week 2\" $7.50 to Beta.",
        ...[3, 4, 5, 6].map((week) => `PAYOUTS isn't "apply": would record "Most Points Week ${week}" $15.00 to Alpha.`)
    ]);
    assert.deepEqual(imports(dry), []);
    const applied = run({scenario: {exports}, env: {...LOGIN, PAYOUTS: "apply"}});
    assert.equal(applied.status, 0, applied.stderr);
    const posted = imports(applied);
    assert.equal(posted.length, 6);
    // the accounting import takes its fields as parameters, not DATA
    assert.deepEqual(posted[0], {TYPE: "accounting", L: "48571", FRANCHISE: "0001", AMOUNT: "7.5", DESCRIPTION: "Most Points Week 2"});
    assert.deepEqual(payoutEntries(applied)[5], "Recorded \"Most Points Week 6\" $15.00 to Alpha.");
    // without the login the accounting isn't read, and nothing is recorded
    const anonymous = run({scenario: {exports}, env: {PAYOUTS: "apply"}});
    assert.deepEqual(payoutEntries(anonymous), []);
    assert.ok(!anonymous.requests.some((request) => /TYPE=accounting/.test(request.url)));
});

test("payouts: all-play and the places once the championship week is final, or a flag if there's no pot", () => {
    const weeklyPaid = {entry: [
        {franchise_id: "0001", amount: "150", description: "Most points weeks 1,2,3,4,5,6,7,8,9,10"},
        {franchise_id: "0002", amount: "60", description: "Most points weeks 11,12,13,14"}
    ]};
    const game = (home, away) => ({playoffRound: [{week: "17", playoffGame: [{home: {franchise_id: home[0], points: home[1]}, away: {franchise_id: away[0], points: away[1]}}]}]});
    const exports = {
        ...league(),
        "weeklyResults:YTD": scoredWeeks(17),
        playoffBrackets: {playoffBracket: [{id: "1", bracketWinnerTitle: "League Champion"}, {id: "2", name: "3rd Place Game"}]},
        "playoffBracket:1": game(["0002", "90"], ["0001", "120"]),
        "playoffBracket:2": game(["0003", "100"], ["0004", "80"])
    };
    // week 18 kicks off 8 Jan 2027; all-play 9-4-1 (week 2 a tie) pays Alpha $3.75, leaving $800 of a $1,013.75 pot
    const after = "2027-01-09T12:00:00Z";
    const pot = {franchise_id: "0000", amount: "1013.75", description: "Entry Fees"};
    const result = run({scenario: {exports: {...exports, accounting: {entry: [...weeklyPaid.entry, pot]}}}, env: LOGIN, now: after});
    assert.deepEqual(payoutEntries(result), [
        "PAYOUTS isn't \"apply\": would record \"All-play (9-4-1)\" $3.75 to Alpha.",
        "PAYOUTS isn't \"apply\": would record \"1st Place\" $440.00 to Alpha.",
        "PAYOUTS isn't \"apply\": would record \"2nd Place\" $240.00 to Beta.",
        "PAYOUTS isn't \"apply\": would record \"3rd Place\" $120.00 to 0003."
    ]);
    const noPot = run({scenario: {exports: {...exports, accounting: weeklyPaid}}, env: LOGIN, now: after});
    assert.equal(noPot.status, 0);
    assert.deepEqual(payoutEntries(noPot), [
        "Payouts: the places can't be recorded: the accounting has no league-wide entries, so there's no pot to split. Record them on MFL's Edit Accounting Records page.",
        "PAYOUTS isn't \"apply\": would record \"All-play (9-4-1)\" $3.75 to Alpha."
    ]);
});

test("payouts: without the login, or with the places recorded, MFL isn't asked for what isn't needed", () => {
    const exports = {...league(), "weeklyResults:YTD": scoredWeeks(17), accounting: {entry: [
        {franchise_id: "0001", amount: "150", description: "Most points weeks 1,2,3,4,5,6,7,8,9,10"},
        {franchise_id: "0002", amount: "60", description: "Most points weeks 11,12,13,14"},
        {franchise_id: "0001", amount: "3.75", description: "All-play (9-4-1)"},
        ...["1st", "2nd", "3rd"].map((place) => ({franchise_id: "0001", amount: "1", description: `${place} Place`}))
    ]}};
    const asked = (result, type) => result.requests.some((request) => request.url.includes(`TYPE=${type}`));
    const done = run({scenario: {exports}, env: LOGIN, now: "2027-01-09T12:00:00Z"});
    assert.equal(done.status, 0, done.stderr);
    assert.deepEqual(payoutEntries(done), []);
    assert.ok(asked(done, "accounting") && !asked(done, "playoffBrackets"));
    const anonymous = run({scenario: {exports}, now: "2027-01-09T12:00:00Z"});
    assert.ok(!asked(anonymous, "accounting") && !anonymous.requests.some((request) => /W=YTD/.test(request.url)));
});

const DRY = {DRY_RUN: "true", DATA_LEAGUE_ID: "48571"};
// Alpha has eight on injured reserve, which puts it at 31 once they're back, and Beta one the players
// export doesn't list, who goes back all the same
function withIR() {
    const exports = league();
    const ir = (id) => ({id, salary: "1", contractYear: "1", status: "INJURED_RESERVE"});
    exports.rosters.franchise[0].player.push(...Array.from({length: 8}, (_, i) => ir(String(400 + i))));
    exports.rosters.franchise[1].player.push(ir("499"));
    // as MFL can keep a name, with a space after it
    exports.league.franchises.franchise[1].name = "Beta ";
    exports.players.player.push(...Array.from({length: 8}, (_, i) => ({id: String(400 + i), name: `Hurt, A${i}`, position: "RB", team: "BUF"})));
    return exports;
}
const SEASON_OVER = "2027-01-09T12:00:00Z";
const irEntries = (result) => result.entries.filter((entry) => /off IR|IR activations/.test(entry));
const irImports = (result) => imports(result).filter((data) => data.TYPE === "ir");

test("IR activations: once the championship week is over, every player on IR goes back to his team's active roster", () => {
    const alpha = "A0 Hurt, A1 Hurt, A2 Hurt, A3 Hurt, A4 Hurt, A5 Hurt, A6 Hurt, A7 Hurt";
    const over = " Alpha now has 31 active players; it must be at 30 by next season's cut-down date.";
    // before the championship week's last game is over (4 Jan 2027), nothing
    const inSeason = run({scenario: {exports: withIR()}, env: {...LOGIN, IR_ACTIVATIONS: "apply"}, now: "2027-01-03T12:00:00Z"});
    assert.equal(inSeason.status, 0, inSeason.stdout);
    assert.deepEqual(irEntries(inSeason), []);
    assert.deepEqual(irImports(inSeason), []);
    assert.match(inSeason.stdout, /The season isn't over; players on injured reserve are activated once the championship week is\./);

    const logged = run({scenario: {exports: withIR()}, env: LOGIN, now: SEASON_OVER});
    assert.equal(logged.status, 0, logged.stdout);
    assert.deepEqual(irEntries(logged), [
        `IR_ACTIVATIONS isn't "apply": would move ${alpha} off IR for Alpha.${over}`,
        "IR_ACTIVATIONS isn't \"apply\": would move 499 off IR for Beta."
    ]);
    assert.deepEqual(irImports(logged), []);
    // nothing for the commissioner: the roster limit is off until the cut-down date
    assert.deepEqual(logged.commissioner.items.filter((item) => /injured reserve|active players/.test(item.text)), []);

    const applied = run({scenario: {exports: withIR()}, env: {...LOGIN, IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(applied.status, 0, applied.stdout);
    assert.deepEqual(irImports(applied), [
        {TYPE: "ir", L: "48571", FRANCHISE_ID: "0001", ACTIVATE: "400,401,402,403,404,405,406,407"},
        {TYPE: "ir", L: "48571", FRANCHISE_ID: "0002", ACTIVATE: "499"}
    ]);
    assert.deepEqual(irEntries(applied), [
        `Moved ${alpha} off IR for Alpha.${over}`,
        "Moved 499 off IR for Beta."
    ]);

    // once the league has renewed, before its week 1, nothing
    const renewed = run({scenario: {seasons: [2025, 2026, 2027], exports: withIR()}, env: {...LOGIN, IR_ACTIVATIONS: "apply"}, now: "2027-04-01T12:00:00Z"});
    assert.match(renewed.stdout, /Working on the 2027 league site/);
    assert.deepEqual(irImports(renewed), []);
    assert.match(renewed.stdout, /The season isn't over; players on injured reserve are activated once the championship week is\./);
    // nor when the season's phase can't be told
    const unknown = run({scenario: {exports: withIR(), nflSchedule: 500}, env: {...LOGIN, IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(unknown.status, 1);
    assert.deepEqual(irImports(unknown), []);

    // with no one on IR, nothing is sent
    const none = run({env: {...LOGIN, IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(none.status, 0, none.stdout);
    assert.deepEqual(irImports(none), []);
    assert.match(none.stdout, /No team has a player on injured reserve\./);
});

test("IR activations: one team's refusal leaves the others, and fails the run; without the login none are sent; a dry run sends none", () => {
    const refused = run({scenario: {exports: withIR(), importError: ["Invalid player"]}, env: {...LOGIN, IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(refused.status, 1);
    assert.deepEqual(irImports(refused).map((data) => data.FRANCHISE_ID), ["0001", "0002"]);
    assert.deepEqual(irEntries(refused), [
        "Moved 499 off IR for Beta.",
        "IR activations: MFL refused moving Alpha's A0 Hurt, A1 Hurt, A2 Hurt, A3 Hurt, A4 Hurt, A5 Hurt, A6 Hurt, A7 Hurt off IR (Invalid player). The next run tries again."
    ]);

    const anonymous = run({scenario: {exports: withIR()}, env: {IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(anonymous.status, 1);
    assert.deepEqual(irImports(anonymous), []);
    assert.ok(anonymous.entries.includes("IR activations: 9 player(s) on injured reserve are waiting to be activated, but the job isn't logged in, so none were."), anonymous.entries.join("\n"));

    const dry = run({scenario: {exports: withIR()}, env: {...DRY, ...LOGIN, IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(dry.status, 0, dry.stdout);
    assert.deepEqual(irImports(dry), []);
    assert.match(dry.summary, /Dry run: would move 499 off IR for Beta\./);
});

test("IR activations: a run activates no more than a quarter of the league's rostered players; past that none are, and the run fails", () => {
    // withIR has 9 of 55 on IR; 7 more on IR and 2 more active make 16 of 64, a quarter
    const atCap = withIR();
    const player = (id, status) => ({id: String(id), salary: "1", contractYear: "1", status});
    atCap.rosters.franchise[1].player.push(...[490, 491, 492, 493, 494, 495, 496].map((id) => player(id, "INJURED_RESERVE")), player(480, "ROSTER"), player(481, "ROSTER"));
    const applied = run({scenario: {exports: atCap}, env: {...LOGIN, IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(applied.status, 0, applied.stdout);
    assert.deepEqual(irImports(applied).map((data) => data.FRANCHISE_ID), ["0001", "0002"]);

    const overCap = structuredClone(atCap);
    overCap.rosters.franchise[1].player.push(player(497, "INJURED_RESERVE"));
    const refused = run({scenario: {exports: overCap}, env: {...LOGIN, IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(refused.status, 1);
    assert.deepEqual(irImports(refused), []);
    const flag = "IR activations: 17 of the league's 65 rostered players are listed on injured reserve, more than the quarter expected, so none were activated. "
        + "Check MFL's rosters and move them off IR on MFL's Injured Reserve page by hand.";
    assert.deepEqual(irEntries(refused), [flag]);
    assert.match(refused.summary, /^## Daily chores: Needs attention/);
    assert.match(refused.stdout, /::error title=Daily chores need attention::.*17 of the league's 65 rostered players/);
    // a dry run refuses as a run that applies would
    const dry = run({scenario: {exports: overCap}, env: {...DRY, ...LOGIN, IR_ACTIVATIONS: "apply"}, now: SEASON_OVER});
    assert.equal(dry.status, 1);
    assert.ok(dry.stdout.includes(flag), dry.stdout);
});

const ALL_APPLY = {DROP_PENALTIES: "apply", CONTRACT_YEARS: "apply", PAYOUTS: "apply"};

test("a dry run writes nothing, with every chore set to apply and work for each", () => {
    const result = run({
        scenario: {exports: {...withAdds(league()), ...scoredWeeks(9), accounting: {}}, waivers: waiversPage("2 years")},
        env: {...DRY, ...LOGIN, ...ALL_APPLY},
        now: "2026-12-01T12:00:00Z",
        files: {}
    });
    assert.deepEqual(imports(result), []);
    assert.ok(!result.requests.some((request) => request.url.includes("/import")));
    assert.deepEqual(result.output, {changed: "false", publish: "false"});
    assert.ok(!existsSync(join(result.dataDir, "chore-log.md")));
    assert.ok(!existsSync(join(result.dataDir, "data")));
    assert.match(result.stdout, /Dry run: would charge/);
    assert.match(result.stdout, /Dry run: would set/);
    assert.match(result.stdout, /Dry run: would record/);
    assert.match(result.stdout, /Dry run: would take the 2026 franchise salary snapshot/);
    assert.match(result.summary, /^## Daily chores \(dry run\): /);
    assert.match(result.summary, /League 48571, the 2026 season, v2's rules.*writes to MFL weren't tested/);
    assert.equal(mflRequests(result), 29);
});

test("without DRY_RUN, a run's settings are ignored and an unlisted league is still refused", () => {
    const refused = run({env: {DRY_RUN: "false", MFL_LEAGUE_ID: "99999", MFL_SETTINGS: '{"wordmark": "X"}'}});
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /League 99999 isn't listed/);
    const real = run({env: {DRY_RUN: "false", MFL_SETTINGS: "not json", DROP_PENALTIES: "apply", ...LOGIN}});
    assert.ok(imports(real).length);
});

test("a dry run may name an unlisted league, and takes its settings", () => {
    const over = league({alphaSalary: 150});
    const plain = run({scenario: {exports: over}, env: {...DRY, MFL_LEAGUE_ID: "99999"}});
    assert.equal(plain.status, 0, plain.stdout);
    const capped = run({scenario: {exports: over}, env: {...DRY, MFL_LEAGUE_ID: "99999", MFL_SETTINGS: '{"salaryCap": 100}'}});
    assert.equal(capped.status, 0, capped.stderr);
    assert.match(capped.stdout, /Over the cap: Alpha/);
    assert.match(capped.summary, /with the settings \{"salaryCap": 100\}/);
});

test("a dry run refuses settings it can't use, and any on a listed league", () => {
    const cases = [
        [{MFL_LEAGUE_ID: "99999", MFL_SETTINGS: "not json"}, /settings line must be an object/],
        [{MFL_LEAGUE_ID: "99999", MFL_SETTINGS: "null"}, /settings line must be an object/],
        [{MFL_LEAGUE_ID: "99999", MFL_SETTINGS: '{"nope": 1}'}, /nope isn't a setting/],
        [{MFL_SETTINGS: '{"wordmark": "X"}'}, /League 48571 is listed/]
    ];
    for (const [env, message] of cases) {
        const result = run({env: {...DRY, ...env}});
        assert.equal(result.status, 1, JSON.stringify(env));
        assert.match(result.stderr, message);
        assert.equal(result.requests.length, 0);
    }
});

test("a dry run's host, version and time are checked before anything is sent", () => {
    const cases = [
        [{MFL_LEAGUE_ID: " 48571"}, /league must be its id/],
        [{MFL_HOST: "https://example.com"}, /host must be on myfantasyleague\.com/],
        [{MFL_HOST: "https://myfantasyleague.com.example.com"}, /host must be on myfantasyleague\.com/],
        [{RULES_VERSION: "../../x"}, /RULES_VERSION must name a version/],
        [{NOW: "soon"}, /NOW must be an ISO time/],
        [{SEASON: "last"}, /SEASON a year/]
    ];
    for (const [env, message] of cases) {
        const result = run({env: {...DRY, ...LOGIN, ...env}});
        assert.equal(result.status, 1, JSON.stringify(env));
        assert.match(result.stderr, message);
        assert.equal(result.requests.length, 0);
    }
});

test("a dry run on a league the login isn't in sends it no session, and says what wasn't checked", () => {
    const result = run({
        scenario: {exports: withAdds(league())},
        env: {...DRY, ...LOGIN, MFL_LEAGUE_ID: "99999"}
    });
    assert.equal(result.status, 0, result.stdout);
    const league99999 = result.requests.filter((request) => request.url.includes("L=99999"));
    assert.ok(league99999.length);
    const afterLogin = result.requests.slice(result.requests.findIndex((request) => request.url.includes("/login")));
    assert.ok(afterLogin.filter((request) => request.url.includes("www44.")).every((request) => request.cookie === null));
    assert.ok(!result.requests.some((request) => /TYPE=(messageBoard|calendar|accounting)/.test(request.url)));
    assert.match(result.summary, /Public data only.*Contract years, payouts and the final cut-down date weren't checked/);
    assert.match(result.summary, /Contract years: not checked for 2 added player\(s\)/);
});

test("a dry run on a league the login is in uses the session", () => {
    const result = run({
        scenario: {myLeagues: ["48571", "99999"], exports: {...withAdds(league()), accounting: {}, weeklyResults: {}}, waivers: waiversPage("2 years")},
        env: {...DRY, ...LOGIN, MFL_LEAGUE_ID: "99999"}
    });
    assert.ok(result.requests.some((request) => request.url.includes("TYPE=messageBoard") && request.cookie));
    assert.doesNotMatch(result.summary, /Public data only/);
});

test("a dry run in a league the login is in but doesn't run fails on what MFL won't show it, like the real job", () => {
    const result = run({
        scenario: {myLeagues: ["99999"], exports: {...league(), ...scoredWeeks(9), accounting: 403}},
        env: {...DRY, ...LOGIN, MFL_LEAGUE_ID: "99999"}
    });
    assert.equal(result.status, 1);
    assert.match(result.summary, /Payouts: /);
    assert.doesNotMatch(result.summary, /Public data only/);
});

test("a dry run on the real league goes by its snapshots; another league's aren't taken for its own", () => {
    const after = "2026-12-01T12:00:00Z";
    const files = {"data/franchise-2025.json": SNAPSHOT_2025, "data/franchise-2026.json": '{"season":2026}\n'};
    const own = run({env: DRY, files, now: after});
    assert.match(own.stdout, /The 2026 franchise snapshot already exists/);
    assert.match(own.stdout, /Dry run: would publish files.*franchise-2026\.json/);
    assert.deepEqual(own.output, {changed: "false", publish: "false"});
    const other = run({env: {...DRY, MFL_LEAGUE_ID: "99999"}, files, now: after});
    assert.doesNotMatch(other.stdout, /already exists/);
    assert.match(other.stdout, /Dry run: would take the 2026 franchise salary snapshot/);
    assert.doesNotMatch(other.stdout, /would publish/);
    assert.ok(!other.requests.some((request) => request.url.includes("github.io")));
});

test("a dry run keeps the real job's limits on how much it would write", () => {
    const players = Array.from({length: 8}, (_, i) => ({id: String(400 + i), name: `Dropped, Player${i}`, position: "WR", team: "BUF"}));
    const exports = league();
    exports.players.player.push(...players);
    exports.transactions.transaction.push(...players.map((player) => ({type: "FREE_AGENT", franchise: "0002", transaction: `|${player.id},`, timestamp: String(DROPPED)})));
    exports.freeAgents.leagueUnit.player.push(...players.map((player) => ({id: player.id, salary: "1", contractYear: "1"})));
    const result = run({scenario: {exports}, env: DRY});
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.summary, /Cap chores: \d+ dropped players owe a cap penalty, more than the 6 expected in a day, so none were charged\. Check the drops and charge them on MFL.s Edit Salary Adjustments page by hand\./);
    const real = run({scenario: {exports}});
    assert.equal(real.status, 0, real.stdout);
});

// each per-run limit stops a misread export from writing at scale: nothing is sent and the run fails
test("more contract years than a day's limit: none set", () => {
    const exports = league();
    const beta = exports.rosters.franchise[1].player;
    for (let i = 0; i < 16; i++) {
        const id = String(500 + i);
        exports.players.player.push({id, name: `Added, Player${i}`, position: "WR", team: "BUF"});
        beta[i + 1] = {id, salary: "1", contractYear: "0", status: "ROSTER"};
        exports.transactions.transaction.push({type: "FREE_AGENT", franchise: "0002", transaction: `${id},|`, timestamp: String(ADDED)});
    }
    Object.assign(exports, {messageBoard: {thread: []}, messageBoardThread: {post: []}});
    const result = run({scenario: {exports}, env: {...LOGIN, CONTRACT_YEARS: "apply"}});
    assert.equal(result.status, 1);
    assert.ok(result.entries.some((entry) => /^Contract years: 16 added players are waiting for contract years, more than the 15 expected in a day, so none were set\. Check the adds and set their years on MFL.s Edit Player Salaries and Contracts page by hand\.$/.test(entry)), result.entries.join("\n"));
    assert.ok(!imports(result).some((data) => data.TYPE === "salaries"));
});

test("more default lengths than a quarter of the rostered players: none set", () => {
    const exports = league();
    exports.rosters.franchise.forEach((team) => team.player.slice(0, 7).forEach((player) => Object.assign(player, {contractYear: "0", salary: "2"})));
    Object.assign(exports, {
        messageBoard: {thread: []},
        calendar: {event: [{type: "CUSTOM", start_time: String(at("2026-09-08T23:00:00Z")), title: "Final cut-down"}]}
    });
    const result = run({scenario: {exports}, env: {...LOGIN, CONTRACT_YEARS: "apply"}, now: "2026-09-11T12:00:00Z"});
    assert.equal(result.status, 1);
    assert.ok(result.entries.some((entry) => /14 of 46 rostered players would get the default 1 year, more than expected, so no lengths were set\. Check the rosters and set them on MFL.s Edit Player Salaries and Contracts page by hand\./.test(entry)), result.entries.join("\n"));
    assert.ok(!imports(result).some((data) => data.TYPE === "salaries"));
});

test("more payouts than a run's limit: none recorded", () => {
    // every regular season week a three-way tie: 42 weekly records once week 15 has kicked off
    const weeklyResults = Array.from({length: 17}, (_, i) => ({week: String(i + 1), matchup: [{franchise: ["0001", "0002", "0003"].map((id) => ({id, score: "100"}))}]}));
    const exports = {...league(), "weeklyResults:YTD": {weeklyResults}, accounting: {entry: []}};
    const result = run({scenario: {exports}, env: {...LOGIN, PAYOUTS: "apply"}, now: "2026-12-19T12:00:00Z"});
    assert.equal(result.status, 1);
    assert.ok(result.entries.some((entry) => /payouts are waiting to be recorded, more than the 30 expected, so none were/.test(entry)), result.entries.join("\n"));
    assert.ok(!imports(result).some((data) => data.TYPE === "accounting"));
});

test("the login's leagues are recognized by their address too", () => {
    const result = run({
        scenario: {myLeagues: [], leagueUrls: ["https://www44.myfantasyleague.com/2026/home/99999"], exports: league()},
        env: {...DRY, ...LOGIN, MFL_LEAGUE_ID: "99999"}
    });
    assert.doesNotMatch(result.summary, /Public data only/);
});

test("a dry run on a league new this season doesn't need a site for last season", () => {
    const result = run({scenario: {seasons: [2026]}, env: {...DRY, MFL_LEAGUE_ID: "99999"}, now: "2026-12-01T12:00:00Z"});
    assert.equal(result.status, 0, result.stdout);
    assert.match(result.stdout, /Dry run: would take the 2026 franchise salary snapshot/);
});

test("a dry run passes on what's for the commissioner, as the real job does, and writes no items", () => {
    const result = run({scenario: {exports: league({alphaSalary: 290})}, env: DRY});
    assert.equal(result.status, 0, result.stdout);
    assert.match(result.stdout, /::warning title=For the commissioner::- Over the cap: Alpha/);
    assert.match(result.summary, /OK, with items for the commissioner/);
    assert.equal(result.commissioner, null);
    assert.deepEqual(result.output, {changed: "false", publish: "false"});
});

test("the team icons' stills are made, committed and published, from wherever the pictures are", async () => {
    const red = await sharp({create: {width: 40, height: 20, channels: 3, background: "#ff0000"}}).png().toBuffer();
    const exports = league();
    exports.league.franchises.franchise[0].icon = "https://www44.myfantasyleague.com/fflnetdynamic2026/48571_franchise_icon0001.png";
    exports.league.franchises.franchise[1].icon = "https://pictures.example/beta.gif";
    const STILL_0001 = stillFile("0001", "https://www44.myfantasyleague.com/fflnetdynamic2026/48571_franchise_icon0001.png");
    const pictures = {
        "https://www44.myfantasyleague.com/fflnetdynamic2026/48571_franchise_icon0001.png": {base64: red.toString("base64"), etag: '"a1"'},
        "https://pictures.example/beta.gif": 404
    };
    const env = {...LOGIN, MFL_USER_AGENT: "registered-name"};
    const first = run({scenario: {exports, pictures}, env});
    assert.equal(first.status, 0, first.stdout);
    assert.ok(first.entries.includes("Updated the team icons of Alpha."), first.entries.join("\n"));
    // gone until its owner changes it: the commissioner's, with lists showing the upload meanwhile
    assert.ok(first.entries.some((entry) => /^Team icons: Beta's icon \(https:\/\/pictures\.example\/beta\.gif\) can't be made into a still for lists \(HTTP 404\)/.test(entry)), first.entries.join("\n"));
    assert.ok(existsSync(join(first.dataDir, "data", "icons", STILL_0001)));
    assert.deepEqual(first.output, {changed: "true", publish: "true"});
    // neither the session nor the name registered with MFL goes with a picture's request
    const asked = first.requests.filter((request) => request.url in pictures);
    assert.equal(asked.length, 2);
    assert.ok(asked.every((request) => request.cookie === null && request.userAgent === "fuadmflsite-icons (github.com/bborchardt/fuadmflsite)"));
    // the picture on MFL's servers counts in the run's requests to MFL; the one elsewhere doesn't
    const toMfl = first.requests.filter((request) => new URL(request.url).hostname.endsWith("myfantasyleague.com"));
    assert.ok(toMfl.some((request) => request.url.endsWith("icon0001.png")));
    assert.ok(first.summary.endsWith(`\n${toMfl.length} requests to MFL.\n`), first.summary);

    // the next day, with the still published: nothing to do
    const still = readFileSync(join(first.dataDir, "data", "icons", STILL_0001));
    const next = run({
        scenario: {exports, pictures, published: {"franchise-2025.json": SNAPSHOT_2025, [`icons/${STILL_0001}`]: {base64: still.toString("base64")}}},
        env,
        files: {"data/franchise-2025.json": SNAPSHOT_2025, [`data/icons/${STILL_0001}`]: still, "icon-sources.json": readFileSync(join(first.dataDir, "icon-sources.json"), "utf8")}
    });
    assert.equal(next.requests.find((request) => request.url.endsWith("icon0001.png")).ifNoneMatch, '"a1"');
    assert.ok(!next.entries.some((entry) => /team icons/.test(entry)));
    assert.equal(next.output.publish, "false");
    // a still on league-data the site doesn't have yet is published
    const unpublished = run({scenario: {exports, pictures}, env, files: {"data/franchise-2025.json": SNAPSHOT_2025, [`data/icons/${STILL_0001}`]: still, "icon-sources.json": readFileSync(join(first.dataDir, "icon-sources.json"), "utf8")}});
    assert.equal(unpublished.output.publish, "true");
    // a dry run makes none
    const dry = run({scenario: {exports, pictures}, env: {...env, ...DRY}});
    assert.match(dry.summary, /- Dry run: would update the team icons of Alpha\./);
    assert.ok(!existsSync(join(dry.dataDir, "data", "icons")));
});

test("RFA salaries: after the rollover and before week 1, players gone from 1 year to 0 are set to $0.01", () => {
    // 2027, renewed; Alpha's 100 went from 1 year to 0, Beta's 200 too after a trade from Alpha; 101 is
    // already at $0.01, 102 went from 2 to 1, and 900 is a rookie
    const last = league();
    const exports = league();
    const alpha = exports.rosters.franchise[0].player;
    const beta = exports.rosters.franchise[1].player;
    Object.assign(alpha[0], {contractYear: "0"});
    Object.assign(alpha[1], {contractYear: "0", salary: "0.01"});
    Object.assign(beta[0], {contractYear: "0", salary: "3"});
    last.rosters.franchise[1].player[0].salary = "3";
    last.rosters.franchise[0].player[2].contractYear = "2";
    alpha.push({id: "900", salary: "2", contractYear: "0", status: "ROSTER"});
    exports.players.player.push({id: "900", name: "Rookie, Some", position: "WR", team: "BUF"});
    // last season's 1-year players since: 103 dropped and won back by Beta at the same $1, waiting
    // for his years; 104 re-signed at $6
    const won = alpha.splice(3, 1)[0];
    beta.push({...won, contractYear: "0"});
    exports.transactions.transaction.push({type: "BBID_WAIVER", franchise: "0002", transaction: "103,|1.00|", timestamp: String(at("2027-03-30T12:00:00Z"))});
    Object.assign(alpha[3], {contractYear: "0", salary: "6"});
    const scenario = {seasons: [2026, 2027], exports: {...exports, "rosters@2026": last.rosters, "weeklyResults:YTD": {}}, published: {}};
    const rfaEntries = (result) => result.entries.filter((entry) => /RFA/.test(entry));
    const spring = "2027-04-01T12:00:00Z";

    const dry = run({scenario, now: spring, files: {}});
    assert.deepEqual(rfaEntries(dry), [
        "RFA_SALARIES isn't \"apply\": would set RFA A0 Player (Alpha) to $0.01.",
        "RFA_SALARIES isn't \"apply\": would set RFA B0 Player (Beta) to $0.01."
    ]);
    const applied = run({scenario, env: {...LOGIN, RFA_SALARIES: "apply"}, now: spring, files: {}});
    assert.deepEqual(rfaEntries(applied), ["Set RFA A0 Player (Alpha) to $0.01.", "Set RFA B0 Player (Beta) to $0.01."]);
    const posted = imports(applied).filter((body) => body.TYPE === "salaries" && /0\.01/.test(body.DATA));
    assert.deepEqual(posted.map((body) => [body.APPEND, body.DATA]), [["1",
        '<salaries><leagueUnit unit="LEAGUE"><player id="100" salary="0.01" contractYear="0"/><player id="200" salary="0.01" contractYear="0"/></leagueUnit></salaries>']]);
    assert.deepEqual(JSON.parse(readFileSync(join(applied.dataDir, "rfa-salaries.json"), "utf8")), {2027: ["100", "200"]});
    // one set before is settled since: 100 kept at the auction for $1, last season's salary too
    const kept = run({scenario, env: {...LOGIN, RFA_SALARIES: "apply"}, now: spring, files: {"rfa-salaries.json": JSON.stringify({2027: ["100"]})}});
    assert.deepEqual(rfaEntries(kept), ["Set RFA B0 Player (Beta) to $0.01."]);
    assert.deepEqual(JSON.parse(readFileSync(join(kept.dataDir, "rfa-salaries.json"), "utf8")), {2027: ["100", "200"]});

    // a league in its first season (or a test league without last season) has no RFAs, and isn't flagged
    const first = run({scenario: {...scenario, seasons: [2027]}, env: {...LOGIN, RFA_SALARIES: "apply"}, now: spring, files: {}});
    assert.deepEqual(rfaEntries(first), []);
    assert.match(first.stdout, /The league has no 2026 site, so it has no RFAs\./);
    assert.ok(!/RFA salaries:/.test(first.summary), first.summary);

    // once week 1 has kicked off, nothing
    const fall = run({scenario, env: {...LOGIN, RFA_SALARIES: "apply"}, now: "2027-09-20T12:00:00Z", files: {}});
    assert.deepEqual(rfaEntries(fall), []);
    assert.match(fall.stdout, /Week 1 has kicked off; RFA salaries are set only before it\./);

    // most of the league at 0 looks like a misread: none set, and a flag
    const misread = structuredClone(scenario);
    misread.exports.rosters.franchise.forEach((team) => team.player.forEach((player) => {
        player.contractYear = "0";
    }));
    const flagged = run({scenario: misread, env: {...LOGIN, RFA_SALARIES: "apply"}, now: spring, files: {}});
    assert.equal(flagged.status, 1);
    assert.match(flagged.summary, /RFA salaries: 4\d of 47 rostered players look like RFAs, more than expected, so none were set to \$0\.01\. Check the rosters against last season.s and set them on MFL.s Edit Player Salaries and Contracts page by hand\./);
    assert.ok(!imports(flagged).some((body) => /0\.01/.test(body.DATA || "")));
});

test("offseason lengths: read from the form's posts only, flagged past the cut-down, 1 year from week 1", () => {
    // draft day: Alpha's A0–A2 and Beta's B0 at 0 years with a salary; Alpha posted A0 and A1 with the
    // form, Beta by hand
    const exports = league();
    const [alpha, beta] = exports.rosters.franchise.map((team) => team.player);
    alpha.slice(0, 3).forEach((player) => Object.assign(player, {contractYear: "0", salary: "2"}));
    Object.assign(beta[0], {contractYear: "0", salary: "5"});
    const posted = at("2026-09-01T18:00:00Z");
    const formBody = "Contract lengths, sent from the league site:<br />Player, A0 BUF WR: 3 years<br />Player, A1 BUF WR: 1 year";
    Object.assign(exports, {
        messageBoard: {thread: [{id: "8001", subject: "Rosters loaded, contract lengths due", lastPostTime: String(posted)}, {id: "8002", subject: "Trade talk", lastPostTime: String(posted)}]},
        messageBoardThread: {post: [
            {franchise: "0001", postTime: String(posted), body: formBody},
            {franchise: "0002", postTime: String(posted), body: "B0 - 2 years"}
        ]},
        calendar: {event: [{type: "CUSTOM", start_time: String(at("2026-09-08T23:00:00Z")), title: "Final cut-down"}]}
    });
    const lengthEntries = (result) => result.entries.filter((entry) => /would set|^Set |Contract lengths/.test(entry));
    const draftWeek = "2026-09-02T12:00:00Z";

    const dry = run({scenario: {exports}, env: LOGIN, now: draftWeek});
    assert.deepEqual(lengthEntries(dry), [
        "Contract lengths: Beta posted lengths without the form, which the job doesn't read: \"B0 - 2 years\". Set them on MFL's Edit Player Salaries and Contracts page, or ask them to use the form.",
        "CONTRACT_YEARS isn't \"apply\": would set A0 Player (Alpha) to 3 years (the form).",
        "CONTRACT_YEARS isn't \"apply\": would set A1 Player (Alpha) to 1 year (the form)."
    ]);
    assert.equal(dry.status, 0);
    // only topics about contracts are read
    assert.deepEqual(dry.requests.filter((request) => /TYPE=messageBoardThread/.test(request.url)).map((request) => new URL(request.url).searchParams.get("THREAD")), ["8001"]);

    const applied = run({scenario: {exports}, env: {...LOGIN, CONTRACT_YEARS: "apply"}, now: draftWeek});
    assert.deepEqual(imports(applied).filter((body) => body.TYPE === "salaries").map((body) => body.DATA), [
        '<salaries><leagueUnit unit="LEAGUE"><player id="100" salary="2" contractYear="3"/><player id="101" salary="2" contractYear="1"/></leagueUnit></salaries>'
    ]);

    // past the cut-down, what's missing is flagged, for the late penalty
    const late = run({scenario: {exports}, env: LOGIN, now: "2026-09-09T12:00:00Z"});
    assert.ok(late.entries.includes("Contract lengths: Alpha has 1 player(s) without a length since the cut-down date: A2 Player. Charge the late penalty on MFL's Edit Salary Adjustments page (bylaw 12.6)."));
    assert.ok(late.entries.includes("Contract lengths: Beta has 1 player(s) without a length since the cut-down date: B0 Player. Charge the late penalty on MFL's Edit Salary Adjustments page (bylaw 12.6)."));

    // from week 1's kickoff, 1 year for what's missing
    const kicked = run({scenario: {exports}, env: LOGIN, now: "2026-09-11T12:00:00Z"});
    assert.ok(kicked.entries.includes("CONTRACT_YEARS isn't \"apply\": would set A2 Player (Alpha) to 1 year (none by week 1: the default)."));
    assert.ok(kicked.entries.includes("CONTRACT_YEARS isn't \"apply\": would set B0 Player (Beta) to 1 year (none by week 1: the default)."));
    assert.ok(kicked.entries.includes("CONTRACT_YEARS isn't \"apply\": would set A0 Player (Alpha) to 3 years (the form)."));

    // one added after the cut-down date owes his within the hour, as in season: never late for the form
    const added = structuredClone(exports);
    added.transactions.transaction.push({type: "FREE_AGENT", franchise: "0001", transaction: "102,|", timestamp: String(at("2026-09-09T12:00:00Z"))});
    const after = run({scenario: {exports: added, waivers: waiversPage("")}, env: LOGIN, now: "2026-09-09T18:00:00Z"});
    assert.ok(!after.entries.some((entry) => /late penalty.*A2 Player/.test(entry)), after.entries.join("\n"));
    assert.ok(after.entries.some((entry) => /A2 Player.*default/.test(entry) && !/week 1/.test(entry)), after.entries.join("\n"));
});

test("offseason lengths: an add before week 1 waits for the form, not the hour", () => {
    // Olave and Waddle added in the offseason, nothing posted: no default at the hour
    const exports = {...withAdds(league()), messageBoard: {thread: []}};
    exports.transactions.transaction.forEach((transaction) => {
        transaction.timestamp = String(at("2026-08-20T12:00:00Z"));
    });
    const result = run({scenario: {exports, waivers: waiversPage("")}, env: LOGIN, now: "2026-08-25T12:00:00Z"});
    assert.ok(!result.entries.some((entry) => /Olave|Waddle/.test(entry)), result.entries.join("\n"));
});

// Week 6 (from 15 Oct): Beta starts Tyler Warren (TE, IND, Thursday's game) and B0 Player, and posted
// "If Tyler Warren is out, start Josh Allen" (QB, BUF, Sunday) the day before; nflverse has Warren
// inactive. The league starts 2: QB 0-1, WR 0-2, TE 0-1.
const WEEK6 = WEEK1 + 5 * 7 * 86400;
// `saved`: MFL's result once the week is recalculated; `details`: Lineup Details' rows after Beta's own
function backups({post = "If Tyler Warren is out, start Josh Allen", warrenScore = "0", saved = "13589,200,", details = "", teams = [["IND", "KCC"], ["BUF"]]} = {}) {
    const base = league();
    const roster = structuredClone(base.rosters);
    roster.franchise[1].player.push({id: "17102", salary: "1", contractYear: "1", status: "ROSTER"}, {id: "13589", salary: "1", contractYear: "1", status: "ROSTER"});
    const exports = {
        ...base,
        players: {player: [...base.players.player, {id: "17102", name: "Warren, Tyler", position: "TE", team: "IND"}, {id: "13589", name: "Allen, Josh", position: "QB", team: "BUF"}]},
        league: {...base.league, starters: {count: "2", position: [{name: "QB", limit: "0-1"}, {name: "WR", limit: "0-2"}, {name: "TE", limit: "0-1"}]}},
        messageBoard: {thread: [{id: "8001", subject: "Conditional starters", lastPostTime: String(WEEK6 - 86400)}]},
        "rosters:6": roster,
        "nflSchedule:6": {week: "6", matchup: teams.map((ids, i) => ({kickoff: String(WEEK6 + i * 3 * 86400), team: ids.map((id) => ({id}))}))},
        "playerScores:6": {playerScore: [{id: "17102", score: warrenScore}]},
        "weeklyResults:6": {matchup: [{franchise: [{id: "0002", starters: "17102,200,"}]}]}
    };
    const fixture = (name) => readFileSync(join(root, "tests", "fixtures", "backups", name), "utf8");
    const box = (pos, id, checked) => `<input type="checkbox" name="${pos}0002" value="${id}"${checked ? ' checked="checked"' : ""}>`;
    return {
        exports,
        recalculated: {"weeklyResults:6": {matchup: [{franchise: [{id: "0002", starters: saved}]}]}},
        files: {
            "https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_2026.csv": fixture("roster_weekly.csv"),
            "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv": fixture("db_playerids.csv")
        },
        pages: {
            "/2026/mb/topic_show.pl?bid=202648571&tid=8001": `<body id="body_board_show"><div class='frm pst' id='pid1'><table><tr class="oddtablerow"><td class="poster"><a href='/2026/options?L=48571&amp;F=0002&amp;O=01'>Beta</a></td><td class="message"><span class='htt'>Date</span> Wed Oct 14 9:00:00 a.m. CT 2026</td></tr><tr class="eventablerow"><td class="poster"></td><td class="message">${post}</td></tr></table></div>`,
            "/2026/options?L=48571&O=210&FRANCHISE=0002&W=6": `<table class="report"><tr><th>Date/Time Lineup Submitted</th></tr><tr class="oddtablerow"><td class="week">6</td><td></td><td>Warren, Tyler IND TE, Player, B0 BUF WR</td><td></td><td>Wed Oct 14 9:05:00 a.m. CT 2026</td></tr>${details}</table>`,
            "/2026/lineup?L=48571&WEEK=6&F=0002": `<form action="https://www44.myfantasyleague.com/2026/lineup" method="post"><input type="hidden" name="FRANCHISE" value="0002"><input type="hidden" name="LEAGUE_ID" value="48571"><input type="hidden" name="WEEK" value="6"><input type="hidden" name="FORM" value="1"><input type="hidden" name="lineup_expires" value="1">${box("QB", "13589")}${box("WR", "200", true)}${box("TE", "17102", true)}<textarea name="MESSAGE0002"></textarea><input type="submit" name="SUBMIT" value="Submit Lineup"></form>`,
            "/2026/csetup?L=48571&C=RECALC": `<form action="csetup" method="post"><input type="hidden" name="form_name" value="recalc"><input type="hidden" name="LEAGUE_ID" value="48571"><input type="hidden" name="C" value="RECALC"><input type="hidden" name="input_expires" value="1"><select name="WEEK"><option value="6">Week 6</option></select></form>`
        }
    };
}
// a season the chore has run in, from week 1
const BACKUP_FILES = {"data/franchise-2025.json": SNAPSHOT_2025, "backup-starters.json": "{\"2026\": []}\n"};
const posted = (result, page) => result.requests.filter((request) => request.method === "POST" && new URL(request.url).pathname === `/2026/${page}`)
    .map((request) => [...new URLSearchParams(request.body)]);

test("backup starters off unless asked for: nothing read or posted, and flagged only for a value the job doesn't know", () => {
    for (const [env, status] of [[LOGIN, 0], [{...LOGIN, BACKUP_STARTERS: "no"}, 1]]) {
        const result = run({scenario: backups(), files: BACKUP_FILES, env});
        assert.equal(result.status, status, result.stdout);
        assert.deepEqual(posted(result, "lineup"), []);
        assert.ok(!result.requests.some((request) => /O=210|messageBoard/.test(request.url)), "no lineup details or board read");
        assert.match(result.stdout, /Backup starters: off \(BACKUP_STARTERS isn't apply or log\)\./);
        assert.deepEqual(result.entries.filter((entry) => entry.startsWith("BACKUP_STARTERS is")).length, status);
    }
});

test("backup starters: an inactive starter's backup goes in, the week is recalculated and settled, nothing posted", () => {
    const result = run({scenario: backups(), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    const lineup = posted(result, "lineup");
    assert.equal(lineup.length, 1);
    assert.deepEqual(lineup[0].filter(([name]) => /^(QB|WR|TE)0002$/.test(name)), [["QB0002", "13589"], ["WR0002", "200"]]);
    assert.deepEqual(Object.fromEntries(posted(result, "csetup")[0]), {form_name: "recalc", LEAGUE_ID: "48571", C: "RECALC", input_expires: "1",
        WEEK: "6", SENDMAIL: "No", PREVWEEK: "No", SUBMIT: "Recalculate Standings"});
    // the forms as the commissioner, the session's own cookie with MFL's
    assert.ok(result.requests.filter((request) => request.method === "POST" && /\/(lineup|csetup)$/.test(request.url))
        .every((request) => request.cookie === "MFL_USER_ID=abc+def=; MFL_IS_COMMISH=yes"));
    assert.deepEqual(imports(result).filter((each) => each.TYPE === "messageBoard"), []);
    assert.ok(result.entries.includes("Backup starters: set Beta's week 6 lineup and recalculated the week: Josh Allen started for Tyler Warren, who was inactive."), result.entries.join("\n"));
    // weeks 1-5, over without backups, are settled with it
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
    assert.equal(result.output.changed, "true");

    // settled: not read again
    const again = run({scenario: backups(), env: {...LOGIN, BACKUP_STARTERS: "apply"}, files: {"data/franchise-2025.json": SNAPSHOT_2025, "backup-starters.json": "{\"2026\": [1, 2, 3, 4, 5, 6]}\n"}});
    assert.equal(again.status, 0, again.stdout);
    assert.ok(!again.requests.some((request) => /O=210.*W=6|\/lineup|csetup/.test(request.url)));
});

// Saturday 17 Oct: Thursday's game, Beta's pair both in it, is over, and Sunday's isn't
const MID_WEEK = "2026-10-17T12:00:00Z";
const EARLY = {teams: [["IND", "BUF"], ["KCC"]]};
const EARLY_FILES = {...BACKUP_FILES, "backup-starters.json": "{\"2026\": [1, 2, 3, 4, 5]}\n"};
const lineupOf = (fields) => fields.filter(([name]) => /^(QB|WR|TE)0002$/.test(name));

test("backup starters: a backup goes in once both games are over, the week left open and not recalculated", () => {
    const apply = {...LOGIN, BACKUP_STARTERS: "apply"};
    const scenario = backups(EARLY);
    const details = "/2026/options?L=48571&O=210&FRANCHISE=0002&W=6";
    scenario.pages[details] = scenario.pages[details].replace("<td></td><td>Wed Oct 14 9:05", "<td>Good luck</td><td>Wed Oct 14 9:05");
    const result = run({scenario, files: EARLY_FILES, env: apply, now: MID_WEEK});
    assert.equal(result.status, 0, result.stdout);
    const lineup = posted(result, "lineup");
    assert.deepEqual(lineup.map(lineupOf), [[["QB0002", "13589"], ["WR0002", "200"]]]);
    // the member's own message stays on the lineup
    assert.deepEqual(lineup[0].filter(([name]) => name === "MESSAGE0002"), [["MESSAGE0002", "Good luck"]]);
    assert.deepEqual(posted(result, "csetup"), []);
    assert.deepEqual(result.entries.filter((entry) => entry.startsWith("Backup starters")), ["Backup starters: set Beta's week 6 lineup: Josh Allen started for Tyler Warren, who was inactive."]);
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5]});
    assert.equal(result.output.changed, "true");

    // the next run finds it done; one after the week settles it, MFL having scored it
    const swapped = `<tr class="eventablerow"><td class="week">6</td><td>(C)</td><td>Allen, Josh BUF QB, Player, B0 BUF WR</td><td></td><td>Sat Oct 17 7:00:00 a.m. CT 2026</td></tr>`;
    const next = run({scenario: backups({...EARLY, details: swapped}), files: EARLY_FILES, env: apply, now: "2026-10-17T20:00:00Z"});
    assert.deepEqual([next.status, posted(next, "lineup")], [0, []]);
    const after = backups({...EARLY, details: swapped});
    after.exports["weeklyResults:6"] = after.recalculated["weeklyResults:6"];
    const end = run({scenario: after, files: EARLY_FILES, env: apply});
    assert.deepEqual([end.status, posted(end, "lineup"), posted(end, "csetup")], [0, [], []]);
    assert.deepEqual(JSON.parse(readFileSync(join(end.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
});

test("backup starters: before the week's end a run waits, saying nothing for the commissioner, unless the swap is certain", () => {
    const early = (scenario, env = {BACKUP_STARTERS: "apply"}, now = MID_WEEK) => {
        const result = run({scenario, files: EARLY_FILES, env: {...LOGIN, ...env}, now});
        assert.equal(result.status, 0, result.stdout);
        assert.deepEqual([posted(result, "lineup"), result.entries.filter((entry) => entry.startsWith("Backup starters"))], [[], []], result.stdout);
        return result;
    };
    // the backup's game still to come
    early(backups());
    // no game over yet: no lineup read
    assert.ok(!early(backups(EARLY), undefined, "2026-10-15T12:00:00Z").requests.some((request) => /O=210/.test(request.url)));
    // the inactive lists not in yet
    const unlisted = backups(EARLY);
    const rosters = Object.keys(unlisted.files)[0];
    // Allen's team's not in yet, Warren's in
    unlisted.files[rosters] = unlisted.files[rosters].split("\n").filter((row) => !/,BUF,.*,INA,/.test(row)).join("\n");
    assert.match(unlisted.files[rosters], /,INA,/);
    early(unlisted);
    // the pair's game under four hours old
    early(backups(EARLY), undefined, new Date((WEEK6 + 4 * 3600 - 60) * 1000).toISOString());
    // MFL's form has no box for the backup
    const boxless = backups(EARLY);
    boxless.pages["/2026/lineup?L=48571&WEEK=6&F=0002"] = boxless.pages["/2026/lineup?L=48571&WEEK=6&F=0002"].replace(/<input type="checkbox" name="QB0002"[^>]*>/, "");
    assert.match(early(boxless).stdout, /MFL's form can't take the backup/);
    // a request it can't read is told at the week's end
    early(backups({...EARLY, post: "If B0 Player maybe"}));
    // the starter was active, or scored
    early(backups({...EARLY, warrenScore: "4.5"}));
    // the member changed the lineup while it was read: MFL's form has another
    const changed = backups(EARLY);
    const form = "/2026/lineup?L=48571&WEEK=6&F=0002";
    changed.pages[form] = changed.pages[form].replace(/(value="200") checked="checked"/, "$1");
    assert.match(early(changed).stdout, /Beta's week 6 lineup isn't as it was read/);
    // only logging: said in the run's log, not each day in the chore log
    assert.match(early(backups(EARLY), {BACKUP_STARTERS: "log"}).stdout, /BACKUP_STARTERS isn't "apply": would set Beta's week 6 lineup: Josh Allen started for Tyler Warren, who was inactive\./);
});

test("backup starters: a mid-week lineup MFL turns away is read again before it's sent again", () => {
    const apply = {...LOGIN, BACKUP_STARTERS: "apply"};
    const lineupRequests = (result) => result.requests.filter((request) => request.url && new URL(request.url).pathname === "/2026/lineup").map((request) => request.method || "GET");
    const once = run({scenario: {...backups(EARLY), turnedAway: {"/2026/lineup": 1}}, files: EARLY_FILES, env: apply, now: MID_WEEK});
    assert.equal(once.status, 0, once.stdout);
    assert.deepEqual(lineupRequests(once), ["GET", "POST", "GET", "POST"]);
    assert.ok(once.entries.includes("Backup starters: set Beta's week 6 lineup: Josh Allen started for Tyler Warren, who was inactive."), once.entries.join("\n"));
    // each time: something's broken, the next run tries again
    const always = run({scenario: {...backups(EARLY), turnedAway: {"/2026/lineup": 3}}, files: EARLY_FILES, env: apply, now: MID_WEEK});
    assert.equal(always.status, 1);
    assert.equal(lineupRequests(always).length, 6);
    assert.ok(always.entries.some((entry) => entry.startsWith("Backup starters: Beta's week 6 lineup wasn't set (Josh Allen started for Tyler Warren, who was inactive); the next run tries again: MFL's Submit Lineup form failed: MFL turned it away")), always.entries.join("\n"));

    // Alpha's fails first: Beta's still goes in
    const two = backups(EARLY);
    two.exports["rosters:6"].franchise[0].player.push(...two.exports["rosters:6"].franchise[1].player);
    const topic = "/2026/mb/topic_show.pl?bid=202648571&tid=8001";
    two.pages[topic] = two.pages[topic] + two.pages[topic].replace("F=0002", "F=0001").replace("pid1", "pid2");
    const details = "/2026/options?L=48571&O=210&FRANCHISE=0002&W=6";
    two.pages[details.replace("0002", "0001")] = two.pages[details];
    two.pages["/2026/lineup?L=48571&WEEK=6&F=0001"] = "<title>Submit Lineup</title>";
    const both = run({scenario: two, files: EARLY_FILES, env: apply, now: MID_WEEK});
    assert.equal(both.status, 1);
    assert.ok(both.entries.some((entry) => /^Backup starters: Alpha's week 6 lineup wasn't set .*no lineup form/.test(entry)), both.entries.join("\n"));
    assert.equal(posted(both, "lineup").length, 1);
});

test("backup starters: a team without a matchup in a playoff week has its lineup read too", () => {
    const scenario = backups();
    // nothing submitted, so MFL's results have the lineup, beside the matchups
    const details = "/2026/options?L=48571&O=210&FRANCHISE=0002&W=6";
    scenario.pages[details] = scenario.pages[details].replace(/<tr class="oddtablerow">[\s\S]*?<\/tr>/, "");
    const beside = (results) => ({matchup: [], franchise: results.matchup[0].franchise});
    scenario.exports["weeklyResults:6"] = beside(scenario.exports["weeklyResults:6"]);
    scenario.recalculated["weeklyResults:6"] = beside(scenario.recalculated["weeklyResults:6"]);
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(posted(result, "lineup").map(lineupOf), [[["QB0002", "13589"], ["WR0002", "200"]]]);
});

test("backup starters: a run that set the lineup but failed before recalculating is finished by the next", () => {
    const details = `<tr class="eventablerow"><td class="week">6</td><td>(C)</td><td>Allen, Josh BUF QB, Player, B0 BUF WR</td><td></td><td>Tue Oct 20 2:40:00 a.m. CT 2026</td></tr>`;
    const result = run({scenario: backups({details}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(posted(result, "lineup"), []);
    assert.equal(posted(result, "csetup").length, 1);
    assert.ok(result.entries.includes("Backup starters: recalculated week 6, as MFL's results didn't have Beta's lineup yet: Josh Allen started for Tyler Warren, who was inactive."), result.entries.join("\n"));
    // the recalculation that doesn't show in MFL's results: no lineup was set this time
    const unrun = run({scenario: backups({details, saved: "17102,200,"}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(unrun.status, 1);
    assert.ok(unrun.entries.includes("Backup starters: Beta, week 6: after Recalculate Standings MFL's results still have Tyler Warren, B0 Player, so it may not have run; the next run tries again."), unrun.entries.join("\n"));
    assert.deepEqual(JSON.parse(readFileSync(join(unrun.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5]});
});

test("backup starters: MFL's saved results, not its answer, say the week was recalculated", () => {
    // an answer with a warning in it, as MFL's result pages can have, when the results show the lineup
    const scenario = backups();
    scenario.forms = {"/2026/csetup": '<h2>Calculating Week 6 Results</h2><span class="warning">Error(s) submitting lineup: the deadline has passed</span>'};
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.ok(result.entries.includes("Backup starters: set Beta's week 6 lineup and recalculated the week: Josh Allen started for Tyler Warren, who was inactive."), result.entries.join("\n"));
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
});

test("backup starters: a request MFL turns away is asked again after a wait, and fails only when turned away each time", () => {
    const details = "/2026/options?L=48571&O=210&FRANCHISE=0002&W=6";
    const apply = {...LOGIN, BACKUP_STARTERS: "apply"};
    const done = "Backup starters: set Beta's week 6 lineup and recalculated the week: Josh Allen started for Tyler Warren, who was inactive.";
    const asked = (result, address) => result.requests.filter((request) => request.url && new URL(request.url).pathname + new URL(request.url).search === address).length;
    // each wait is logged, as the fake doesn't wait it out
    const waits = (result, address) => result.stdout.split("\n").filter((line) => line === `MFL turned ${address} away with its home page; asking again in 15 seconds.`).length;

    // a page, a form's post, the commissioner switch: each turned away once, then answered
    for (const address of [details, "/2026/lineup", "/2026/csetup", "/2026/logout?L=48571&BECOME=0000"]) {
        const once = run({scenario: {...backups(), turnedAway: {[address]: 1}}, files: BACKUP_FILES, env: apply});
        assert.equal(once.status, 0, `${address}: ${once.stdout}`);
        assert.deepEqual([asked(once, address), waits(once, address)], [2, 1], address);
        assert.ok(once.entries.includes(done), `${address}: ${once.entries.join("\n")}`);
    }

    // turned away every time: two waits, then the week waits for the next run
    const always = run({scenario: {...backups(), turnedAway: {[details]: 3}}, files: BACKUP_FILES, env: apply});
    assert.equal(always.status, 1);
    assert.deepEqual([asked(always, details), waits(always, details)], [3, 2]);
    assert.ok(always.entries.includes("Backup starters: week 6 stopped: Couldn't load MFL's Beta's week 6 Lineup Details: MFL turned it away with its home page 3 times"), always.entries.join("\n"));
    assert.deepEqual(posted(always, "lineup"), []);
    assert.deepEqual(JSON.parse(readFileSync(join(always.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5]});

    // the lineup's post turned away every time: the form fails, and nothing more is posted
    const form = run({scenario: {...backups(), turnedAway: {"/2026/lineup": 3}}, files: BACKUP_FILES, env: apply});
    assert.equal(form.status, 1);
    assert.ok(form.entries.includes("Backup starters: week 6 stopped: MFL's Submit Lineup form failed: MFL turned it away with its home page 3 times"), form.entries.join("\n"));
    assert.deepEqual(posted(form, "csetup"), []);

    // the commissioner switch's own answer pointing at MFL's home page, with its cookie: taken, not waited out
    const home = run({scenario: {...backups(), commishLocation: "http://home.myfantasyleague.com"}, files: BACKUP_FILES, env: apply});
    assert.equal(home.status, 0, home.stdout);
    assert.doesNotMatch(home.stdout, /asking again/);
    assert.ok(home.entries.includes(done), home.entries.join("\n"));

    // a redirect to http is followed over https, as the login goes with it
    const plain = backups();
    plain.redirects = {[details]: `http://www44.myfantasyleague.com${details}&moved=1`};
    plain.pages[`${details}&moved=1`] = plain.pages[details];
    const insecure = run({scenario: plain, files: BACKUP_FILES, env: apply});
    assert.equal(insecure.status, 0, insecure.stdout);
    assert.ok(insecure.requests.some((request) => request.url === `https://www44.myfantasyleague.com${details}&moved=1`));
    assert.ok(!insecure.requests.some((request) => request.url && request.url.startsWith("http://")));
    assert.ok(insecure.entries.includes(done), insecure.entries.join("\n"));

    // another redirect is followed, here to the same page by another address
    const scenario = backups();
    scenario.redirects = {[details]: `${details}&moved=1`};
    scenario.pages[`${details}&moved=1`] = scenario.pages[details];
    const moved = run({scenario, files: BACKUP_FILES, env: apply});
    assert.equal(moved.status, 0, moved.stdout);
    assert.equal(asked(moved, `${details}&moved=1`), 1);
    assert.ok(moved.entries.includes(done), moved.entries.join("\n"));
});

test("backup starters: a player MFL's form has no box for is flagged, the rest of the week goes on", () => {
    const scenario = backups();
    scenario.pages["/2026/lineup?L=48571&WEEK=6&F=0002"] = scenario.pages["/2026/lineup?L=48571&WEEK=6&F=0002"].replace(/<input type="checkbox" name="QB0002"[^>]*>/, "");
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0);
    assert.ok(result.entries.includes("Backup starters: Beta's week 6 lineup wasn't set, as MFL's form has no box for Josh Allen (on a bye, or no longer on the team); it should be Josh Allen, B0 Player."), result.entries.join("\n"));
    assert.deepEqual([posted(result, "lineup"), posted(result, "csetup"), imports(result).filter((each) => each.TYPE === "messageBoard")], [[], [], []]);
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
});

test("backup starters: a post naming no week, after a pair's deadline, is flagged", () => {
    const scenario = backups();
    const topic = "/2026/mb/topic_show.pl?bid=202648571&tid=8001";
    // Thursday 15 Oct, after Warren's game: taken as week 6's, and late
    scenario.pages[topic] = scenario.pages[topic].replace("Wed Oct 14 9:00:00 a.m.", "Thu Oct 15 11:00:00 p.m.");
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0);
    assert.ok(result.entries.some((entry) => entry.startsWith("Backup starters: Beta, week 6: Josh Allen for Tyler Warren doesn't count, as it came after the pair's deadline; the post of")), result.entries.join("\n"));
    assert.deepEqual(posted(result, "lineup"), []);
});

test("backup starters: what keeps a post from counting, or part of it, is flagged", () => {
    const flags = (post) => {
        const result = run({scenario: backups({post}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
        assert.equal(result.status, 0, result.stdout);
        return {flags: result.entries.filter((entry) => entry.startsWith("Backup starters: Beta, week 6: ")), lineup: posted(result, "lineup")};
    };
    const label = "the post of Wed Oct 14 9:00:00 a.m. CT 2026";
    // an "if" it can't read: flagged, the rest still counts
    const unreadable = flags("If Tyler Warren is out, start Josh Allen<br>If B0 Player maybe");
    assert.deepEqual(unreadable.flags, [`Backup starters: Beta, week 6: couldn't read "If B0 Player maybe" in ${label}.`]);
    assert.equal(unreadable.lineup.length, 1);
    // two weeks: none of it counts
    const two = flags("Week 6 and week 7: If Tyler Warren is out, start Josh Allen");
    assert.deepEqual(two.flags, [`Backup starters: Beta, week 6: ${label} names weeks 6 and 7.`]);
    assert.deepEqual(two.lineup, []);
    // a week the season doesn't have: taken as the week it was posted
    const bad = flags("Week 25: If Tyler Warren is out, start Josh Allen");
    assert.deepEqual(bad.flags, [`Backup starters: Beta, week 6: ${label} names week 25, which the season doesn't have; it was taken as week 6's.`]);
    assert.equal(bad.lineup.length, 1);
});

test("backup starters: the season's first run starts with this week, earlier ones left as they are", () => {
    const result = run({scenario: backups(), env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual([posted(result, "lineup"), posted(result, "csetup")], [[], []]);
    assert.match(result.stdout, /first run this season, so weeks before week 7 are left as they are/);
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
});

test("backup starters: the season's first run is written down without any post", () => {
    const scenario = backups();
    scenario.exports.messageBoard = {};
    const result = run({scenario, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
});

test("backup starters: a team that submitted nothing all week has the lineup MFL scored", () => {
    const scenario = backups();
    const details = "/2026/options?L=48571&O=210&FRANCHISE=0002&W=6";
    scenario.pages[details] = scenario.pages[details].replace(/<tr class="oddtablerow">[\s\S]*?<\/tr>/, "");
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(posted(result, "lineup")[0].filter(([name]) => /^(QB|WR|TE)0002$/.test(name)), [["QB0002", "13589"], ["WR0002", "200"]]);
    assert.ok(!result.requests.some((request) => /TYPE=weeklyResults/.test(request.url) && /W=5\b/.test(request.url)));
});

test("backup starters: weeks over without a post are settled, a thread or not", () => {
    const scenario = backups();
    scenario.exports.messageBoard = {};
    const result = run({scenario, files: {...BACKUP_FILES, "backup-starters.json": "{\"2026\": [1, 2, 3]}\n"}, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
});

test("backup starters: a backup nflverse doesn't list is flagged, not started", () => {
    const scenario = backups();
    const ids = Object.keys(scenario.files)[1];
    scenario.files[ids] = scenario.files[ids].split("\n").filter((row) => !row.startsWith("13589,")).join("\n");
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0);
    assert.ok(result.entries.includes("Backup starters: Beta, week 6: Josh Allen, Tyler Warren's backup, isn't in nflverse's week 6 rosters, so he wasn't started."), result.entries.join("\n"));
    assert.deepEqual(posted(result, "lineup"), []);
});

test("backup starters: nflverse or DynastyProcess unreachable is flagged, the week left open, and payouts wait for it", () => {
    const apply = {...LOGIN, BACKUP_STARTERS: "apply", PAYOUTS: "apply"};
    const rosters = "https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_2026.csv";
    const ids = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv";
    assert.ok([rosters, ids].every((address) => address in backups().files));
    for (const gone of [rosters, ids]) {
        const scenario = backups();
        delete scenario.files[gone];
        Object.assign(scenario.exports, {"weeklyResults:YTD": scoredWeeks(7), accounting: handWeek1});
        const result = run({scenario, files: BACKUP_FILES, env: apply});
        assert.equal(result.status, 1);
        assert.ok(result.entries.includes(`Backup starters: week 6 stopped: Couldn't load ${gone}: HTTP 404`), result.entries.join("\n"));
        assert.deepEqual([posted(result, "lineup"), posted(result, "csetup")], [[], []]);
        assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5]});
        // week 6's scores are final, but its prize waits for its backups
        assert.deepEqual(imports(result).filter((each) => each.TYPE === "accounting").map((each) => each.DESCRIPTION),
            ["Most Points Week 2", "Most Points Week 2", "Most Points Week 3", "Most Points Week 4", "Most Points Week 5"]);
        assert.match(result.stdout, /Payouts: week 6 waits for its backup starters\./);
    }
});

test("backup starters failing outright: payouts wait from the first week not settled; a record that can't be read stops only payouts", () => {
    const apply = {...LOGIN, BACKUP_STARTERS: "apply", PAYOUTS: "apply"};
    const scenario = backups();
    Object.assign(scenario.exports, {"weeklyResults:YTD": scoredWeeks(7), accounting: handWeek1, messageBoard: 500});
    const prizes = (result) => imports(result).filter((each) => each.TYPE === "accounting").map((each) => each.DESCRIPTION);
    const failed = run({scenario, files: {...BACKUP_FILES, "backup-starters.json": "{\"2026\": [1, 2, 3, 4]}\n"}, env: apply});
    assert.equal(failed.status, 1);
    assert.ok(failed.entries.some((entry) => /^Backup starters: .*messageBoard/.test(entry)), failed.entries.join("\n"));
    assert.deepEqual(prizes(failed), ["Most Points Week 2", "Most Points Week 2", "Most Points Week 3", "Most Points Week 4"]);
    assert.match(failed.stdout, /Payouts: week 5 waits for its backup starters\./);

    const unreadable = run({scenario, files: {...BACKUP_FILES, "backup-starters.json": "{\"2026\": [1,"}, env: apply});
    assert.ok(unreadable.entries.some((entry) => /^Payouts: .*JSON/.test(entry)), unreadable.entries.join("\n"));
    assert.deepEqual(prizes(unreadable), []);
    // the rest of the run goes on
    assert.ok(!unreadable.entries.some((entry) => /^Failed:/.test(entry)), unreadable.entries.join("\n"));
    assert.match(unreadable.stdout, /The 2026 trade deadline is /);
});

test("contract lengths wait while RFA salaries can't finish before week 1, as an unsettled RFA looks due a length", () => {
    const exports = league();
    exports.rosters.franchise[0].player[0].contractYear = "0";
    const scenario = {seasons: [2026, 2027], exports: {...exports, "rosters@2026": 500, "weeklyResults:YTD": {}}, published: {}};
    const result = run({scenario, env: {...LOGIN, CONTRACT_YEARS: "apply", RFA_SALARIES: "apply"}, now: "2027-04-01T12:00:00Z", files: {}});
    assert.ok(result.entries.some((entry) => /^RFA salaries: last season's rosters couldn't be read/.test(entry)), result.entries.join("\n"));
    assert.ok(result.entries.includes("Contract lengths: skipped: the RFA salaries didn't finish, so it isn't known which players are RFAs"), result.entries.join("\n"));
    assert.deepEqual(imports(result).filter((each) => each.TYPE === "salaries"), []);
});

test("backup starters: a week that fails is flagged, and left for the next run", () => {
    const scenario = backups();
    scenario.pages["/2026/options?L=48571&O=210&FRANCHISE=0002&W=6"] = "<p>Something else</p>";
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 1);
    assert.ok(result.entries.includes("Backup starters: week 6 stopped: MFL's Lineup Details page has no lineup table where expected"), result.entries.join("\n"));
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5]});
});

test("backup starters: a backup on no game-day roster stays on the bench", () => {
    const scenario = backups();
    const rosters = Object.keys(scenario.files)[0];
    scenario.files[rosters] = scenario.files[rosters].split("\n")
        .map((row) => row.includes("00-0034857") && row.includes(",6,REG,") ? row.replace(",ACT,", ",RES,") : row).join("\n");
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.deepEqual([posted(result, "lineup"), posted(result, "csetup")], [[], []]);
});

test("backup starters: a backup inactive too stays on the bench", () => {
    const scenario = backups();
    const rosters = Object.keys(scenario.files)[0];
    scenario.files[rosters] = scenario.files[rosters].split("\n")
        .map((row) => row.includes("00-0034857") && row.includes(",6,REG,") ? row.replace(",ACT,", ",INA,") : row).join("\n");
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.deepEqual([posted(result, "lineup"), posted(result, "csetup")], [[], []]);
});

test("backup starters: with BACKUP_STARTERS log only logged; a dry run writes nothing, league-data included", () => {
    const logged = run({scenario: backups(), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "log"}});
    assert.equal(logged.status, 0, logged.stdout);
    assert.deepEqual(logged.entries.filter((entry) => entry.startsWith("Backup starters")), [
        "Backup starters: BACKUP_STARTERS isn't \"apply\": would set Beta's week 6 lineup to Josh Allen, B0 Player: Josh Allen started for Tyler Warren, who was inactive."
    ]);
    assert.deepEqual([posted(logged, "lineup"), posted(logged, "csetup")], [[], []]);
    assert.ok(!logged.requests.some((request) => /BECOME=0000/.test(request.url)));
    // left to the commissioner, so it isn't logged (or flagged) again each day
    assert.deepEqual(JSON.parse(readFileSync(join(logged.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
    // a dry run reads the league's data only when it says the data is that league's
    const dry = run({scenario: backups(), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply", DRY_RUN: "true", DATA_LEAGUE_ID: "48571"}});
    assert.ok(dry.stdout.includes("Backup starters: dry run, would set Beta's week 6 lineup to Josh Allen, B0 Player: Josh Allen started for Tyler Warren, who was inactive."), dry.stdout);
    assert.ok(!dry.requests.some((request) => request.method === "POST" && /\/(lineup|csetup|import)$/.test(new URL(request.url).pathname)));
    assert.equal(readFileSync(join(dry.dataDir, "backup-starters.json"), "utf8"), BACKUP_FILES["backup-starters.json"]);
});

test("backup starters: an inactive starter who scored, a name it can't place, a team nflverse lacks", () => {
    const scored = run({scenario: backups({warrenScore: "4.5"}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(scored.status, 0);
    assert.ok(scored.entries.includes("Backup starters: Beta, week 6: nflverse lists Tyler Warren as inactive, but he scored 4.5, so he's taken as active."), scored.entries.join("\n"));
    assert.deepEqual([posted(scored, "lineup"), posted(scored, "csetup")], [[], []]);

    const unknown = run({scenario: backups({post: "If Tyler Warren is out, start Lamar Jackson"}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(unknown.status, 0, unknown.stdout);
    assert.ok(unknown.entries.includes("Backup starters: Beta, week 6: couldn't tell who \"Lamar Jackson\" is in the post of Wed Oct 14 9:00:00 a.m. CT 2026."), unknown.entries.join("\n"));

    // SF played, and nflverse has nobody of theirs inactive yet: the week waits, unsettled
    const waiting = run({scenario: backups({teams: [["IND", "KCC"], ["BUF", "SFO"]]}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}, now: "2026-10-20T12:00:00Z"});
    assert.equal(waiting.status, 0, waiting.stdout);
    assert.match(waiting.stdout, /nflverse doesn't have week 6's inactive players for SFO yet; the week waits/);
    assert.deepEqual(JSON.parse(readFileSync(join(waiting.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5]});
    // still missing 4 days after the week's games: flagged
    const stale = run({scenario: backups({teams: [["IND", "KCC"], ["BUF", "SFO"]]}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(stale.status, 1);
    assert.ok(stale.entries.includes("Backup starters: nflverse doesn't have week 6's inactive players for SFO yet, 5 days after the week's games; its backups wait."), stale.entries.join("\n"));

    // MFL's results don't show the lineup set: flagged
    const unsaved = run({scenario: backups({saved: "17102,200,"}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(unsaved.status, 1);
    // the week left for the next run
    assert.deepEqual(JSON.parse(readFileSync(join(unsaved.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5]});
    assert.ok(unsaved.entries.includes("Backup starters: Beta, week 6: the lineup was set, but after Recalculate Standings MFL's results still have Tyler Warren, B0 Player, so it may not have run; the next run tries again."), unsaved.entries.join("\n"));
    // results with no starters for the team at all
    const empty = run({scenario: backups({saved: ""}), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(empty.status, 1);
    assert.ok(empty.entries.includes("Backup starters: Beta, week 6: the lineup was set, but after Recalculate Standings MFL's results still have no starters, so it may not have run; the next run tries again."), empty.entries.join("\n"));
});

// Beta's week 6 Lineup Details: a row per lineup, each [message, time, "(C)" for the commissioner's]
function lineupMessages(scenario, rows) {
    scenario.exports.messageBoard = {};
    scenario.pages["/2026/options?L=48571&O=210&FRANCHISE=0002&W=6"] = `<table class="report"><tr><th>Date/Time Lineup Submitted</th></tr>${rows.map(([message, time, commish = ""]) =>
        `<tr class="oddtablerow"><td class="week">6</td><td>${commish}</td><td>Warren, Tyler IND TE, Player, B0 BUF WR</td><td>${message}</td><td>${time}</td></tr>`).join("")}</table>`;
    return scenario;
}
const WEDNESDAY = "Wed Oct 14 9:05:00 a.m. CT 2026";
const LATE = "Thu Oct 15 11:00:00 p.m. CT 2026";
const ALLEN = "Week 6: If Tyler Warren is out, start Josh Allen.";

test("backup starters: a lineup's message is read as a post is, without a thread", () => {
    const result = run({scenario: lineupMessages(backups(), [[ALLEN, WEDNESDAY]]), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(posted(result, "lineup")[0].filter(([name]) => /^(QB|WR|TE)0002$/.test(name)), [["QB0002", "13589"], ["WR0002", "200"]]);
    assert.ok(result.entries.includes("Backup starters: set Beta's week 6 lineup and recalculated the week: Josh Allen started for Tyler Warren, who was inactive."), result.entries.join("\n"));
    // every team's lineups were read
    assert.ok(result.requests.some((request) => /O=210&FRANCHISE=0001&W=6/.test(request.url)));
});

test("backup starters: a message carried to a later lineup or restating a locked pair, one that isn't backups, or the commissioner's, changes nothing", () => {
    // a later message restating the locked pair (as v2's restate every pair) is no late request either
    for (const later of [[ALLEN, LATE], [ALLEN.replace(".", ""), LATE], ["Set from my phone", LATE], ["", LATE], ["Week 6: No backups.", WEDNESDAY.replace("9:05", "9:10"), "(C)"], ["Week 5: No backups.", WEDNESDAY.replace("9:05", "9:10")]]) {
        const result = run({scenario: lineupMessages(backups(), [[ALLEN, WEDNESDAY], later]), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
        assert.equal(result.status, 0, `${later}: ${result.stdout}`);
        assert.equal(posted(result, "lineup").length, 1, later.join(" "));
        assert.ok(!result.entries.some((entry) => /doesn't count|couldn't/.test(entry)), result.entries.join("\n"));
    }
    // a message changed after the deadline is late, and as it's the lineup's week, not flagged
    const late = run({scenario: lineupMessages(backups(), [["", WEDNESDAY], [ALLEN, LATE]]), files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(late.status, 0, late.stdout);
    assert.deepEqual(posted(late, "lineup"), []);
    assert.ok(late.entries.includes("Backup starters: Beta, week 6: Josh Allen for Tyler Warren doesn't count, as it came after the pair's deadline."), late.entries.join("\n"));
});

test("backup starters: a message naming a player no longer on the team doesn't apply, and isn't flagged", () => {
    const scenario = lineupMessages(backups(), [["Week 6: If Tyler Warren is out, start Joe Mixon.", WEDNESDAY]]);
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(posted(result, "lineup"), []);
    assert.ok(result.entries.includes(`Backup starters: Beta, week 6: "Joe Mixon" in the lineup message of ${WEDNESDAY} isn't on the team, so that request doesn't apply.`), result.entries.join("\n"));
});

test("backup starters: a week without backups is settled without waiting for nflverse", () => {
    const scenario = lineupMessages(backups(), [["", WEDNESDAY]]);
    scenario.files = {};
    const result = run({scenario, files: BACKUP_FILES, env: {...LOGIN, BACKUP_STARTERS: "apply"}});
    assert.equal(result.status, 0, result.stdout);
    assert.ok(!result.requests.some((request) => /nflverse|dynastyprocess/.test(request.url)));
    assert.deepEqual(JSON.parse(readFileSync(join(result.dataDir, "backup-starters.json"), "utf8")), {2026: [1, 2, 3, 4, 5, 6]});
});

test("the check of what v2 reads: a page MFL no longer has, or didn't give, fails the run, read as the login's own team; without one, only the exports", () => {
    const careerRecords = "/2026/options?L=48571&O=208";
    const result = run({scenario: {myFranchise: "0001", turnedAway: {[careerRecords]: 3}, networkErrors: ["/2026/options?L=48571&O=194"], pages: {[careerRecords]: "<p>Career records</p>"}}, env: {...LOGIN, MFL_CHECK: "on"}});
    assert.equal(result.status, 1, result.stdout);
    assert.ok(result.entries.includes("MFL check: Add/Drop (/2026/add_drop?L=48571): MFL answered HTTP 404"), result.entries.join("\n"));
    // what MFL didn't give this time is flagged too, not taken for a change: an export the fake has
    // none of (an error), a page turned away each time, and one the network failed
    // a warning, not a failure: nothing to do if the next run reads it
    const notGiven = (item) => `MFL check: ${item}. Nothing to do if the next run reads it.`;
    const missed = ["Couldn't load rules: MFL said \"no rules in the scenario\"", "Couldn't load Career Records: MFL turned it away with its home page 3 times",
        "Couldn't load League Champions: network error (fetch failed: UND_ERR_CONNECT_TIMEOUT)"];
    for (const item of missed) {
        assert.ok(result.entries.includes(notGiven(item)), result.entries.join("\n"));
        assert.ok(result.stdout.includes(`::warning title=Daily chores::${notGiven(item)}`), result.stdout);
        assert.ok(!result.stdout.includes(`- ${notGiven(item)}`), "not in the run's failure annotation");
    }
    // the misses are kept in league-data for the next run, and committed with it
    const misses = JSON.parse(readFileSync(join(result.dataDir, "mfl-check-missed.json"), "utf8"));
    assert.equal(misses.length, result.stdout.split("::warning title=Daily chores::MFL check: ").length - 1);
    assert.ok(misses.includes("page options-O208.html"), misses.join("\n"));
    assert.equal(result.output.changed, "true");
    // the same read missed on the last run too: flagged, whatever this run's reason
    const again = run({scenario: {myFranchise: "0001", turnedAway: {[careerRecords]: 3}, pages: {[careerRecords]: "<p>Career records</p>"}},
        env: {...LOGIN, MFL_CHECK: "on"}, files: {"data/franchise-2025.json": SNAPSHOT_2025, "mfl-check-missed.json": JSON.stringify(["page options-O208.html"])}});
    assert.ok(again.entries.includes("MFL check: Couldn't load Career Records: MFL turned it away with its home page 3 times, as on the last run, so MFL may have changed it."), again.entries.join("\n"));
    // read this time: no longer kept
    assert.ok(!readFileSync(join(again.dataDir, "mfl-check-missed.json"), "utf8").includes("O194"));
    // a run whose check didn't run in full keeps no misses, so the next compares with it
    const off = run({env: {...LOGIN, MFL_CHECK: "off"}, files: {"data/franchise-2025.json": SNAPSHOT_2025, "mfl-check-missed.json": JSON.stringify(["page options-O208.html"])}});
    assert.equal(readFileSync(join(off.dataDir, "mfl-check-missed.json"), "utf8"), "[]\n");
    // a file it can't read counts as none
    const torn = run({scenario: {myFranchise: "0001", turnedAway: {[careerRecords]: 3}, pages: {[careerRecords]: "<p>Career records</p>"}},
        env: {...LOGIN, MFL_CHECK: "on"}, files: {"data/franchise-2025.json": SNAPSHOT_2025, "mfl-check-missed.json": "[\"page"}});
    assert.ok(!torn.entries.some((entry) => entry.includes("as on the last run")), torn.entries.join("\n"));
    // a dry run of another league neither reads nor writes the real league's misses
    const other = run({scenario: {myFranchise: "0001", turnedAway: {[careerRecords]: 3}, pages: {[careerRecords]: "<p>Career records</p>"}},
        env: {...LOGIN, MFL_CHECK: "on", DRY_RUN: "true", MFL_LEAGUE_ID: "99999", DATA_LEAGUE_ID: "48571"}, files: {"data/franchise-2025.json": SNAPSHOT_2025, "mfl-check-missed.json": JSON.stringify(["page options-O208.html"])}});
    assert.ok(!other.entries.some((entry) => entry.includes("as on the last run")), other.entries.join("\n"));
    // only read, as a member: the login's own cookie, never the commissioner's
    const checked = result.requests.filter((request) => /\/2026\/(add_drop|csetup|player)\b|O=(257|18|05|171)\b|fflnetdynamic/.test(request.url));
    assert.ok(checked.length >= 8, checked.map((request) => request.url).join("\n"));
    assert.ok(checked.every((request) => request.method === "GET" && request.cookie === "MFL_USER_ID=abc+def="), JSON.stringify(checked));
    assert.ok(result.requests.some((request) => request.url.includes("O=171&FID=0001")));
    // a feed from one of MFL's pages, as the stats feed answers 403 otherwise
    const feeds = result.requests.filter((request) => request.url.includes("fflnetdynamic"));
    assert.ok(feeds.length && feeds.every((request) => request.referer === "https://www44.myfantasyleague.com/2026/home/48571"), JSON.stringify(feeds));

    const teamless = run({env: {...LOGIN, MFL_CHECK: "on"}});
    assert.equal(teamless.status, 1);
    assert.ok(teamless.entries.includes("MFL check: the commissioner login owns no team in this league that MFL names, so only the exports were checked, not members' pages."));
    assert.ok(!teamless.requests.some((request) => request.url.includes("add_drop")));
    assert.ok(teamless.requests.some((request) => request.url.includes("TYPE=futureDraftPicks")));
});

test("the check saves MFL's pages cleaned: with Save pages, every one of another league's; of the real league's, a flagged one members' views aside", () => {
    const owned = league();
    owned.league.franchises.franchise[0].owner_name = "Dana Smith";
    // as the commissioner's league export gives them
    Object.assign(owned.league.franchises.franchise[1], {cell: "2125550123", address: "12 Elm Street", zip: "10001", username: "dsmith"});
    owned.league.commish_username = "commishlogin";
    const page = "<html><head><title>Not v2's</title></head><body>Owner: Dana Smith, dana.smith@example.org</body></html>";
    const pages = (id) => ({[`/2026/add_drop?L=${id}`]: page, [`/2026/options?L=${id}&O=101`]: page});
    const saved = mkdtempSync(join(tmpdir(), "fuad-saved-"));
    dirs.push(saved);

    const other = run({scenario: {myLeagues: ["99999"], myFranchise: "0001", exports: owned, pages: pages("99999")},
        env: {...DRY, ...LOGIN, MFL_LEAGUE_ID: "99999", MFL_CHECK: "on", SAVE_PAGES: "true", SAVED_PAGES_DIR: saved}});
    const folder = join(saved, "99999", "member");
    const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
    // and the fake's Processed Waivers, which answers every request alike; the others it has none of
    assert.deepEqual(manifest.pages.map((each) => each.name), ["add_drop", "processed_waivers", "options-O101"], other.stdout);
    assert.deepEqual([manifest.league, manifest.viewer, manifest.franchise], ["99999", "member", "0001"]);
    const text = readFileSync(join(folder, "add_drop.html"), "utf8");
    assert.match(text, /Owner: Owner 0001, owner@example\.com/);
    assert.doesNotMatch(text, /Dana|dana/);
    assert.ok(other.stdout.includes("MFL check: Add/Drop (/2026/add_drop?L=99999): v2 can't read it; MFL's page is saved on the run"), other.stdout);
    // and every export the job read, cleaned
    const exportsDir = join(saved, "99999", "exports");
    const exported = JSON.parse(readFileSync(join(exportsDir, "manifest.json"), "utf8"));
    const names = exported.exports.map((each) => each.name);
    assert.ok(["league.json", "rosters.json", "transactions.json", "salaryAdjustments.json"].every((name) => names.includes(name)), names.join(", "));
    assert.deepEqual(readdirSync(exportsDir).filter((name) => name !== "manifest.json").sort(), [...names].sort());
    const leagueSaved = readFileSync(join(exportsDir, "league.json"), "utf8");
    assert.match(leagueSaved, /"owner_name":"Owner 0001"/);
    assert.doesNotMatch(leagueSaved, /Dana|2125550123|Elm Street|10001|dsmith|commishlogin/);
    assert.ok(exported.exports.every((each) => each.url.startsWith("/") && /TYPE=/.test(each.url)));
    assert.match(other.stdout, /Save pages: saved \d+ of MFL's exports, cleaned, on the run/);

    // the real league's run saves only what it flags, and not a page of the commissioner's own team
    const realSaved = mkdtempSync(join(tmpdir(), "fuad-saved-"));
    dirs.push(realSaved);
    const real = run({scenario: {myFranchise: "0001", exports: owned, pages: pages("48571")},
        env: {...LOGIN, MFL_CHECK: "on", SAVE_PAGES: "true", SAVED_PAGES_DIR: realSaved}});
    assert.deepEqual(readdirSync(join(realSaved, "48571", "member")).sort(), ["manifest.json", "options-O101.html"]);
    // nor any export: a logged-in one may hold what only members see
    assert.deepEqual(readdirSync(realSaved), ["48571"]);
    assert.deepEqual(readdirSync(join(realSaved, "48571")), ["member"]);
    assert.ok(real.entries.includes("MFL check: Power Rankings (/2026/options?L=48571&O=101): v2 can't read it; MFL's page is saved on the run"), real.entries.join("\n"));
    assert.ok(real.entries.includes("MFL check: Add/Drop (/2026/add_drop?L=48571): v2 can't read it"));
    assert.match(real.stdout, /not saved, as they show what only members see or the commissioner's own team: Add\/Drop, Processed Waivers\./);
});
