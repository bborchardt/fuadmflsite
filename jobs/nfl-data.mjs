// NFL data every league's site reads (docs/design.md: NFL data), kept on this repository's nfl-data
// branch by .github/workflows/nfl-data.yml each morning: today the player popup's NFL contracts
// (nfl-contracts.mjs). Nothing in it is any league's, so it runs once for all of them, apart from
// the leagues' own daily jobs.
//
// Environment:
//   DATA_DIR        checkout of the nfl-data branch (required)
//   DRY_RUN         "true": writes nothing to DATA_DIR
//   GITHUB_OUTPUT   set by GitHub Actions; receives changed=true|false

import {appendFileSync} from "node:fs";
import * as nflContracts from "./nfl-contracts.mjs";

const dataDir = process.env.DATA_DIR;
if (!dataDir) {
    throw new Error("DATA_DIR must name a checkout of the nfl-data branch");
}
const dryRun = process.env.DRY_RUN === "true";

let changed = false;
try {
    changed = (await nflContracts.run({dryRun, dataDir})).changed;
} catch (error) {
    // the run fails, so GitHub emails the repository's owner; the branch keeps the last file
    console.error(`::error title=NFL contracts::${error.message}`);
    process.exitCode = 1;
}
if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
}
