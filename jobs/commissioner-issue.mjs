// The league's "Needs the commissioner" issue, kept to what the daily job's runs found for the
// commissioner (jobs/run-log.mjs: forCommissioner), as docs/design.md (The daily job) says:
// - a rule a team is breaking ("rules") stands while a run raises it, and goes when one that checked
//   in full doesn't;
// - something to do in MFL ("todo") is a box to tick, and stands until the commissioner ticks it, as
//   many are raised only once (a week settled, a window closing); ticked, it stays ticked while runs
//   still raise it (lengths still missing once the penalty is charged), and goes when they don't;
// - the issue opens, assigned to the repository's owner, with the first item, so GitHub emails them;
//   a run comments only with an item that's new (by its key, not its words), so one that stands all
//   week emails once; and the issue closes when nothing is left.
// Run after the chores by chores.yml, never for a dry run.
//
// Environment:
//   ITEMS_FILE          the run's items (daily.mjs: COMMISSIONER_ITEMS); missing: the run ended before
//                       writing it, so the issue is left as it is
//   GITHUB_REPOSITORY   owner/repo, set by GitHub Actions: the league's repository
//   GH_TOKEN            the run's token, with issues: write (the league's daily.yml grants it)
//   ASSIGNEE            who the issue is for: the repository's owner

