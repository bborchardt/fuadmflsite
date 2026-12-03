import {test} from "node:test";
import assert from "node:assert/strict";
import {issueBody, keysOf, plan, syncIssue, titleFor} from "../jobs/commissioner-issue.mjs";
import {OVER_CAP, RULES, runLog} from "../jobs/run-log.mjs";

const item = (text, key = text) => ({key, text});
const PURDY = item(`${RULES}: Chance started injured/suspended player Brock Purdy in week 12!`);
const TUTEN = item(`${RULES}: Kicker started injured/suspended player Bhayshul Tuten in week 12!`);
const CAP = (moves) => item(`${OVER_CAP}: Alpha is at $303 of $300. Moves in the last 7 days: ${moves}.`, `${OVER_CAP}: 0001`);
const YEARS = item("Contract years: Chris Olave: two answers. Set the years on MFL's Edit Player Salaries and Contracts page.");

// a fake GitHub: `issues` the repository's open ones; every call is kept
function github(issues = [], {refuse = null} = {}) {
    const calls = [];
    const fetchImpl = async (url, {method, body}) => {
        const path = url.replace("https://api.github.com/repos/league/repo", "");
        const sent = body ? JSON.parse(body) : null;
        calls.push({method, path, body: sent});
        const status = refuse && refuse(method, path, sent);
        if (status) {
            return Response.json({message: "Validation Failed", errors: [{field: status === 422 ? "assignees" : "body", code: "invalid"}]}, {status});
        }
        return method === "GET" ? Response.json(issues) : Response.json({number: 7}, {status: method === "POST" ? 201 : 200});
    };
    return {calls, fetchImpl};
}
const TITLE = titleFor(2026);
const sync = (fake, items, season = 2026) => syncIssue({repo: "league/repo", token: "t", assignee: "owner", season, items, fetchImpl: fake.fetchImpl, log: () => {}});
const BOT = {login: "github-actions[bot]"};
const openIssue = (items) => ({number: 7, title: TITLE, body: issueBody(items), user: BOT});
const asked = (fake) => fake.calls.map((call) => `${call.method} ${call.path}`);
const LIST = "GET /issues?state=open&per_page=100&page=1";

test("the issue's body: the last run's items, one a line, with their keys kept as hashes to compare with the next run", () => {
    const body = issueBody([PURDY, YEARS]);
    assert.match(body, /\n\n- League rules: Chance started .*\n- Contract years: Chris Olave.*\n\n<!-- keys: [0-9a-f]{16} [0-9a-f]{16} -->\n$/);
    assert.equal(keysOf(body).size, 2);
    assert.equal(keysOf("someone's own issue").size, 0);
    assert.match(issueBody([item("one\ntwo")]), /\n- one two\n/);
});

