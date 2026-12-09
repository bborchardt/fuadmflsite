// Losses that don't count toward next year's draft order (the anti-tanking rule). The message board is
// the record: a loss stops counting when the commissioner posts it, as Commissioner, in a topic with
// "tanking" in its subject, in the season, a line per loss as below; editing or deleting the post
// undoes it (docs/design.md: Anti-tanking).

import {asArray} from "./mfl.js";
import {postText} from "./contract-years.js";
import {weeksOf} from "./payouts.js";
import settings from "./settings.js";

export const TANKING_SUBJECT = /tanking/i;

// losses come off only by the standings' draft order (all-play's has no head-to-head losses), with the rule on
export const tankingApplies = () => settings.antiTanking && settings.draftOrder === "standingsThenPlayoffFinish";

// MFL's commissioner, on a post made as Commissioner
const COMMISSIONER = "0000";

// the post, one line per loss: "Week 12: Team started Player, who was on the injury report the day
// before the game and didn't play." Only the week, and the team before "started", are read.
export const tankingLine = ({week, team, player, why}) => `Week ${week}: ${team} started ${player}, ${why}.`;

// the season's posts are from September, when its regular season starts, to the next September
const SEASON_POSTS_FROM = (season) => Date.UTC(season, 8, 1) / 1000;
const inSeason = (time, season) => !(Number(time) < SEASON_POSTS_FROM(season) || Number(time) >= SEASON_POSTS_FROM(season + 1));

// whether the board's list, asked for `count` topics, has every topic that could hold a loss posted
// in `season`: fewer than asked, or its oldest last post before the season
export const boardComplete = (messageBoard, count, season) => {
    const times = asArray(messageBoard && messageBoard.thread).map((thread) => Number(thread.lastPostTime));
    return times.length < count || (times.every(Number.isFinite) && Math.min(...times) < SEASON_POSTS_FROM(season));
};

// the topics with "tanking" in their subject that may hold `season`'s posts: one last posted in
// before it holds none (a time not known: read)
export const tankingTopics = (messageBoard, season) => asArray(messageBoard && messageBoard.thread)
    .filter((thread) => TANKING_SUBJECT.test(thread.subject || "") && !(Number(thread.lastPostTime) < SEASON_POSTS_FROM(season)));

// a name as posted matches MFL's however its apostrophes, spaces and capitals were typed
const nameKey = (name) => postText(name).replace(/[\u2018\u2019\u02bc`]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();

// team id → the weeks whose loss doesn't count, from the commissioner's posts in `season`: each line
// "Week N: <team> started …", a line to itself whether or not MFL kept the post's line breaks. A
// line naming no team in `names` (id → name), or a week `lost` (team id, week) says the team didn't
// lose, is passed over, never guessed: the team's row on Rosters › Draft shows what was taken off.
export function notCountedLosses(posts, {names, season, lost = () => true}) {
    const byName = new Map([...names].map(([id, name]) => [nameKey(name), id]));
    // the team is before a " started ", which a team's own name may have too
    const teamOf = (who) => {
        const parts = who.split(/ started /i);
        return parts.slice(1).map((_, i) => byName.get(nameKey(parts.slice(0, i + 1).join(" started ")))).find(Boolean);
    };
    const weeks = new Map();
    const lines = asArray(posts).filter((post) => post.franchise === COMMISSIONER && inSeason(post.postTime, season))
        .flatMap((post) => postText(post.body || "").split(/\n|(?=\bweek \d+:)/i));
    for (const text of lines) {
        const [, number, who] = /^\s*week (\d+):\s*(.*)$/i.exec(text.replace(/\s+/g, " ")) || [];
        const id = who && teamOf(who);
        const week = Number(number);
        if (id && lost(id, week) && !(weeks.get(id) || []).includes(week)) {
            weeks.set(id, [...(weeks.get(id) || []), week].sort((a, b) => a - b));
        }
    }
    return weeks;
}

// whether `teamId` lost its matchup in `week` (a regular season one, to `lastRegular`) of MFL's weekly
// results for the season (W=YTD)
export function lostIn(weeklyResults, teamId, week, lastRegular) {
    if (week < 1 || week > lastRegular) {
        return false;
    }
    const found = weeksOf(weeklyResults).find((entry) => Number(entry.week) === week);
    const side = asArray(found && found.matchup).flatMap((matchup) => asArray(matchup.franchise)).find((team) => team.id === teamId);
    return Boolean(side) && side.result === "L";
}