import {existsSync, readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {networkError} from "./network-error.mjs";

export const TITLE = "Needs the commissioner";
const MARK = "<!-- fuad:commissioner -->";
// GitHub's limit on an issue's body is 65,536 characters
const MOST = 65000;
// an item's words at most, so a long one can't crowd out the rest
const LONGEST = 1000;

// a body as GitHub's editor may save it, with CRLF line ends
const lines = (body) => String(body || "").replace(/\r\n?/g, "\n");

// the items an issue's body lists, as it wrote them: [{kind, key, text}]
export function itemsOf(body) {
    // the body's last such comment, the job's own: a member's text shown above can't stand in for it
    const found = lines(body).match(/<!-- items: (.*?) -->\s*$/);
    try {
        return found ? JSON.parse(found[1]) : [];
    } catch (error) {
        return [];
    }
}

// an item's line: one line, as a list item's text can't break. Members' own words (a bid comment, a
// board post) are in some, on the league's public repository: none can open an HTML comment, or
// mention and so notify a GitHub user.
export const shown = (text) => text.replace(/\s*\n\s*/g, " ").replace(/</g, "&lt;").replace(/@/g, "@\u200b");

// the to-dos the commissioner has ticked, by key: each box is the to-do listed in its place, so two
// with the same words are told apart
export function tickedOf(body) {
    const boxes = [...lines(body).matchAll(/^- \[([ xX])\] (.*)$/gm)].map((line) => ({ticked: line[1] !== " ", text: line[2].trim()}));
    const todos = itemsOf(body).filter((item) => item.kind === "todo");
    return new Set(todos.filter((item, i) => boxes[i] && boxes[i].ticked && boxes[i].text === shown(item.text)).map((item) => item.key));
}

// `ticked`: the keys of to-dos ticked, which stay so
export function issueBody(items, now, ticked = new Set()) {
    const rules = items.filter((item) => item.kind === "rules").map((item) => `- ${shown(item.text)}`);
    const todos = items.filter((item) => item.kind === "todo").map((item) => `- [${ticked.has(item.key) ? "x" : " "}] ${shown(item.text)}`);
    const sections = [
        rules.length ? `**League rules** (each goes once a run finds it settled)\n${rules.join("\n")}` : "",
        todos.length ? `**To do in MFL** (tick each once it's done)\n${todos.join("\n")}` : ""
    ].filter(Boolean);
    // a comment can't hold "-->" or "--!>", which would end it early, nor a member's "<!--" that
    // would pose as it
    const kept = JSON.stringify(items).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
    return `${MARK}\nWhat the daily job found for the commissioner, as of its run at ${now.toISOString().slice(0, 16).replace("T", " ")} UTC. `
        + "Each run keeps this up to date and comments when something is new; it closes when nothing is left.\n\n"
        + `${sections.join("\n\n") || "Nothing left."}\n\n<!-- items: ${kept} -->\n`;
}

// the check a rule item comes from, as its text begins ("League rules", "Over the cap")
const checkOf = (item) => item.key.split(":")[0];

// What the run does to the issue: {action: "none" | "open" | "update" | "close", items, ticked, added}.
// `unchecked`: the rule checks that didn't run in full, whose items stand though not raised.
export function plan({open, items: raisedItems, unchecked = []}) {
    // one item a key: the first raised; its words cut short, as the body has a limit
    const items = raisedItems.filter((item, i) => raisedItems.findIndex((each) => each.key === item.key) === i)
        .map((item) => (item.text.length > LONGEST ? {...item, text: `${item.text.slice(0, LONGEST)}…`} : item));
    const before = open ? itemsOf(open.body) : [];
    const ticked = open ? tickedOf(open.body) : new Set();
    const raised = new Set(items.map((item) => item.key));
    // a ticked to-do no run raises is done; an unticked one stands, as many are raised once
    const stands = (item) => !raised.has(item.key) && (item.kind === "todo" ? !ticked.has(item.key) : unchecked.includes(checkOf(item)));
    const now = [...items, ...before.filter(stands)];
    // a ticked to-do still raised stays ticked, and isn't news
    const stillTicked = new Set(items.filter((item) => ticked.has(item.key)).map((item) => item.key));
    const known = new Set(before.map((item) => item.key));
    const added = items.filter((item) => !known.has(item.key));
    if (!now.length) {
        return {action: open ? "close" : "none", items: now, ticked: stillTicked, added};
    }
    if (!open) {
        return {action: "open", items: now, ticked: stillTicked, added};
    }
    const same = now.length === before.length && now.every((item, i) => item.key === before[i].key && item.text === before[i].text);
    return {action: same ? "none" : "update", items: now, ticked: stillTicked, added};
}

export async function syncIssue({repo, token, assignee, items, unchecked = [], now = new Date(), fetchImpl = fetch, log = console.log}) {
    const api = async (method, path, body) => {
        const response = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
            method,
            headers: {Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"},
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(30000)
        }).catch((error) => {
            throw new Error(`Couldn't reach GitHub for ${method} ${path}: ${networkError(error)}`);
        });
        if (!response.ok) {
            const hint = response.status === 403 ? " (the league's daily.yml must grant issues: write)" : "";
            const error = new Error(`GitHub answered ${method} ${path} with HTTP ${response.status}${hint}`);
            error.status = response.status;
            error.detail = await response.text().catch(() => "");
            throw error;
        }
        return response.status === 204 ? null : response.json();
    };
    const ours = (issue) => !issue.pull_request && issue.title === TITLE && String(issue.body || "").startsWith(MARK);
    let open = null;
    for (let page = 1; !open && page <= 10; page++) {
        const listed = await api("GET", `/issues?state=open&per_page=100&page=${page}`);
        open = listed.find(ours) || null;
        if (listed.length < 100) {
            break;
        }
    }
    let step = plan({open, items, unchecked});
    // a box ticked since the list was read is kept: read the issue again just before writing it
    if (open && step.action !== "none") {
        open = await api("GET", `/issues/${open.number}`);
        step = plan({open, items, unchecked});
    }
    const body = issueBody(step.items, now, step.ticked);
    if (body.length > MOST) {
        throw new Error(`the issue would list ${step.items.length} items, past GitHub's limit on its length: tick the to-dos that are done, and the next run takes them off`);
    }
    if (step.action === "open") {
        const issue = {title: TITLE, body};
        const made = await api("POST", "/issues", assignee ? {...issue, assignees: [assignee]} : issue).catch((error) => {
            // an organization owns the repository, and can't be assigned: opened for whoever watches it
            if (error.status === 422 && assignee && /assignee/i.test(error.detail)) {
                console.log(`::warning title=Commissioner's issue::${assignee} can't be assigned, so the issue is assigned to no one: watch the repository to be emailed.`);
                return api("POST", "/issues", issue);
            }
            throw error;
        });
        log(`Opened the commissioner's issue #${made.number} with ${step.items.length} item(s).`);
    } else if (step.action === "update") {
        await api("PATCH", `/issues/${open.number}`, {body});
        if (step.added.length) {
            await api("POST", `/issues/${open.number}/comments`, {body: `New since the last run:\n\n${step.added.map((item) => `- ${shown(item.text)}`).join("\n")}`});
        }
        log(`Updated the commissioner's issue #${open.number}: ${step.items.length} item(s), ${step.added.length} new.`);
    } else if (step.action === "close") {
        await api("PATCH", `/issues/${open.number}`, {body: issueBody([], now), state: "closed", state_reason: "completed"});
        log(`Closed the commissioner's issue #${open.number}: nothing left.`);
    } else {
        log(open ? `The commissioner's issue #${open.number} is up to date.` : "Nothing for the commissioner.");
    }
    return step;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const file = process.env.ITEMS_FILE;
    if (!file || !existsSync(file)) {
        console.log("The run wrote no items, so the commissioner's issue is left as it is.");
    } else {
        try {
            const {items, unchecked} = JSON.parse(readFileSync(file, "utf8"));
            await syncIssue({repo: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN, assignee: process.env.ASSIGNEE, items, unchecked});
        } catch (error) {
            console.error(`::error title=Commissioner's issue::${error.message}`);
            process.exitCode = 1;
        }
    }
}
