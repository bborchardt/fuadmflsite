import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {TITLE, issueBody, itemsOf, plan, syncIssue} from "../jobs/commissioner-issue.mjs";
import {lastRunEntries, runLog} from "../jobs/run-log.mjs";

const NOW = new Date("2026-12-03T07:37:00Z");
const rule = (text) => ({kind: "rules", text});
const todo = (text) => ({kind: "todo", text});
const PURDY = rule("League rules: Chance started injured/suspended player Brock Purdy in week 12!");
const TUTEN = rule("League rules: Kicker started injured/suspended player Bhayshul Tuten in week 12!");
const YEARS = todo("Contract years: Chris Olave: two answers. Set the years on MFL's Edit Player Salaries and Contracts page.");

// a fake GitHub: `issues` the repository's open ones; every call is kept
function github(issues = [], {refuse = null} = {}) {
    const calls = [];
    const fetchImpl = async (url, {method, body}) => {
        const path = url.replace("https://api.github.com/repos/league/repo", "");
        calls.push({method, path, body: body ? JSON.parse(body) : null});
        if (refuse && refuse(method, path, body ? JSON.parse(body) : null)) {
            return new Response("", {status: refuse(method, path, body ? JSON.parse(body) : null)});
        }
        if (method === "GET") {
            return Response.json(issues);
        }
        return Response.json({number: 7}, {status: method === "POST" ? 201 : 200});
    };
    return {calls, fetchImpl};
}
const sync = (fake, {complete = true, items}) => syncIssue({repo: "league/repo", token: "t", assignee: "owner", complete, items, now: NOW, fetchImpl: fake.fetchImpl, log: () => {}});
const openIssue = (items) => ({number: 7, title: TITLE, body: issueBody(items, NOW)});

test("the issue's body lists the items by kind and keeps them to compare with the next run", () => {
    const body = issueBody([YEARS, PURDY], NOW);
    assert.match(body, /as of its run at 2026-12-03 07:37 UTC/);
    assert.match(body, /\*\*League rules\*\*\n- League rules: Chance started .*\n\n\*\*To do in MFL\*\*\n- Contract years: Chris Olave/);
    assert.deepEqual(itemsOf(body), [YEARS, PURDY]);
    // a text that would end the comment early
    assert.deepEqual(itemsOf(issueBody([todo("a --> b")], NOW)), [todo("a --> b")]);
    assert.deepEqual(itemsOf("someone's own issue"), []);
});

test("the first item opens the issue, assigned to the owner, so GitHub emails them", async () => {
    const fake = github();
    assert.equal((await sync(fake, {items: [PURDY, TUTEN]})).action, "open");
    assert.deepEqual(fake.calls.map((call) => `${call.method} ${call.path}`), ["GET /issues?state=open&per_page=100", "POST /issues"]);
    assert.equal(fake.calls[1].body.title, TITLE);
    assert.deepEqual(fake.calls[1].body.assignees, ["owner"]);
    // an organization's repository: opened without the assignee
    const org = github([], {refuse: (method, path, body) => (method === "POST" && body.assignees ? 422 : null)});
    await sync(org, {items: [PURDY]});
    assert.deepEqual(org.calls.slice(1).map((call) => Boolean(call.body.assignees)), [true, false]);
});

test("an item standing all week emails once: the next runs change nothing, a new one is commented", async () => {
    const same = github([openIssue([PURDY, TUTEN])]);
    assert.equal((await sync(same, {items: [PURDY, TUTEN]})).action, "none");
    assert.equal(same.calls.length, 1);
    const added = github([openIssue([PURDY, TUTEN])]);
    await sync(added, {items: [PURDY, TUTEN, YEARS]});
    assert.deepEqual(added.calls.map((call) => `${call.method} ${call.path}`), ["GET /issues?state=open&per_page=100", "PATCH /issues/7", "POST /issues/7/comments"]);
    assert.equal(added.calls[2].body.body, `New since the last run:\n\n- ${YEARS.text}`);
    // one settled: the list shrinks, with no comment, as an edit emails nobody
    const settled = github([openIssue([PURDY, TUTEN])]);
    await sync(settled, {items: [TUTEN]});
    assert.deepEqual(settled.calls.map((call) => `${call.method} ${call.path}`), ["GET /issues?state=open&per_page=100", "PATCH /issues/7"]);
    assert.deepEqual(itemsOf(settled.calls[1].body.body), [TUTEN]);
});

test("an empty list closes the issue; with none open, nothing is done", async () => {
    const done = github([openIssue([PURDY])]);
    assert.equal((await sync(done, {items: []})).action, "close");
    assert.deepEqual(done.calls[1], {method: "PATCH", path: "/issues/7", body: {body: issueBody([], NOW), state: "closed", state_reason: "completed"}});
    const quiet = github([{number: 3, title: "Someone's own issue", body: "hello"}, {number: 4, title: TITLE, body: "not the job's", pull_request: {}}]);
    assert.equal((await sync(quiet, {items: []})).action, "none");
    assert.equal(quiet.calls.length, 1);
});

test("on a run that broke, items are only added, as a chore that failed may have left its own out", () => {
    assert.deepEqual(plan({open: openIssue([PURDY, TUTEN]), items: [], complete: false}), {action: "none", items: [PURDY, TUTEN], added: []});
    assert.deepEqual(plan({open: openIssue([PURDY]), items: [YEARS], complete: false}), {action: "update", items: [PURDY, YEARS], added: [YEARS]});
    assert.deepEqual(plan({open: null, items: [], complete: false}).action, "none");
});

test("GitHub refusing fails the step, saying what the league's workflow must grant", async () => {
    await assert.rejects(sync(github([], {refuse: (method) => (method === "POST" ? 403 : null)}), {items: [PURDY]}),
        /GitHub answered POST \/issues with HTTP 403 \(the league's daily.yml must grant issues: write\)/);
    // unreachable: the step fails, and the next run tries again
    await assert.rejects(syncIssue({repo: "league/repo", token: "t", complete: true, items: [PURDY], fetchImpl: async () => {
        throw new TypeError("fetch failed");
    }, log: () => {}}), /Couldn't reach GitHub for GET \/issues\?state=open&per_page=100: network error \(fetch failed\)/);
});

test("the run's log keeps the three kinds apart: only what broke fails the run", () => {
    const printed = [];
    let failed = 0;
    const run = runLog({onAttention: () => failed++, print: (line) => printed.push(line)});
    run.forCommissioner(PURDY.text, "rules");
    run.forCommissioner(YEARS.text);
    run.warning("MFL check: Couldn't load schedule: HTTP 429. Nothing to do if the next run reads it.");
    assert.equal(failed, 0);
    assert.deepEqual(run.commissionerItems(), {complete: true, items: [PURDY, YEARS]});
    run.explainFailure();
    assert.deepEqual(printed.filter((line) => line.startsWith("::")).map((line) => line.split("::")[1]), ["warning title=For the commissioner", "warning title=Daily chores"]);
    run.needsAttention("Payouts: boom");
    assert.equal(failed, 1);
    assert.equal(run.commissionerItems().complete, false);
    assert.equal(run.entries.length, 4);
});

test("the last run's entries are its own, from the chore log", () => {
    const dir = mkdtempSync(join(tmpdir(), "chore-log-"));
    assert.deepEqual(lastRunEntries(dir), []);
    writeFileSync(join(dir, "chore-log.md"), "# Chore log\n\n- 2026-12-01 07:37 UTC: old\n- 2026-12-02 07:37 UTC: one\n- 2026-12-02 07:37 UTC: two\n");
    assert.deepEqual(lastRunEntries(dir), ["one", "two"]);
});
