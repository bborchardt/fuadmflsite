// The league's "Needs the commissioner" issue, kept to what the daily job's last run found for the
// commissioner (jobs/run-log.mjs: forCommissioner): rules a team is breaking and what's to do in MFL
// (docs/design.md: The daily job). Opened when the first item appears and assigned to the
// repository's owner, so GitHub emails them; a comment only when an item is new, so one that stands
// all week emails once; closed when the list is empty. Run after the chores by chores.yml, never for
// a dry run.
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
const SECTIONS = [["rules", "League rules"], ["todo", "To do in MFL"]];

// the items an issue's body lists, as it wrote them
export function itemsOf(body) {
    const found = String(body || "").match(/<!-- items: (.*) -->/);
    try {
        return found ? JSON.parse(found[1]) : [];
    } catch (error) {
        return [];
    }
}

export function issueBody(items, now) {
    const sections = SECTIONS.map(([kind, heading]) => [heading, items.filter((item) => item.kind === kind)])
        .filter(([, listed]) => listed.length)
        .map(([heading, listed]) => `**${heading}**\n${listed.map((item) => `- ${item.text}`).join("\n")}`);
    // a comment can't hold "-->", which would end it early
    const kept = JSON.stringify(items).replace(/-->/g, "--\\u003e");
    return `${MARK}\nWhat the daily job found for the commissioner, as of its run at ${now.toISOString().slice(0, 16).replace("T", " ")} UTC. `
        + "Each run keeps this up to date, comments when something is new, and closes it when nothing is left.\n\n"
        + `${sections.join("\n\n")}\n\n<!-- items: ${kept} -->\n`;
}

// What the run does to the issue: {action: "none" | "open" | "update" | "close", items, added}.
// `complete`: nothing broke on the run, so an item it didn't raise is settled; on a run that broke,
// items are only added, as a chore that failed may have left its own out.
export function plan({open, items, complete}) {
    const before = open ? itemsOf(open.body) : [];
    const known = new Set(before.map((item) => item.text));
    const added = items.filter((item) => !known.has(item.text));
    const now = complete ? items : [...before, ...added];
    if (!now.length) {
        return {action: open ? "close" : "none", items: now, added};
    }
    if (!open) {
        return {action: "open", items: now, added};
    }
    const same = now.length === before.length && now.every((item, i) => item.text === before[i].text);
    return {action: same ? "none" : "update", items: now, added};
}

export async function syncIssue({repo, token, assignee, complete, items, now = new Date(), fetchImpl = fetch, log = console.log}) {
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
            throw error;
        }
        return response.status === 204 ? null : response.json();
    };
    const listed = await api("GET", "/issues?state=open&per_page=100");
    const open = listed.find((issue) => !issue.pull_request && issue.title === TITLE && String(issue.body || "").startsWith(MARK)) || null;
    const step = plan({open, items, complete});
    if (step.action === "open") {
        const body = {title: TITLE, body: issueBody(step.items, now)};
        const made = await api("POST", "/issues", assignee ? {...body, assignees: [assignee]} : body).catch((error) => {
            // an organization owns the repository, and can't be assigned
            if (error.status === 422 && assignee) {
                return api("POST", "/issues", body);
            }
            throw error;
        });
        log(`Opened the commissioner's issue #${made.number} with ${step.items.length} item(s).`);
    } else if (step.action === "update") {
        await api("PATCH", `/issues/${open.number}`, {body: issueBody(step.items, now)});
        if (step.added.length) {
            await api("POST", `/issues/${open.number}/comments`, {body: `New since the last run:\n\n${step.added.map((item) => `- ${item.text}`).join("\n")}`});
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
        const {complete, items} = JSON.parse(readFileSync(file, "utf8"));
        try {
            await syncIssue({repo: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN, assignee: process.env.ASSIGNEE, complete, items});
        } catch (error) {
            console.error(`::error title=Commissioner's issue::${error.message}`);
            process.exitCode = 1;
        }
    }
}
