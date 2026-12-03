// The league's "Needs the commissioner, <season>" issue: what the daily job's last run found for the
// commissioner (jobs/run-log.mjs: forCommissioner), so it's told without the run failing
// (docs/design.md: The daily job). Its list is the current state: each run sets it to what it
// found. Its comments are the season's log: a run that found something new comments with it, so
// GitHub emails then and not each morning an item stands. One issue a season: it opens, assigned to
// the repository's owner, with the season's first item, stays open when the list is empty, and
// closes when a run of the next season begins that season's.
// Run after the chores by chores.yml, never for a dry run.
//
// Environment:
//   ITEMS_FILE          the run's {season, items} (daily.mjs: COMMISSIONER_ITEMS); missing: the run
//                       broke or ended before writing it, so the issue is left as it is
//   GITHUB_REPOSITORY   owner/repo, set by GitHub Actions: the league's repository
//   GH_TOKEN            the run's token, with issues: write (the league's daily.yml grants it)
//   ASSIGNEE            who the issue is for: the repository's owner

import {createHash} from "node:crypto";
import {existsSync, readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {networkError} from "./network-error.mjs";

// who opens the issue: the run's token, GitHub Actions' bot
const BOT = "github-actions[bot]";
export const titleFor = (season) => `Needs the commissioner, ${season}`;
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
// mention and so notify a GitHub user, nor draw a Markdown link, an image or a reference to an issue.
export const shown = (text) => {
    const line = text.replace(/\s+/g, " ").trim();
    return (line.length > LONGEST ? `${line.slice(0, LONGEST)}…` : line).replace(/</g, "&lt;").replace(/@/g, "@\u200b").replace(/[[\]!#*_`\\]/g, "\\$&");
};

export function issueBody(items) {
    const listed = [];
    // the keys, one hash each, count toward GitHub's limit too
    let length = items.length * 17;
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
        + "to do in MFL. Each run sets this list and comments with what's new; it's the season's, closed when the next begins.\n\n"
        + `${listed.join("\n") || "Nothing needs you right now."}\n\n<!-- keys: ${items.map((item) => hash(item.key)).join(" ")} -->\n`;
}

// What the run does to the season's issue: {action: "none" | "open" | "update", items, added}
export function plan({open, items: raised}) {
    // one item a key: the first raised
    const items = raised.filter((item, i) => raised.findIndex((each) => each.key === item.key) === i);
    const before = open ? keysOf(open.body) : new Set();
    const added = items.filter((item) => !before.has(hash(item.key)));
    if (!open) {
        return {action: items.length ? "open" : "none", items, added};
    }
    return {action: issueBody(items) === String(open.body).replace(/\r\n/g, "\n") ? "none" : "update", items, added};
}

export async function syncIssue({repo, token, assignee, season, items, fetchImpl = fetch, log = console.log}) {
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
    const title = titleFor(season);
    // the job's own, as anyone can open an issue on a public repository
    const ours = (issue) => !issue.pull_request && issue.user && issue.user.login === BOT && String(issue.body || "").startsWith(MARK);
    const found = [];
    for (let page = 1; page <= 10; page++) {
        const listed = await api("GET", `/issues?state=open&per_page=100&page=${page}`);
        found.push(...listed.filter(ours));
        if (listed.length < 100) {
            break;
        }
    }
    const open = found.find((issue) => issue.title === title) || null;
    // an earlier season's: closed, its list and log left as they were, once this season's run comes. A
    // later one stands: a run that took last season for this one (MFL's error) leaves it be.
    const seasonOf = (issue) => Number((issue.title.match(/, (\d{4})$/) || [])[1]);
    for (const old of found.filter((issue) => issue !== open && seasonOf(issue) < season)) {
        await api("PATCH", `/issues/${old.number}`, {state: "closed", state_reason: "completed"});
        log(`Closed the commissioner's issue #${old.number} (${old.title}): a new season.`);
    }
    const step = plan({open, items});
    const body = issueBody(step.items);
    if (step.action === "open") {
        const issue = {title, body};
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
            const {season, items} = JSON.parse(readFileSync(file, "utf8"));
            await syncIssue({repo: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN, assignee: process.env.ASSIGNEE, season, items});
        } catch (error) {
            console.error(`::error title=Commissioner's issue::${error.message}`);
            process.exitCode = 1;
        }
    }
}
