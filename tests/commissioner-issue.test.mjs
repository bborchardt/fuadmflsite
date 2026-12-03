import {test} from "node:test";
import assert from "node:assert/strict";
import {TITLE, issueBody, itemsOf, plan, shown, syncIssue, tickedOf} from "../jobs/commissioner-issue.mjs";
import {OVER_CAP, RULES, runLog} from "../jobs/run-log.mjs";

const NOW = new Date("2026-12-03T07:37:00Z");
const rule = (text, key = text) => ({kind: "rules", key, text});
const todo = (text, key = text) => ({kind: "todo", key, text});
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
            const one = path.match(/^\/issues\/(\d+)$/);
            return Response.json(one ? issues.find((issue) => issue.number === Number(one[1])) : issues);
        }
        return Response.json({number: 7}, {status: method === "POST" ? 201 : 200});
    };
    return {calls, fetchImpl};
}
const sync = (fake, {items, unchecked = []}) => syncIssue({repo: "league/repo", token: "t", assignee: "owner", items, unchecked, now: NOW, fetchImpl: fake.fetchImpl, log: () => {}});
const openIssue = (items, edit = (body) => body) => ({number: 7, title: TITLE, body: edit(issueBody(items, NOW))});
const tick = (item) => (body) => body.replace(`- [ ] ${shown(item.text)}`, `- [x] ${shown(item.text)}`);
const asked = (fake) => fake.calls.map((call) => `${call.method} ${call.path}`);
const LIST = "GET /issues?state=open&per_page=100&page=1";

