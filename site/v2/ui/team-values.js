// What a team's value is worked out from (team-values-model.js), for Rosters › Teams and League ›
// Power: the players' values, MFL's future picks, the coming draft's board and next year's order.
// Each view passes its own export reader and `once` (rosters.js, league.js), so what's built is
// renewed with the view's other loads; `league()` is the season's {settings, names, built}, `built`
// (lib/league.js) read only before week 1, for the board's players.

import {asArray} from "../lib/mfl.js";
import {strict} from "./checked.js";
import {laterSeason} from "./context.js";
import {boardComplete, lostIn, notCountedLosses, tankingApplies, tankingTopics} from "../lib/tanking.js";
import {allPlayRecords, bracketCount, byRounds, placeBrackets, placesByRounds, playoffPicture, standings} from "./league-model.js";
import {draftBoard, draftOrder, drafted, pickNumbers, playoffFinish} from "./rosters-model.js";
import {heldPicks} from "./team-values-model.js";
import {seasonValues} from "./nfl-values.js";

// the topics the board lists, its most recent
const BOARD_COUNT = 100;

export function teamValueLoads({season, franchiseId, exp, once, league, beforeSeason}) {
    const futureDraftPicks = once(() => exp("futureDraftPicks", {}, {unknown: true}));
    // the commissioner's posts in the board's "tanking" topics (lib/tanking.js), for the losses that don't
    // count toward next year's draft order: read once a page (a reload has a new post), as Teams' values
    // and a team's picks need the order too, each topic a request of its own. A board that can't be read
    // (an export MFL has changed) costs the adjustment, not the order, and is logged.
    const tankingPosts = once(async () => {
        // a guest, logged in as no team, can't have the board's export: the order as the standings have it
        if (!tankingApplies() || !franchiseId) {
            return [];
        }
        // strict: a post's franchise is what says Commissioner
        const board = await exp("messageBoard", {COUNT: BOARD_COUNT}, {optional: true, check: strict});
        // a full list that may have left out a tanking topic of the season: not read, rather than none
        // a board with no topics is {} (the test league's), so none listed is none posted
        const topics = board && boardComplete(board, BOARD_COUNT, season)
            && await Promise.all(tankingTopics(board, season).map((thread) => exp("messageBoardThread", {THREAD: thread.id}, {optional: true, check: strict})));
        if (!topics || !topics.every(Boolean)) {
            // thrown, so the next view asks again
            throw new Error("the board's tanking topics couldn't be read");
        }
        return topics.flatMap((topic) => asArray(topic.post));
    }, {lasting: true});
    // next year's draft order from the standings (and the bracket once the playoffs are played)
    const order = once(async () => {
        const [{settings, names}, standing, ytd, brackets, picks, posts] = await Promise.all([
            league(), exp("leagueStandings"), exp("weeklyResults", {W: "YTD"}, {optional: true}),
            exp("playoffBrackets", {}, {optional: true}), futureDraftPicks(),
            // logged, not shown, as a check My alerts can't make is (docs/design.md: Outside change)
            tankingPosts().catch((error) => {
                console.error("[fuad] the draft order couldn't read the tanking posts:", error);
                return null;
            })
        ]);
        const lastRegular = Number(settings.lastRegularSeasonWeek) || 14;
        // a posted week counts only as a regular season loss in MFL's results; without them, none can be told
        const notCounted = posts && ytd ? notCountedLosses(posts, {names, season, lost: (id, week) => lostIn(ytd, id, week, lastRegular)}) : new Map();
        const divisions = standings(standing, settings, names, ytd ? allPlayRecords(ytd, lastRegular) : null);
        let finish = null;
        const list = asArray(brackets && brackets.playoffBracket);
        if (byRounds() && ytd && Number(window.liveScoringWeek) > lastRegular) {
            const {places} = placesByRounds(ytd, settings, divisions, Number(window.completedWeek) || 0);
            finish = places && places.slice().reverse();
        } else if (Number(window.liveScoringWeek) > lastRegular && list.length >= bracketCount()) {
            const results = await Promise.all(placeBrackets(list).map((bracket) => exp("playoffBracket", {BRACKET_ID: bracket.id}, {optional: true})));
            finish = results.every(Boolean) ? playoffFinish(results, {completedWeek: Number(window.completedWeek) || 0}) : null;
        }
        // rows null: not known, while a team's record isn't
        const picture = playoffPicture(divisions);
        const rows = picture && draftOrder(picture, {finish, futureDraftPicks: picks, names, nextYear: season + 1, notCounted});
        return {rows, final: Boolean(finish)};
    });
    // this site's draft before it's held (its picks matter most then), else null
    const coming = once(async () => {
        if (!(await beforeSeason())) {
            return null;
        }
        const [{built, names}, results] = await Promise.all([league(), exp("draftResults", {}, {optional: true})]);
        const board = draftBoard(results, {names, players: built.players, salaries: new Map()});
        return board.length && !drafted(board) ? board : null;
    });

    // The values and each team's picks (heldPicks, for `seasons` seasons), or null while there are
    // no values to show; throws without MFL's picks. The next draft's picks by their slots once the order is known (in season, its
    // standings and brackets); a season renewed from has held its next draft, or left it to the new
    // site: picks by round, and its standings aren't asked for. `bySlot` false: by round until the
    // board has them, without the order's requests (League › Power).
    const valuesAndPicks = async ({teamIds, seasons, bySlot = true}) => {
        // the file waits only on the league, which says which season's to ask for
        const [{settings}, values, picks, board, before] = await Promise.all([league(),
            league().then((read) => seasonValues(season, laterSeason(read.settings, season))), futureDraftPicks(), coming(), beforeSeason()]);
        // no values: none to show (the file's own load keeps the last for days while the hub is down)
        if (!values) {
            return null;
        }
        // without MFL's picks every team would be missing theirs: thrown, so a panel keeps its last
        // copy rather than saving none (the read's miss is kept for the view, as every caller's is)
        if (!picks) {
            throw new Error("MFL's future draft picks couldn't be read");
        }
        const ordered = !bySlot || before || board || laterSeason(settings, season) ? null : await order().catch((error) => {
            console.warn("[fuad] couldn't order the next draft for its picks' values:", error);
            return null;
        });
        const numbers = ordered && ordered.rows ? pickNumbers(ordered.rows) : new Map();
        return {values, held: heldPicks({board, futureDraftPicks: picks, numbers, season, seasons, teamIds})};
    };

    return {futureDraftPicks, order, coming, valuesAndPicks};
}
