import {test} from "node:test";
import assert from "node:assert/strict";
import {TITLE, issueBody, itemsOf, plan, syncIssue, tickedOf} from "../jobs/commissioner-issue.mjs";
import {OVER_CAP, RULES, runLog} from "../jobs/run-log.mjs";

const NOW = new Date("2026-12-03T07:37:00Z");
const rule = (text, key = text) => ({kind: "rules", key, text});
const todo = (text) => ({kind: "todo", key: text, text});
const PURDY = rule(`${RULES}: Chance started injured/suspended player Brock Purdy in week 12!`);
const TUTEN = rule(`${RULES}: Kicker started injured/suspended player Bhayshul Tuten in week 12!`);
const CAP = (moves) => rule(`${OVER_CAP}: Alpha is at $303 of $300. Moves in the last 7 days: ${moves}.`, `${OVER_CAP}: 0001`);
const YEARS = todo("Contract years: Chris Olave: two answers. Set the years on MFL's Edit Player Salaries and Contracts page.");
const LINEUP = todo("Backup starters: Beta's week 6 lineup wasn't set; it should be Josh Allen, B0 Player.");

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
        if (method === "GET") {
            return Response.json(issues);
        }
        return Response.json({number: 7}, {status: method === "POST" ? 201 : 200});
    };
    return {calls, fetchImpl};
}
const sync = (fake, {items, unchecked = []}) => syncIssue({repo: "league/repo", token: "t", assignee: "owner", items, unchecked, now: NOW, fetchImpl: fake.fetchImpl, log: () => {}});
const openIssue = (items, edit = (body) => body) => ({number: 7, title: TITLE, body: edit(issueBody(items, NOW))});
const tick = (item) => (body) => body.replace(`- [ ] ${item.text}`, `- [x] ${item.text}`);
const asked = (fake) => fake.calls.map((call) => `${call.method} ${call.path}`);
const LIST = "GET /issues?state=open&per_page=100&page=1";

