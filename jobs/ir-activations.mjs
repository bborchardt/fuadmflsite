// Once the season is over (its championship week's games are), every player on injured reserve goes
// back to his team's active roster, so the commissioner can turn the teams' Injured Reserve right off
// for the offseason (docs/commissioner.md, Each season). Each run until the league renews, so a player
// put on IR before the right is off goes back too.

import {teamNameIn} from "./chore-context.mjs";

// [{franchiseId, playerIds, active}] for each team with players on IR, from the rosters export: a
// player the players export doesn't list is on the rosters all the same. `active`: the team's active
// players once they're back.
export function irActivations({rosters, asArray}) {
    return asArray((rosters || {}).franchise).map((team) => {
        const players = asArray(team.player);
        const playerIds = players.filter((player) => player.status === "INJURED_RESERVE").map((player) => player.id);
        return {franchiseId: team.id, playerIds, active: players.filter((player) => player.status === "ROSTER").length + playerIds.length};
    }).filter((team) => team.playerIds.length);
}

// more than this share of the league's rostered players on IR is a misread rosters export, not a season
export const MAX_IR_SHARE = 0.25;

export async function run(ctx, {built, rosters, playerNames}) {
    const {lib, loggedIn, dryRun, log, choreLog, wouldPrefix, mflImport} = ctx;
    const {asArray, displayName} = lib.mfl;
    const {ROSTER_MAX} = lib.rules;
    // league-state.mjs sets seasonOver to null when the season's phase can't be told, and flags it
    if (built.seasonOver !== true) {
        log("The season isn't over; players on injured reserve are activated once the championship week is.");
        return;
    }
    const teams = irActivations({rosters, asArray});
    if (!teams.length) {
        log("No team has a player on injured reserve.");
        return;
    }
    const total = teams.reduce((sum, team) => sum + team.playerIds.length, 0);
    const rostered = asArray((rosters || {}).franchise).reduce((sum, team) => sum + asArray(team.player).length, 0);
    if ((ctx.apply.irActivations || dryRun) && total > rostered * MAX_IR_SHARE) {
        throw new Error(`${total} of the league's ${rostered} rostered players are listed on injured reserve, more than the quarter expected, `
            + "so none were activated. Check MFL's rosters and move them off IR on MFL's Injured Reserve page by hand.");
    }
    const name = (id) => {
        const player = playerNames.get(id);
        return player ? displayName(player.name) : id;
    };
    // the limit applies again from the next season's cut-down date (docs/design.md: Roster)
    const describe = (team) => {
        const teamName = teamNameIn(built, team.franchiseId).trim();
        const over = team.active > ROSTER_MAX
            ? ` ${teamName} now has ${team.active} active players; it must be at ${ROSTER_MAX} by next season's cut-down date.`
            : "";
        return {teamName, players: team.playerIds.map(name).join(", "), over};
    };
    if (!ctx.apply.irActivations) {
        for (const team of teams) {
            const {teamName, players, over} = describe(team);
            choreLog(`${wouldPrefix("IR_ACTIVATIONS")} move ${players} off IR for ${teamName}.${over}`);
        }
        return;
    }
    if (!loggedIn) {
        throw new Error(`${total} player(s) on injured reserve are waiting to be activated, but the job isn't logged in, so none were.`);
    }
    // one team's refusal leaves the others to go ahead
    const failed = [];
    for (const team of teams) {
        const {teamName, players, over} = describe(team);
        try {
            await mflImport("ir", null, {FRANCHISE_ID: team.franchiseId, ACTIVATE: team.playerIds.join(",")});
        } catch (error) {
            failed.push(`${teamName}'s ${players} off IR (${error.message.replace(/^MFL's ir import failed: /, "")})`);
            continue;
        }
        choreLog(`Moved ${players} off IR for ${teamName}.${over}`);
    }
    if (failed.length) {
        throw new Error(`MFL refused moving ${failed.join("; ")}. The next run tries again.`);
    }
}
