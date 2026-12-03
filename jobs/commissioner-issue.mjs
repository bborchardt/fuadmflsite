// The league's "Needs the commissioner" issue: what the daily job's last run found for the
// commissioner (jobs/run-log.mjs: forCommissioner), so it's told without the run failing
// (docs/design.md: The daily job). Each run sets the list to what it found; a run that found
// something new comments with it, so GitHub emails then and not each morning an item stands; the
// issue opens, assigned to the repository's owner, with the first item and closes with the last.
// Run after the chores by chores.yml, never for a dry run.
//
// Environment:
//   ITEMS_FILE          the run's items (daily.mjs: COMMISSIONER_ITEMS); missing: the run ended before
//                       writing it, so the issue is left as it is
//   GITHUB_REPOSITORY   owner/repo, set by GitHub Actions: the league's repository
//   GH_TOKEN            the run's token, with issues: write (the league's daily.yml grants it)
//   ASSIGNEE            who the issue is for: the repository's owner

import {createHash} from "node:crypto";
import {existsSync, readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {networkError} from "./network-error.mjs";

export const TITLE = "Needs the commissioner";
const MARK = "<!-- fuad:commissioner -->";
// GitHub's limit on an issue's body is 65,536 characters
const MOST = 60000;
// an item's words at most, so a long one can't crowd out the rest
const LONGEST = 1000;

// an item's key as the issue keeps it: short, and nothing a member wrote
const hash = (key) => createHash("sha256").update(key).digest("hex").slice(0, 16);

// the keys the last run listed, as their hashes
export function keysOf(body) {
    const found = String(body || "").match(/<!-- keys: ([0-9a-f ]*) -->/);
    return new Set(found ? found[1].split(" ").filter(Boolean) : []);
}

// an item's line: one line, as a list item's text can't break. Members' own words (a bid comment, a
// board post) are in some, on the league's public repository: none can open an HTML comment, or
// mention and so notify a GitHub user, nor draw a link, an image or a reference to an issue.
export const shown = (text) => {
    const line = text.replace(/\s+/g, " ").trim();
    return (line.length > LONGEST ? `${line.slice(0, LONGEST)}…` : line).replace(/</g, "&lt;").replace(/@/g, "@\u200b").replace(/[[\]!#*_`\\]/g, "\\$&");
};

export function issueBody(items) {
    const listed = [];
    let length = 0;
    for (const item of items) {
        const line = `- ${shown(item.text)}`;
        if (length + line.length > MOST) {
            listed.push(`- …and ${items.length - listed.length} more, on the run's page.`);
            break;
        }
        listed.push(line);
        length += line.length + 1;
    }
    return `${MARK}\nWhat the daily job's last run found for the commissioner: rules a team is breaking, and what's `
        + "to do in MFL. Each run sets this list, comments with what's new, and closes the issue when nothing is left.\n\n"
        + `${listed.join("\n") || "Nothing left."}\n\n<!-- keys: ${items.map((item) => hash(item.key)).join(" ")} -->\n`;
}

// What the run does to the issue: {action: "none" | "open" | "update" | "close", items, added}
export function plan({open, items: raised}) {
    // one item a key: the first raised
    const items = raised.filter((item, i) => raised.findIndex((each) => each.key === item.key) === i);
    const before = open ? keysOf(open.body) : new Set();
    const added = items.filter((item) => !before.has(hash(item.key)));
    if (!items.length) {
        return {action: open ? "close" : "none", items, added};
    }
    if (!open) {
        return {action: "open", items, added};
    }
    return {action: issueBody(items) === String(open.body).replace(/\r\n/g, "\n") ? "none" : "update", items, added};
}

export async function syncIssue({repo, token, assignee, items, fetchImpl = fetch, log = console.log}) {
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
    const step = plan({open, items});
    const body = issueBody(step.items);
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
            await api("POST", `/issues/${open.number}/comments`, {body: `New since the last run:\n\n${issueBody(step.added).split("\n\n")[1]}`});
        }
        log(`Updated the commissioner's issue #${open.number}: ${step.items.length} item(s), ${step.added.length} new.`);
    } else if (step.action === "close") {
        await api("PATCH", `/issues/${open.number}`, {body, state: "closed", state_reason: "completed"});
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
            const items = JSON.parse(readFileSync(file, "utf8"));
            await syncIssue({repo: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN, assignee: process.env.ASSIGNEE, items});
        } catch (error) {
            console.error(`::error title=Commissioner's issue::${error.message}`);
            process.exitCode = 1;
        }
    }
}
