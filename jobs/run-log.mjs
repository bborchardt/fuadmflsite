// What a run of the daily job says: its log, the chore log's entries, the run's summary and
// league-data's chore-log.md, and what it raises, of three kinds (docs/design.md: The daily job):
// - `needsAttention`: something broke (a chore's error, MFL changed, a setup mistake). It fails the
//   run, so GitHub emails the commissioner, and a red run always means a fix.
// - `forCommissioner`: league business, a rule a team is breaking ("rules") or something to do in
//   MFL ("todo"). The run stays green; the league's "Needs the commissioner" issue lists them
//   (jobs/commissioner-issue.mjs).
// - `warning`: worth seeing in the run, nothing to do yet (an MFL page not given this once).

import {appendFileSync, existsSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";

// `onAttention` runs at each flag: the job fails the run there. `print` is the run's output.
export function runLog({onAttention = () => {}, print = (line) => console.log(line)} = {}) {
    const entries = [];
    const attention = [];
    // [{kind: "rules" | "todo", text}]
    const commissioner = [];
    const warnings = [];
    // at the top of a dry run's summary
    const dryRunNotes = [];

    const log = (message) => print(message);

    function choreLog(message) {
        log(message);
        entries.push(message);
    }

    function needsAttention(message) {
        choreLog(message);
        attention.push(message);
        onAttention();
    }

    function forCommissioner(message, kind = "todo") {
        choreLog(message);
        commissioner.push({kind, text: message});
    }

    function warning(message) {
        choreLog(message);
        warnings.push(message);
    }

    // a check skipped for want of an export: flagged when MFL's export has changed, as that won't pass
    const skipped = (error, message) => (error.changed ? needsAttention : log)(message);

    // the run fails on purpose so GitHub emails the commissioner; the annotation says why. What's for
    // the commissioner and the warnings are annotated too, without failing it.
    function explainFailure() {
        const escape = (text) => text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
        if (commissioner.length) {
            print(`::warning title=For the commissioner::${escape(commissioner.map((item) => `- ${item.text}`).join("\n"))}`);
        }
        for (const message of warnings) {
            print(`::warning title=Daily chores::${escape(message)}`);
        }
        if (!attention.length) {
            return;
        }
        const count = attention.length === 1 ? "1 item needs" : `${attention.length} items need`;
        const text = `Failing the run so it gets noticed: ${count} the commissioner.\n${attention.map((item) => `- ${item}`).join("\n")}`;
        // workflow commands end at a newline, so it and % are escaped
        print(`::error title=Daily chores need attention::${escape(text)}`);
    }

    // `switches`: what each chore's switch does, a line of the summary; `requests`: how many the run
    // sent MFL, the last line, so a chore that reads more shows from one day to the next
    function writeSummary({file, dryRun, switches, requests = null}) {
        if (!file) {
            return;
        }
        const outcome = attention.length ? "Needs attention" : commissioner.length ? "OK, with items for the commissioner" : "OK";
        const lines = entries.length ? entries.map((entry) => `- ${entry}`).join("\n") : "Nothing to do.";
        const notes = [...dryRunNotes, switches].map((note) => `${note}\n\n`).join("");
        const load = requests === null ? "" : `\n${requests} request${requests === 1 ? "" : "s"} to MFL.\n`;
        try {
            appendFileSync(file, `## Daily chores${dryRun ? " (dry run)" : ""}: ${outcome}\n\n${notes}${lines}\n${load}`);
        } catch (error) {
            // the summary is a convenience; the chore log already has everything
            log(`Couldn't write the run summary: ${error.message}`);
        }
    }

    // a monthly heartbeat when nothing happened; whether the file changed
    function updateChoreLog(dataDir, now) {
        const file = join(dataDir, "chore-log.md");
        const stamp = now.toISOString().slice(0, 16).replace("T", " ") + " UTC";
        let text = existsSync(file) ? readFileSync(file, "utf8") : "# Chore log\n\nWhat the daily job did, newest last.\n\n";
        if (entries.length) {
            text += entries.map((entry) => `- ${stamp}: ${entry}\n`).join("");
        } else {
            const last = [...text.matchAll(/^- (\d{4}-\d{2}-\d{2})/gm)].pop();
            const days = last ? (now - new Date(`${last[1]}T00:00:00Z`)) / 86400000 : Infinity;
            if (days < 30) {
                return false;
            }
            text += `- ${stamp}: Heartbeat. Nothing to do; the daily job is running.\n`;
        }
        writeFileSync(file, text);
        return true;
    }

    // what the league's issue is synced to: `complete` only when nothing broke, as a chore that failed
    // may have left out what it would have raised, which mustn't read as settled
    function commissionerItems() {
        return {complete: attention.length === 0, items: commissioner};
    }

    return {log, choreLog, needsAttention, forCommissioner, warning, skipped, entries, attention, commissioner, warnings, dryRunNotes,
        explainFailure, writeSummary, updateChoreLog, commissionerItems};
}

// the chore log's entries of the last run that wrote one: what it said, without its time
export function lastRunEntries(dataDir) {
    const file = join(dataDir, "chore-log.md");
    if (!existsSync(file)) {
        return [];
    }
    const lines = [...readFileSync(file, "utf8").matchAll(/^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC): (.*)$/gm)];
    const last = lines.length ? lines[lines.length - 1][1] : null;
    return lines.filter((line) => line[1] === last).map((line) => line[2]);
}
