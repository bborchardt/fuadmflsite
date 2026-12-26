// League › Scores: each game's card for a week, live while games are on (MFL's stats feed every
// 40 s), the lineups opening under a card; Best puts each side's best lineup in place of its own,
// and Season the member's own results in place of the week.

import {API_BASE, asArray} from "../lib/mfl.js";
import {armRetry, drawPanel, failedMarkup, pageChanged, placeholders, retryCutOff} from "./panel.js";
import {NO_STATS, gameStates, readStats} from "./live-scoring.js";
import {allPlayRecords, anyStarter, bestCard, cardWithBackups, playoffPicture, previewPairs, roundCard, scoreCards, scoresWeeks, standings, starterLimits, teamSeason, weekReads, weekState} from "./league-model.js";
import {cardsMarkup, scoresFrame, seasonMarkup} from "./league-view.js";
import {figure, ordinal, dayText} from "./format.js";
import {DEFAULT_END_WEEK, seasonWeeks} from "../lib/rules.js";
import {roundOf} from "../lib/rounds.js";
import {allAtOnce} from "./page-fetch.js";
import {beforeWrite, upToDate} from "./store.js";
import {backupMarks, backupReader, comingSwaps, isOut} from "./scores-backups.js";
import {kickoffsOf} from "./lineup-backups.js";
import {injuryStatuses} from "./projections.js";
import {keepHere, keptHere, onSectionTap} from "./kept.js";
import settings from "../lib/settings.js";
import {relayoutWhenTurned} from "./turned.js";

const MINUTE = 60 * 1000;
// MFL's live scoring page reads its stats feed this often
const LIVE_POLL = 40 * 1000;
// who starts can change until each game kicks off
const LINEUP_POLL = 5 * MINUTE;
// Scores' cards in two columns (fuad.css)
const TWO_COLUMNS = "(min-width: 57.01em)";

const weekday = (seconds) => dayText(seconds).split(" ")[0];
export const two = (week) => String(week).padStart(2, "0");
// a week ahead's first kickoff, as its date ("Thu Dec 10")
const firstKickoff = (nflSchedule) => {
    const kickoffs = asArray(nflSchedule && nflSchedule.matchup).map((game) => Number(game.kickoff)).filter(Boolean);
    return kickoffs.length ? dayText(Math.min(...kickoffs)) : "";
};