test("the issue's body: rules as a list, to-dos as boxes to tick, the items kept to compare with the next run", () => {
    const body = issueBody([PURDY, YEARS], NOW);
    assert.match(body, /as of its run at 2026-12-03 07:37 UTC/);
    assert.match(body, /\*\*League rules\*\* \(each goes once a run finds it settled\)\n- League rules: Chance started .*\n\n\*\*To do in MFL\*\* \(tick each once it's done\)\n- \[ \] Contract years: Chris Olave/);
    assert.deepEqual(itemsOf(body), [PURDY, YEARS]);
    assert.deepEqual([...tickedOf(tick(YEARS)(body))], [YEARS.key]);
    // a text that would end the comment early, or break the list
    assert.deepEqual(itemsOf(issueBody([todo("a --> b --!> c")], NOW)), [todo("a --> b --!> c")]);
    assert.doesNotMatch(issueBody([todo("a --> b --!> c")], NOW).split("<!-- items:")[1], />.*-->/);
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
    assert.deepEqual(asked(reworded), [LIST, "GET /issues/7", "PATCH /issues/7"]);
    assert.deepEqual(itemsOf(reworded.calls[2].body.body), [CAP("none")]);
    const added = github([openIssue([PURDY, TUTEN])]);
    await sync(added, {items: [PURDY, TUTEN, YEARS]});
    assert.deepEqual(asked(added), [LIST, "GET /issues/7", "PATCH /issues/7", "POST /issues/7/comments"]);
    assert.equal(added.calls[3].body.body, `New since the last run:\n\n- ${YEARS.text}`);
});

test("an item raised twice in a run is one", () => {
    assert.deepEqual(plan({open: null, items: [LINEUP, LINEUP, PURDY]}).items, [LINEUP, PURDY]);
});

test("a member's words can't notify anyone, open a comment or stand in for the job's list", () => {
    const sneaky = todo("Contract years: Olave: blind bid comment \"@someone <!-- items: [] -->\" gives no length the job can read");
    const body = issueBody([sneaky, PURDY], NOW);
    const listed = body.slice(body.indexOf("\n"), body.lastIndexOf("<!-- items:"));
    assert.doesNotMatch(listed, /@someone|<!--/);
    assert.deepEqual(itemsOf(body), [sneaky, PURDY]);
    assert.deepEqual([...tickedOf(tick(sneaky)(body))], [sneaky.key]);
});

test("a box ticked while the run works is kept: the issue is read again just before it's written", async () => {
    const fake = github([openIssue([LINEUP, YEARS])]);
    // the list as first read has nothing ticked; by the time of writing, the lineup is
    const fresh = openIssue([LINEUP, YEARS], tick(LINEUP));
    const inner = fake.fetchImpl;
    fake.fetchImpl = async (url, options) => (options.method === "GET" && url.endsWith("/issues/7") ? (fake.calls.push({method: "GET", path: "/issues/7"}), Response.json(fresh)) : inner(url, options));
    await sync(fake, {items: [YEARS, todo("Payouts: new")]});
    const written = fake.calls.find((call) => call.method === "PATCH").body.body;
    assert.deepEqual(itemsOf(written).map((item) => item.key), [YEARS.key, "Payouts: new"]);
});

test("a rule goes when a run that checked in full doesn't raise it; one whose check didn't finish stands", async () => {
    const settled = github([openIssue([PURDY, TUTEN])]);
    await sync(settled, {items: [TUTEN]});
    assert.deepEqual(asked(settled), [LIST, "GET /issues/7", "PATCH /issues/7"]);
    assert.deepEqual(itemsOf(settled.calls[2].body.body), [TUTEN]);
    assert.deepEqual(plan({open: openIssue([PURDY, CAP("x")]), items: [], unchecked: [RULES]}).items, [PURDY]);
    assert.deepEqual(plan({open: openIssue([PURDY, CAP("x")]), items: [], unchecked: [RULES, OVER_CAP]}).action, "none");
});

test("a to-do stands, though no run raises it again, until the commissioner ticks it; ticked, it goes when no run raises it", async () => {
    // a week's lineup, raised once as the week settled
    assert.deepEqual(plan({open: openIssue([LINEUP]), items: []}), {action: "none", items: [LINEUP], ticked: new Set(), added: []});
    const done = github([openIssue([LINEUP, YEARS], tick(LINEUP))]);
    await sync(done, {items: [YEARS]});
    assert.deepEqual(asked(done), [LIST, "GET /issues/7", "PATCH /issues/7"]);
    assert.deepEqual(itemsOf(done.calls[2].body.body), [YEARS]);
    // ticked, but the job still finds it (lengths still missing once the penalty's charged): stays
    // ticked, and isn't news; it goes when no run raises it, and raised after that, it's new
    const still = github([openIssue([YEARS], tick(YEARS))]);
    const kept = await sync(still, {items: [YEARS]});
    assert.deepEqual([kept.action, kept.added, [...kept.ticked]], ["none", [], [YEARS.key]]);
    const written = issueBody([YEARS, LINEUP], NOW, new Set([YEARS.key]));
    assert.match(written, /- \[x\] Contract years/);
    assert.deepEqual([...tickedOf(written)], [YEARS.key]);
    const gone = plan({open: openIssue([YEARS], tick(YEARS)), items: []});
    assert.equal(gone.action, "close");
    assert.deepEqual(plan({open: null, items: [YEARS]}).added, [YEARS]);
});

test("ticks are read as GitHub's editor saves them, and each box is its own to-do", () => {
    const crlf = openIssue([PURDY, LINEUP, YEARS], (body) => tick(YEARS)(body).replace(/\n/g, "\r\n"));
    assert.deepEqual(itemsOf(crlf.body), [PURDY, LINEUP, YEARS]);
    assert.deepEqual([...tickedOf(crlf.body)], [YEARS.key]);
    // two drops whose words are the same: ticking one leaves the other
    const one = todo("Cap chores: Kamara (0yrs@20, 10/23).", "Cap chores: unpriced 0002 6 1");
    const two = todo("Cap chores: Kamara (0yrs@20, 10/23).", "Cap chores: unpriced 0002 6 2");
    const body = issueBody([one, two], NOW).replace("- [ ] Cap", "- [x] Cap");
    assert.deepEqual([...tickedOf(body)], [one.key]);
});

test("a long item is cut short; a list past GitHub's limit fails the step, saying to tick what's done", async () => {
    const long = todo(`Contract lengths: ${"x".repeat(5000)}`, "Contract lengths: missing 0001");
    assert.equal(plan({open: null, items: [long]}).items[0].text.length, 1001);
    const many = Array.from({length: 80}, (_, i) => todo(`Cap chores: ${i} ${"y".repeat(990)}`, `k${i}`));
    await assert.rejects(sync(github(), {items: many}), /past GitHub's limit on its length: tick the to-dos that are done/);
});

test("an empty list closes the issue; with none open, nothing is done; the issue is found past the first page", async () => {
    const done = github([openIssue([PURDY])]);
    assert.equal((await sync(done, {items: []})).action, "close");
    assert.deepEqual(done.calls[2], {method: "PATCH", path: "/issues/7", body: {body: issueBody([], NOW), state: "closed", state_reason: "completed"}});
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