test("the issue's body: rules as a list, to-dos as boxes to tick, the items kept to compare with the next run", () => {
    const body = issueBody([PURDY, YEARS], NOW);
    assert.match(body, /as of its run at 2026-12-03 07:37 UTC/);
    assert.match(body, /\*\*League rules\*\* \(each goes once a run finds it settled\)\n- League rules: Chance started .*\n\n\*\*To do in MFL\*\* \(tick each once it's done\)\n- \[ \] Contract years: Chris Olave/);
    assert.deepEqual(itemsOf(body), [PURDY, YEARS]);
    assert.deepEqual([...tickedOf(tick(YEARS)(body))], [YEARS.key]);
    // a text that would end the comment early, or break the list
    assert.deepEqual(itemsOf(issueBody([todo("a --> b")], NOW)), [todo("a --> b")]);
    assert.match(issueBody([todo("one\ntwo")], NOW), /- \[ \] one two\n/);
    assert.deepEqual(itemsOf("someone's own issue"), []);
});

test("the first item opens the issue, assigned to the owner, so GitHub emails them", async () => {
    const fake = github();
    assert.equal((await sync(fake, {items: [PURDY, TUTEN]})).action, "open");
    assert.deepEqual(asked(fake), [LIST, "POST /issues"]);
    assert.equal(fake.calls[1].body.title, TITLE);
    assert.deepEqual(fake.calls[1].body.assignees, ["owner"]);
    // an organization's repository: opened without the assignee
    const org = github([], {refuse: (method, path, body) => (method === "POST" && body.assignees ? 422 : null)});
    await sync(org, {items: [PURDY]});
    assert.deepEqual(org.calls.slice(1).map((call) => Boolean(call.body.assignees)), [true, false]);
    // any other 422 isn't retried
    const long = github([], {refuse: () => null});
    long.fetchImpl = async (url, {method}) => (method === "GET" ? Response.json([]) : Response.json({message: "body is too long"}, {status: 422}));
    await assert.rejects(sync(long, {items: [PURDY]}), /HTTP 422/);
});

test("an item standing all week emails once: by its key, so new words aren't news; a new one is commented", async () => {
    const same = github([openIssue([PURDY, TUTEN])]);
    assert.equal((await sync(same, {items: [PURDY, TUTEN]})).action, "none");
    assert.deepEqual(asked(same), [LIST]);
    // the same team over the cap, its moves aged out: the list edited, no comment
    const reworded = github([openIssue([CAP("Joe Mixon")])]);
    const step = await sync(reworded, {items: [CAP("none")]});
    assert.deepEqual([step.action, step.added], ["update", []]);
    assert.deepEqual(asked(reworded), [LIST, "PATCH /issues/7"]);
    assert.deepEqual(itemsOf(reworded.calls[1].body.body), [CAP("none")]);
    const added = github([openIssue([PURDY, TUTEN])]);
    await sync(added, {items: [PURDY, TUTEN, YEARS]});
    assert.deepEqual(asked(added), [LIST, "PATCH /issues/7", "POST /issues/7/comments"]);
    assert.equal(added.calls[2].body.body, `New since the last run:\n\n- ${YEARS.text}`);
});

test("an item raised twice in a run is one", () => {
    assert.deepEqual(plan({open: null, items: [LINEUP, LINEUP, PURDY]}).items, [LINEUP, PURDY]);
});

test("a rule goes when a run that checked in full doesn't raise it; one whose check didn't finish stands", async () => {
    const settled = github([openIssue([PURDY, TUTEN])]);
    await sync(settled, {items: [TUTEN]});
    assert.deepEqual(asked(settled), [LIST, "PATCH /issues/7"]);
    assert.deepEqual(itemsOf(settled.calls[1].body.body), [TUTEN]);
    assert.deepEqual(plan({open: openIssue([PURDY, CAP("x")]), items: [], unchecked: [RULES]}).items, [PURDY]);
    assert.deepEqual(plan({open: openIssue([PURDY, CAP("x")]), items: [], unchecked: [RULES, OVER_CAP]}).action, "none");
});

test("a to-do stands, though no run raises it again, until the commissioner ticks it; raised again after, it's new", async () => {
    // a week's lineup, raised once as the week settled
    assert.deepEqual(plan({open: openIssue([LINEUP]), items: []}), {action: "none", items: [LINEUP], added: []});
    const done = github([openIssue([LINEUP, YEARS], tick(LINEUP))]);
    await sync(done, {items: [YEARS]});
    assert.deepEqual(asked(done), [LIST, "PATCH /issues/7"]);
    assert.deepEqual(itemsOf(done.calls[1].body.body), [YEARS]);
    // ticked, but the job still finds it: back, and told
    const again = plan({open: openIssue([YEARS], tick(YEARS)), items: [YEARS]});
    assert.deepEqual([again.action, again.added], ["update", [YEARS]]);
});

test("an empty list closes the issue; with none open, nothing is done; the issue is found past the first page", async () => {
    const done = github([openIssue([PURDY])]);
    assert.equal((await sync(done, {items: []})).action, "close");
    assert.deepEqual(done.calls[1], {method: "PATCH", path: "/issues/7", body: {body: issueBody([], NOW), state: "closed", state_reason: "completed"}});
    const quiet = github([{number: 3, title: "Someone's own issue", body: "hello"}, {number: 4, title: TITLE, body: "not the job's", pull_request: {}}]);
    assert.equal((await sync(quiet, {items: []})).action, "none");
    assert.deepEqual(asked(quiet), [LIST]);
    const others = Array.from({length: 100}, (_, i) => ({number: 100 + i, title: `Issue ${i}`, body: ""}));
    const calls = [];
    const paged = {fetchImpl: async (url, {method}) => {
        calls.push(`${method} ${url.replace("https://api.github.com/repos/league/repo", "")}`);
        return method === "GET" ? Response.json(url.endsWith("page=1") ? others : [openIssue([PURDY])]) : Response.json({});
    }};
    await sync(paged, {items: [PURDY]});
    assert.deepEqual(calls, [LIST, "GET /issues?state=open&per_page=100&page=2"]);
});

test("GitHub refusing or unreachable fails the step, saying what the league's workflow must grant", async () => {
    await assert.rejects(sync(github([], {refuse: (method) => (method === "POST" ? 403 : null)}), {items: [PURDY]}),
        /GitHub answered POST \/issues with HTTP 403 \(the league's daily.yml must grant issues: write\)/);
    await assert.rejects(syncIssue({repo: "league/repo", token: "t", items: [PURDY], fetchImpl: async () => {
        throw new TypeError("fetch failed");
    }, log: () => {}}), /Couldn't reach GitHub for GET \/issues\?state=open&per_page=100&page=1: network error \(fetch failed\)/);
});

test("the run's log keeps the three kinds apart: only what broke fails the run; a skipped check leaves its rules standing", () => {
    const printed = [];
    let failed = 0;
    const run = runLog({onAttention: () => failed++, print: (line) => printed.push(line)});
    run.forCommissioner(PURDY.text, "rules");
    run.forCommissioner(CAP("none").text, "rules", `${OVER_CAP}: 0001`);
    run.forCommissioner(YEARS.text);
    run.warning("MFL check: Couldn't load schedule: HTTP 429. Nothing to do if the next run reads it.");
    assert.equal(failed, 0);
    assert.deepEqual(run.commissionerItems(), {items: [PURDY, CAP("none"), YEARS], unchecked: []});
    run.explainFailure();
    assert.deepEqual(printed.filter((line) => line.startsWith("::")).map((line) => line.split("::")[1]), ["warning title=For the commissioner", "warning title=Daily chores"]);
    run.skipped({changed: false}, "Couldn't load the league's weekly results; the anti-tanking check is skipped.");
    run.needsAttention("Payouts: boom");
    assert.equal(failed, 1);
    assert.deepEqual(run.commissionerItems().unchecked, [RULES]);
});