// `data`: what league.js loads for the section (exports, feeds, names, the season's facts); `showing()`
// whether Scores is the view on screen
export function drawScores(mount, data) {
    const {context, viewer, exp, feed, before, names: namesFor, basic = null} = data;
    const currentWeek = before ? 1 : Number(window.liveScoringWeek) || 1;
    const weeks = scoresWeeks({currentWeek, completedWeek: before ? 0 : Number(window.completedWeek) || 0, lastScheduled: data.lastScheduled, endWeek: Number(window.endWeek) || DEFAULT_END_WEEK});
    // `best`: each side's best lineup in place of its own (kept across weeks; off in Season)
    const state = {week: weeks.first, season: false, best: false, open: null, bench: new Set()};
    let timer = null;
    // who starts, per week, and when MFL was last asked
    const lineups = new Map();
    const twoColumns = window.matchMedia(TWO_COLUMNS);
    mount.innerHTML = scoresFrame({before, viewer});
    const body = mount.querySelector(".fuad-scores-body");
    const picker = mount.querySelector(".fuad-weekpicker");
    relayoutWhenTurned(mount, ".fuad-lineup");
    const bestButton = mount.querySelector("[data-best]");
    // Best once the week's first game has kicked off, whoever plays in it
    const canBest = (shown) => Boolean(shown && !shown.preview && shown.limits && shown.limits.count
        && shown.cards.some((card) => card.teams.some((team) => team.starters.concat(team.bench).some((line) => ["playing", "over"].includes(line.game.state)))));
    let lastShown = null;
    // each open card's backup pairs (scores-backups.js): by `week|team`, the last read's, and when one
    // failed, so it's asked again only after a while
    const pairsOf = settings.backupStarters ? backupReader(context) : null;
    const pairs = new Map();
    const failed = new Map();

    // who starts in a week: the page's own copy first (Home asks for the same), MFL again once it's
    // old or `fresh` (Refresh). DETAILS lists the bench too; without it only the starters
    const lineupOf = async (week, fresh = false) => {
        let lineup = lineups.get(week);
        if (fresh || !lineup || !upToDate(lineup.at, LINEUP_POLL)) {
            lineup = {at: Date.now(), scoring: await exp("liveScoring", {W: week, DETAILS: 1}, {fresh: fresh || Boolean(lineup)})};
            lineups.set(week, lineup);
        }
        return lineup;
    };
    // a week with no games played (MFL's feed of a DATE line alone; missing or empty) reads as no
    // stats, as MFL's page treats it; a feed v2 doesn't recognise is null, and the cards go by
    // liveScoring alone, as no stats would show every game unplayed
    const statsOf = (week) => feed(`live_stats_${two(week)}.txt`).then((text) => {
        const stats = String(text).trim() ? readStats(text) : NO_STATS;
        if (!stats) {
            pageChanged("live stats feed");
        }
        return stats;
    }, (error) => {
        if (error.status === 404) {
            return NO_STATS;
        }
        throw error;
    });

    // what a week shows: its cards, from the lineups and the stats feed. Everything is asked at once,
    // as one after another kept Scores on placeholders; the projections too, though a week whose
    // games are over doesn't use them
    const readWeek = async (week, {fresh = false} = {}) => {
        const reads = weekReads(week, {currentWeek, before});
        const [names, players, rules, limits, nflSchedule, lineup, stats, rosters, schedule, projected, injuries] = await allAtOnce([
            namesFor(), data.players(), data.rules(), data.league().then(starterLimits, () => null),
            exp("nflSchedule", {W: week}, {base: API_BASE, optional: true}),
            reads.lineup ? lineupOf(week, fresh) : null,
            reads.stats ? statsOf(week) : null,
            reads.rosters ? exp("rosters", {}, {optional: true}) : null,
            reads.schedule ? data.schedule() : null,
            reads.projections ? data.projections(week).catch(() => null) : null,
            pairsOf && reads.projections && !reads.next ? data.injuries(week) : null
        ]);
        // the next week is a preview too without starters, or without its NFL schedule's games, which
        // would have every starter on a bye and the week final
        const starting = reads.next ? anyStarter(lineup.scoring) : false;
        if (starting === null) {
            pageChanged("liveScoring export");
        }
        if (!reads.played && !(starting && firstKickoff(nflSchedule))) {
            const games = gameStates(nflSchedule, NO_STATS);
            // a rounds league's playoff pairings aren't games (rankedRound), so only its schedule's
            const pairs = previewPairs(schedule, settings.playoffs.rounds.length ? null : lineup && lineup.scoring, week);
            if (pairs === null) {
                pageChanged("liveScoring export");
            }
            const matchups = pairs || [];
            const cards = matchups.map((matchup) => ({
                mine: asArray(matchup.franchise).some((team) => team.id === viewer),
                teams: asArray(matchup.franchise).slice().sort((x, y) => Number(x.isHome) - Number(y.isHome)).map((team) => ({
                    id: team.id, score: 0, started: false, done: false, projected: null, chance: null, playing: 0, toPlay: 0, minutes: 0, starters: [], bench: []
                }))
            })).sort((x, y) => Number(y.mine) - Number(x.mine));
            return {cards, names, state: {text: firstKickoff(nflSchedule), live: false}, games, preview: true};
        }
        // the next week's games are all ahead of it: no stats yet, as the current week's before kickoff
        const weekStats = reads.next ? NO_STATS : stats;
        const games = gameStates(nflSchedule, weekStats || NO_STATS);
        const anyLeft = !weekStats || !weekStats.updated || asArray(nflSchedule && nflSchedule.matchup).some((game) => games.of(asArray(game.team)[0] && asArray(game.team)[0].id).state !== "over");
        const projections = anyLeft ? projected : null;
        const ir = new Map(asArray(rosters && rosters.franchise).map((team) => [team.id, asArray(team.player).filter((player) => player.status === "INJURED_RESERVE").map((player) => player.id)]));
        const cards = scoreCards({live: lineup.scoring, players, stats: weekStats, games, rules, projections, week, viewer, irOf: (id) => ir.get(id) || [], order: limits && Object.keys(limits.limits).length ? Object.keys(limits.limits) : undefined});
        const round = await rankedRound(week, cards, names);
        // a ranked round's pairings only say who's in: no win chance or leader on them
        const shownCards = round ? cards.map((card) => ({...card, ranked: true})) : cards;
        // the next week's state is its first kickoff's date, as its preview's, so it isn't taken for this week's
        const shownState = reads.next ? {text: firstKickoff(nflSchedule), live: false} : weekState(cards, games, weekday);
        // what the projections are worked out again from once the backups are read (this week's only)
        const inputs = {stats: weekStats, games, projections, rules, week};
        return {cards: shownCards, round, names, games, limits, state: shownState, noFeed: !weekStats, inputs, statuses: injuryStatuses(injuries), kickoffs: kickoffsOf(nflSchedule)};
    };

    const loadWeek = (week, options) => {
        const readAt = Date.now();
        return readWeek(week, options).then((shown) => ({...shown, week, readAt}));
    };

    // a ranked playoff round's card (league-model.js roundCard), its earlier weeks and the seeds read only
    // in such a week; null otherwise, or when they can't be read, the pairings showing as they are
    const rankedRound = async (week, cards, names) => {
        if (!settings.playoffs.rounds.length) {
            return null;
        }
        const league = await data.league().catch(() => null);
        const weeks = league && seasonWeeks(league);
        const where = roundOf(week, {rounds: settings.playoffs.rounds, weeks});
        if (!where || where.round.headToHead) {
            return null;
        }
        const [ytd, standing] = await Promise.all([exp("weeklyResults", {W: "YTD"}, {optional: true}), exp("leagueStandings", {}, {optional: true})]);
        if (!ytd) {
            return null;
        }
        const picture = standing ? playoffPicture(standings(standing, league, names, allPlayRecords(ytd, data.lastRegular))) : null;
        const seeds = new Map((picture ? picture.seeds : []).map((seed) => [seed.team.id, seed.seed]));
        return roundCard(cards, {week, weeks, ytd, seeds});
    };

    // a card with its teams' backups, once read; asked for when not, the cards drawn again once a read
    // changes them. An open card reads both teams; a closed one only a team starting a player listed as
    // Out, whose backup counts in its projections (this week's; a ranked round's card has none of its
    // own). Until that's read the projections and win chance are held back, rather than change once shown
    const backed = new WeakMap();
    const withBackups = (card, shown, isOpen) => {
        const counts = !card.ranked && state.week === currentWeek;
        const needs = (team) => counts && team.starters.some((line) => isOut(line, shown.statuses));
        const reading = card.teams.filter((team) => isOpen || needs(team));
        if (!reading.length) {
            return card;
        }
        reading.forEach((team) => askBackups(team, state.week));
        const marks = new Map(card.teams.map((team) => [team.id, backupMarks(team, pairs.get(`${state.week}|${team.id}`) || [])]));
        const swaps = new Map(card.teams.filter(needs).map((team) => [team.id, comingSwaps(team, marks.get(team.id), shown.statuses, shown.limits, shown.kickoffs)])
            .filter(([, found]) => found.size));
        const held = reading.some((team) => needs(team) && !pairs.has(`${state.week}|${team.id}`) && !failed.has(`${state.week}|${team.id}`));
        // the simulation runs once for the same swaps, not at each draw
        const key = JSON.stringify([...swaps].map(([id, found]) => [id, ...found]));
        let counted = backed.get(card);
        if (swaps.size && !(counted && counted.key === key)) {
            counted = {key, card: cardWithBackups(card, swaps, shown.inputs)};
            backed.set(card, counted);
        }
        const from = swaps.size ? counted.card : card;
        return {...from, held, teams: from.teams.map((team) => {
            const own = marks.get(team.id);
            const mark = (line) => (own.has(line.id) ? {...line, ...own.get(line.id)} : line);
            return {...team, held, starters: team.starters.map(held ? (line) => ({...mark(line), projected: null}) : mark), bench: team.bench.map(mark)};
        })};
    };
    // whether a week's read may draw it again: its own cards are on screen, not another week's, nor
    // placeholders or Retry
    const redraws = (week) => state.week === week && !state.season && Boolean(lastShown) && lastShown.week === week && drawnWeek();
    const askBackups = (team, week) => {
        const key = `${week}|${team.id}`;
        if (!(Date.now() - (failed.get(key) || 0) < LINEUP_POLL)) {
            pairsOf(week, team.id, team.starters.concat(team.bench)).then((found) => {
                failed.delete(key);
                if (JSON.stringify(found) !== JSON.stringify(pairs.get(key))) {
                    pairs.set(key, found);
                    if (redraws(week)) {
                        draw(lastShown);
                    }
                }
            }, (error) => {
                const first = !failed.has(key) && !pairs.has(key);
                failed.set(key, Date.now());
                console.warn("[fuad] couldn't read the backups:", error);
                // what waited for them shows without them
                if (first && redraws(week)) {
                    draw(lastShown);
                }
            });
        }
    };

    // what the cards' clicks act on: the week drawn and the cards open in it
    let drawn = null;
    // when what's drawn was asked for, which a write since outdates (store.js); not when it was drawn,
    // as Best draws the same again
    let drawnAt = 0;
    const draw = (shown) => {
        lastShown = shown;
        drawnAt = shown.readAt || Date.now();
        const best = state.best && canBest(shown);
        const open = state.open || new Set(shown.preview ? [] : shown.cards.flatMap((card, i) => (card.mine ? [i] : [])));
        // backups only for a week up to the current one, the next having no deadline passed
        const cards = best ? shown.cards.map((card) => bestCard(card, shown.limits))
            : pairsOf && !shown.preview && state.week <= currentWeek ? shown.cards.map((card, i) => withBackups(card, shown, open.has(i)))
                : shown.cards;
        drawn = {shown, open};
        body.innerHTML = (shown.noFeed ? '<p class="fuad-muted fuad-empty">MFL’s live stats couldn’t be read, so points are MFL’s, with no game clocks, stats or win chances.</p>' : "")
            + cardsMarkup(cards, {names: shown.names, viewer, open, bench: state.bench, preview: Boolean(shown.preview), best, round: shown.round || null});
    };

    // a card's head opens it, its button its bench; a player opens MFL's player page
    const onCard = {
        ".fuad-card-head": (index) => {
            const {shown, open} = drawn;
            // with two columns one game opens at a time and moves to the top; in one the others stay
            // open and an opened one stays put, so nothing above a tapped game moves
            if (twoColumns.matches) {
                state.open = new Set(open.has(index) ? [] : [index]);
            } else {
                state.open = new Set(open);
                state.open[open.has(index) ? "delete" : "add"](index);
            }
            draw(shown);
        },
        "[data-bench]": (index) => {
            state.bench[state.bench.has(index) ? "delete" : "add"](index);
            draw(drawn.shown);
        }
    };
    body.addEventListener("click", (event) => {
        const player = event.target.closest("[data-player]");
        if (player && body.contains(player)) {
            // MFL's own popup, should v2's frame (which installs v2's) not have drawn
            if (typeof window.fuadOpenPlayer === "function") {
                window.fuadOpenPlayer(player.dataset.player, {opener: player});
            } else if (typeof window.launch_player_modal === "function") {
                window.launch_player_modal(context.leagueId, player.dataset.player);
            }
            return;
        }
        for (const [selector, act] of Object.entries(onCard)) {
            const button = event.target.closest(selector);
            if (button && body.contains(button) && drawn) {
                const index = Number(button.closest(".fuad-card").dataset.card);
                act(index);
                // the button drawn again in its place keeps the focus
                const again = body.querySelector(`[data-card="${index}"] ${selector}`);
                if (again) {
                    again.focus();
                }
                return;
            }
        }
    });

    const label = (shown) => {
        mount.querySelector(".fuad-weekpicker .fuad-week-name").textContent = `Week ${state.week}`;
        const stateLine = mount.querySelector(".fuad-weekpicker .fuad-week-state");
        stateLine.textContent = shown ? shown.state.text : "";
        stateLine.classList.toggle("fuad-live", Boolean(shown && shown.state.live));
        picker.querySelector('[data-step="-1"]').disabled = state.week <= 1;
        if (bestButton) {
            bestButton.disabled = !canBest(shown);
            bestButton.setAttribute("aria-pressed", String(state.best && canBest(shown)));
        }
        picker.querySelector('[data-step="1"]').disabled = state.week >= weeks.last;
    };

    const showing = () => data.showing() && !state.season;

    // while games are on, the feed again every 40 s; before the next kickoff, a wake-up for it
    const schedule = (shown) => {
        clearTimeout(timer);
        timer = null;
        if (!shown || shown.preview || state.week !== currentWeek) {
            return;
        }
        const next = shown.cards.flatMap((card) => card.teams.flatMap((team) => team.starters.concat(team.bench)))
            .filter((line) => line.game.state === "scheduled" && line.game.kickoff).map((line) => line.game.kickoff * 1000);
        const wait = shown.games.any ? LIVE_POLL : next.length ? Math.max(LIVE_POLL, Math.min(...next) - Date.now()) : null;
        if (wait !== null && wait < 12 * 60 * MINUTE) {
            timer = setTimeout(() => {
                if (!showing() || document.hidden) {
                    schedule(shown);
                    return;
                }
                loadWeek(state.week).then((fresh) => {
                    if (state.week === currentWeek && !state.season) {
                        label(fresh);
                        draw(fresh);
                    }
                    schedule(fresh);
                }, (error) => {
                    console.warn("[fuad] couldn't refresh scores:", error);
                    schedule(shown);
                });
            }, wait);
        }
    };

    // the panel pattern (ui/panel.js) for a week: placeholders, then the cards, or Retry. `before`:
    // cards drawn before a write, shown again if MFL doesn't answer, rather than nothing
    const showWeek = (before = null) => {
        clearTimeout(timer);
        timer = null;
        label(null);
        const week = state.week;
        data.renewInjuries(week);
        body.setAttribute("aria-busy", "true");
        body.innerHTML = `<div class="fuad-panel">${placeholders(6)}</div>`;
        // a read cut off is tried once more before Retry (ui/panel.js retryCutOff)
        retryCutOff(() => loadWeek(week), {what: "scores", still: () => week === state.week && !state.season}).then((shown) => {
            if (week !== state.week || state.season) {
                return;
            }
            body.removeAttribute("aria-busy");
            label(shown);
            draw(shown);
            schedule(shown);
        }, (error) => {
            if (week !== state.week || state.season) {
                console.warn("[fuad] couldn't load scores for a week left:", error);
                return;
            }
            if (before) {
                console.warn("[fuad] couldn't refresh scores:", error);
                body.removeAttribute("aria-busy");
                label(before);
                draw(before);
                schedule(before);
                return;
            }
            console.error("[fuad] couldn't load scores:", error);
            body.removeAttribute("aria-busy");
            body.innerHTML = `<div class="fuad-panel">${failedMarkup("scores", error, basic)}</div>`;
            armRetry(body.querySelector("button"), error, () => showWeek());
        });
    };

    // the season's panel, loaded again when Scores is shown again
    const seasonRuns = [];
    const showSeason = async () => {
        seasonRuns.length = 0;
        clearTimeout(timer);
        // a week still loading is dropped, and its placeholders with it; the season's panel says its own
        body.removeAttribute("aria-busy");
        const panelMount = document.createElement("div");
        body.replaceChildren(panelMount);
        drawPanel(panelMount, {
            what: "your season",
            rows: 8,
            basic,
            refreshes: seasonRuns,
            load: async () => {
                const [schedule, names, standing] = await Promise.all([data.schedule(), namesFor(), exp("leagueStandings", {}, {optional: true})]);
                let liveResult = "";
                try {
                    const shown = await loadWeek(weeks.first);
                    const card = shown.cards.find((entry) => entry.mine);
                    if (card && card.teams.every((team) => team.started) && shown.games.any) {
                        const [mine, other] = card.teams[0].id === viewer ? card.teams : [card.teams[1], card.teams[0]];
                        liveResult = `Live ${figure(mine.score, 1)}–${figure(other.score, 1)}`;
                    }
                } catch (error) {
                    // the season's results don't need this week's
                }
                const settings = await data.league();
                const rows = standings(standing, settings, names).flatMap((division) => division.rows.map((row) => ({...row, divisionName: division.name})));
                const me = rows.find((row) => row.id === viewer);
                return {
                    rows: teamSeason(schedule, viewer).filter((row) => row.week <= data.lastRegular),
                    names: [...names],
                    live: liveResult,
                    line: me ? `${[me.h2h.w, me.h2h.l, me.h2h.t].every(Number.isFinite) ? `${me.h2h.w}-${me.h2h.l}-${me.h2h.t}` : "—"} · ${me.divisionName} ${ordinal(me.rank)}` : ""
                };
            },
            render: (value, inner) => {
                panelMount.classList.remove("fuad-panel");
                inner.innerHTML = seasonMarkup({lastRegular: data.lastRegular, endWeek: Number(window.endWeek) || DEFAULT_END_WEEK, rows: value.rows, names: new Map(value.names), current: currentWeek, live: value.live, title: `${context.season} season`, line: value.line, teamHref: data.teamHref});
            }
        });
    };

    picker.addEventListener("click", (event) => {
        const step = event.target.closest("[data-step]");
        if (!step || step.disabled) {
            return;
        }
        state.week = Math.min(weeks.last, Math.max(1, state.week + Number(step.dataset.step)));
        keep();
        state.open = null;
        state.bench = new Set();
        showWeek();
    });
    if (bestButton) {
        bestButton.addEventListener("click", () => {
            state.best = !state.best;
            bestButton.setAttribute("aria-pressed", String(state.best));
            keep();
            if (lastShown) {
                draw(lastShown);
            }
        });
    }
    // the week again from MFL, its cards staying up meanwhile
    const drawnWeek = () => body.getAttribute("aria-busy") !== "true" && Boolean(body.querySelector(".fuad-cards, .fuad-empty"));
    const refreshWeek = () => {
        const week = state.week;
        clearTimeout(timer);
        timer = null;
        data.renewInjuries(week);
        return loadWeek(week, {fresh: true}).then((shown) => {
            if (week === state.week && !state.season) {
                label(shown);
                draw(shown);
                schedule(shown);
            }
        }, (error) => {
            console.warn("[fuad] couldn't refresh scores:", error);
            if (week === state.week && !state.season) {
                schedule(lastShown);
            }
        });
    };
    // shown again (ui/back.js): the season, or the current week once drawn, and the next one once a
    // lineup's been saved since; a past week is final, a later one a preview, and a week loading or
    // failed has its own load or Retry
    if (data.refreshes) {
        data.refreshes.push(() => {
            if (state.season) {
                seasonRuns.forEach((run) => run());
            } else if ((state.week === currentWeek || state.week === currentWeek + 1) && drawnWeek()) {
                // cards drawn before a write on this device (a lineup saved) give way to placeholders
                if (beforeWrite(drawnAt, 0)) {
                    showWeek(lastShown);
                } else if (state.week === currentWeek) {
                    refreshWeek();
                }
            }
        });
    }

    const seasonButton = mount.querySelector("[data-season]");
    if (seasonButton) {
        seasonButton.addEventListener("click", () => {
            state.season = !state.season;
            // Season leaves Best off
            state.best = false;
            showBar();
            keep();
            if (state.season) {
                showSeason();
            } else {
                showWeek();
            }
        });
    }
    // the bar as the state has it: the rest of it goes with the week picker in Season
    const showBar = () => {
        if (seasonButton) {
            seasonButton.setAttribute("aria-pressed", String(state.season));
        }
        picker.hidden = state.season;
        if (bestButton) {
            bestButton.hidden = state.season;
            bestButton.setAttribute("aria-pressed", String(state.best));
        }
    };

    // the week, Season and Best, as each way here expects (ui/kept.js): Back finds them as they were
    // left, any other way here starts afresh
    const KEPT = "scores";
    const keep = () => keepHere(KEPT, {week: state.week, season: state.season, best: state.best});
    const fromKept = (kept) => (kept && Number.isInteger(kept.week) && kept.week >= 1 && kept.week <= weeks.last
        ? {week: kept.week, season: Boolean(kept.season && seasonButton), best: Boolean(kept.best && !kept.season)}
        : null);
    const same = (view) => view.week === state.week && view.season === state.season && view.best === state.best;
    const setView = (view) => {
        if (view.week !== state.week) {
            state.open = null;
            state.bench = new Set();
        }
        Object.assign(state, view);
        showBar();
        if (state.season) {
            showSeason();
        } else {
            showWeek();
        }
    };
    // drawn as it shows next (resume), unless it's on screen
    let stale = false;
    // the current week, as first drawn: an open matchup and its bench closed too
    const afresh = () => {
        const fresh = {week: weeks.first, season: false, best: false};
        if (stale || !same(fresh) || state.open !== null || state.bench.size) {
            stale = false;
            state.open = null;
            state.bench = new Set();
            setView(fresh);
        }
        keep();
    };
    onSectionTap("League", () => {
        const fresh = {week: weeks.first, season: false, best: false};
        if (!data.showing()) {
            stale = stale || !same(fresh);
            if (fresh.week !== state.week) {
                state.open = null;
                state.bench = new Set();
            }
            Object.assign(state, fresh);
            return;
        }
        // tapped on Scores itself, which stays in this entry
        afresh();
    });
    // Scores' own tab, tapped on Scores: as its section's link (a tab from another view is a new entry)
    onSectionTap("League/Scores", () => {
        if (data.showing()) {
            afresh();
        }
    });

    const start = fromKept(keptHere(KEPT));
    if (start) {
        setView(start);
    } else {
        showWeek();
    }
    return {
        // back on Scores from another view: as its entry has it (Back), or afresh (a tab, the menu, a link)
        resume: () => {
            const kept = fromKept(keptHere(KEPT));
            if (!kept) {
                afresh();
                return;
            }
            if (stale || !same(kept)) {
                stale = false;
                setView(kept);
            }
            keep();
        }
    };
}