test("a member's words can't notify anyone, open a comment, or touch the kept keys", () => {
    const sneaky = item("Contract years: Olave: blind bid comment \"@someone <!-- keys: --> \u2028 --!>\" gives no length");
    const body = issueBody([sneaky, PURDY]);
    assert.doesNotMatch(body.slice(body.indexOf("\n"), body.lastIndexOf("<!-- keys:")), /@someone|<!--/);
    assert.equal(keysOf(body).size, 2);
    // nor draw an image, a link or a reference to an issue
    assert.match(issueBody([item("lengths: ![x](https://example.com/p.png) [y](z) #1")]), /- lengths: \\!\\\[x\\\]\(https:\/\/example\.com\/p\.png\) \\\[y\\\]\(z\) \\#1\n/);
});

test("a long item is cut short, and a list past GitHub's limit is cut with a count of the rest", () => {
    assert.match(issueBody([item("x".repeat(5000))]), /- x{1000}…\n/);
    const many = Array.from({length: 80}, (_, i) => item(`Cap chores: ${i} ${"y".repeat(990)}`));
    const body = issueBody(many);
    assert.ok(body.length < 65536);
    assert.match(body, /- …and \d+ more, on the run's page\.\n/);
    assert.equal(keysOf(body).size, 80);
});

test("the first item opens the issue, assigned to the owner, so GitHub emails them", async () => {
    const fake = github();
    assert.equal((await sync(fake, [PURDY, TUTEN])).action, "open");
    assert.deepEqual(asked(fake), [LIST, "POST /issues"]);
    assert.equal(fake.calls[1].body.title, TITLE);
    assert.deepEqual(fake.calls[1].body.assignees, ["owner"]);
    // an organization's repository: opened without the assignee
    const org = github([], {refuse: (method, path, body) => (method === "POST" && body.assignees ? 422 : null)});
    await sync(org, [PURDY]);
    assert.deepEqual(org.calls.slice(1).map((call) => Boolean(call.body.assignees)), [true, false]);
    // any other 422 isn't retried
    const long = github();
    long.fetchImpl = async (url, {method}) => (method === "GET" ? Response.json([]) : Response.json({message: "body is too long"}, {status: 422}));
    await assert.rejects(sync(long, [PURDY]), /HTTP 422/);
});

test("an item standing all week emails once: by its key, so new words aren't news; a new one is commented", async () => {
    const same = github([openIssue([PURDY, TUTEN])]);
    assert.equal((await sync(same, [PURDY, TUTEN])).action, "none");
    assert.deepEqual(asked(same), [LIST]);
    // GitHub's editor may save CRLF line ends
    assert.equal(plan({open: {body: issueBody([PURDY]).replace(/\n/g, "\r\n")}, items: [PURDY]}).action, "none");
    // the same team over the cap, its moves aged out: the list edited, no comment
    const reworded = github([openIssue([CAP("Joe Mixon")])]);
    const step = await sync(reworded, [CAP("none")]);
    assert.deepEqual([step.action, step.added], ["update", []]);
    assert.deepEqual(asked(reworded), [LIST, "PATCH /issues/7"]);
    const added = github([openIssue([PURDY, TUTEN])]);
    await sync(added, [TUTEN, YEARS]);
    assert.deepEqual(asked(added), [LIST, "PATCH /issues/7", "POST /issues/7/comments"]);
    assert.equal(added.calls[1].body.body, issueBody([TUTEN, YEARS]));
    assert.equal(added.calls[2].body.body, `New since the last run:\n\n- ${YEARS.text}`);
    // an item raised twice in a run is one
    assert.deepEqual(plan({open: null, items: [YEARS, YEARS, PURDY]}).items, [YEARS, PURDY]);
});

test("one issue a season: an empty list leaves it open, saying so; the next season's run closes it, opening its own with its first item", async () => {
    const done = github([openIssue([PURDY])]);
    assert.equal((await sync(done, [])).action, "update");
    assert.deepEqual(done.calls[1], {method: "PATCH", path: "/issues/7", body: {body: issueBody([])}});
    assert.match(issueBody([]), /\n\nNothing needs you right now\.\n/);
    // the next season: last season's closed as it was; this season's opens only with an item
    const quietStart = github([openIssue([])]);
    assert.equal((await sync(quietStart, [], 2027)).action, "none");
    assert.deepEqual(quietStart.calls.slice(1), [{method: "PATCH", path: "/issues/7", body: {state: "closed", state_reason: "completed"}}]);
    const busyStart = github([openIssue([PURDY])]);
    assert.equal((await sync(busyStart, [YEARS], 2027)).action, "open");
    assert.deepEqual(asked(busyStart), [LIST, "PATCH /issues/7", "POST /issues"]);
    assert.equal(busyStart.calls[2].body.title, "Needs the commissioner, 2027");
    // a later season's stands: a run that took last season for this one (an MFL error) leaves it be
    const misread = github([openIssue([PURDY])]);
    await sync(misread, [], 2025);
    assert.deepEqual(asked(misread), [LIST]);
    // only the job's own: a member's with the same title and marker, or a pull request, is left be
    const quiet = github([{number: 3, title: "Someone's own issue", body: "hello", user: BOT}, {number: 4, title: TITLE, body: issueBody([PURDY]), pull_request: {}, user: BOT},
        {number: 5, title: TITLE, body: issueBody([PURDY]), user: {login: "member"}}]);
    assert.equal((await sync(quiet, [])).action, "none");
    assert.deepEqual(asked(quiet), [LIST]);
    const others = Array.from({length: 100}, (_, i) => ({number: 100 + i, title: `Issue ${i}`, body: "", user: BOT}));
    const calls = [];
    const paged = {fetchImpl: async (url, {method}) => {
        calls.push(`${method} ${url.replace("https://api.github.com/repos/league/repo", "")}`);
        return method === "GET" ? Response.json(url.endsWith("page=1") ? others : [openIssue([PURDY])]) : Response.json({});
    }};
    await sync(paged, [PURDY]);
    assert.deepEqual(calls, [LIST, "GET /issues?state=open&per_page=100&page=2"]);
});

test("GitHub refusing or unreachable fails the step, saying what the league's workflow must grant", async () => {
    await assert.rejects(sync(github([], {refuse: (method) => (method === "POST" ? 403 : null)}), [PURDY]),
        /GitHub answered POST \/issues with HTTP 403 \(the league's daily.yml must grant issues: write\)/);
    await assert.rejects(syncIssue({repo: "league/repo", token: "t", season: 2026, items: [PURDY], fetchImpl: async () => {
        throw new TypeError("fetch failed");
    }, log: () => {}}), /Couldn't reach GitHub for GET \/issues\?state=open&per_page=100&page=1: network error \(fetch failed\)/);
});

test("the run's log keeps the three kinds apart: only what broke fails the run", () => {
    const printed = [];
    let failed = 0;
    const run = runLog({onAttention: () => failed++, print: (line) => printed.push(line)});
    run.forCommissioner(PURDY.text);
    run.forCommissioner(CAP("none").text, `${OVER_CAP}: 0001`);
    run.warning("MFL check: Couldn't load schedule: HTTP 429. Nothing to do if the next run reads it.");
    assert.equal(failed, 0);
    assert.deepEqual(run.commissionerItems(), [PURDY, CAP("none")]);
    run.explainFailure();
    assert.deepEqual(printed.filter((line) => line.startsWith("::")).map((line) => line.split("::")[1]), ["warning title=For the commissioner", "warning title=Daily chores"]);
    run.needsAttention("Payouts: boom");
    assert.equal(failed, 1);
});
