// League, rebuilt on MFL's home page: Scores, Standings, Power and Winners, each under its own #
// (`#league-standings`) and loaded the first time it shows. Before week 1 the new site has no games,
// so Standings, Power and Winners show last season's final, which MFL keeps on the previous site.

import {asArray, exportSection, exportUrl, fetchExport, httpStatus} from "../lib/mfl.js";
import {armRetry, drawPanel, failedMarkup, pageChanged} from "./panel.js";
import {basicHref} from "./nav.js";
import {lenient} from "./checked.js";
import {cached} from "./store.js";
import {DEFAULT_END_WEEK, lineupPositions, seasonWeeks} from "../lib/rules.js";
import settings from "../lib/settings.js";
import {bracketRounds, playoffsShown, roundsBracket, roundsShown} from "./bracket-model.js";
import {mflFetch, pageFetch} from "./page-fetch.js";
import {beforeWeek1, laterSeason, seasonFacts} from "./context.js";
import {playerList} from "./player-list.js";
import {readProjections, readRules} from "./live-scoring.js";
import {careers, champions} from "./history.js";
import {titles} from "./history-model.js";
import {
    allPlayRecords, bracketCount, byRounds, placeBrackets, placesByRounds, playoffPicture, playoffPlaces, positionPoints, readPowerPage, standings, winnings
} from "./league-model.js";
import {bracketMarkup, championsMarkup, pictureMarkup, positionsMarkup, powerMarkup, standingsMarkup, winnersMarkup} from "./league-view.js";
import {drawScores} from "./scores.js";
import {onBack} from "./back.js";
import {feedText, weekInjuries, withoutRuledOut} from "./projections.js";
import {teamValueLoads} from "./team-values.js";
import {dynastyRanking, seasonLeft} from "./dynasty-model.js";
import {dynastyCredit} from "./nfl-values-view.js";
import {valueText} from "./format.js";
import {valuesShown} from "./nfl-values.js";

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

export const VIEWS = ["scores", "standings", "power", "winners"];

const viewOf = (hash) => VIEWS.find((view) => hash === `#league-${view}`) || null;

function playersMap(players) {
    return new Map(asArray(players && players.player).map((player) => {
        const [last, first] = String(player.name).split(",").map((part) => part.trim());
        return [player.id, {name: first ? `${first} ${last}` : last, sortName: player.name, position: player.position, team: player.team}];
    }));
}

function namesOf(league) {
    const names = new Map(Object.values(window.franchiseDatabase || {}).filter((team) => team.id && team.id !== "0000").map((team) => [team.id, team.name]));
    // a name MFL left out (null: checked.js lenient) keeps the page's
    for (const team of asArray(league && league.franchises && league.franchises.franchise).filter((each) => each.name !== null)) {
        names.set(team.id, team.name);
    }
    return names;
}

// ---- The section ----

function wireToggles(root) {
    root.addEventListener("click", (event) => {
        const row = event.target.closest(".fuad-power-row");
        if (row) {
            const open = row.getAttribute("aria-expanded") !== "true";
            row.setAttribute("aria-expanded", String(open));
            row.closest("li").classList.toggle("fuad-open", open);
            document.getElementById(row.getAttribute("aria-controls")).hidden = !open;
        }
        const collapse = event.target.closest(".fuad-collapse");
        if (collapse) {
            const open = collapse.getAttribute("aria-expanded") !== "true";
            collapse.setAttribute("aria-expanded", String(open));
            collapse.textContent = open ? "Hide" : "Show";
            document.getElementById(collapse.getAttribute("aria-controls")).hidden = !open;
        }
    });
}

// `league()` is the page's one league load (app.js), shared with Home
export function drawLeague({context, franchiseId, teamHref, league: pageLeague}) {
    const viewer = franchiseId && franchiseId !== "0000" ? franchiseId : null;
    const host = window.location.origin;
    const season = context.season;

    // one request per export per page (page-fetch.js); `fresh` asks MFL again. Each is held to
    // lib/shapes.js as a display panel's (checked.js lenient). `unknown`: done without however it
    // fails, as Teams' values do without MFL's picks (team-values.js).
    const exp = (type, params = {}, {base = host, optional = false, unknown = false, fresh = false, year = season, check = lenient} = {}) => {
        const leagueParams = base === host ? {L: context.leagueId, ...params} : params;
        const request = fetchExport(exportUrl(base, year, type, leagueParams), exportSection(type, params), {fetchImpl: fresh ? mflFetch : pageFetch, init: {cache: "no-store"}, check: check || undefined});
        // one MFL has changed isn't gone without, which would read as none (Winners' pot "not in
        // MFL's accounting yet"): its panel fails
        return optional || unknown ? request.catch((error) => {
            if (error && error.changed && !unknown) {
                throw error;
            }
            console.warn(`[fuad] couldn't load ${type}:`, error);
            return null;
        }) : request;
    };
    // MFL's live feeds (stats, projections), read as its live scoring page reads them
    const feed = async (name) => {
        const response = await mflFetch(`${host}/fflnetdynamic${season}/${name}?RANDOM=${Date.now()}`, {cache: "no-store"});
        if (!response.ok) {
            throw Object.assign(new Error(`${name} returned ${httpStatus(response)}`), {status: response.status});
        }
        return response.text();
    };
    // what's built from MFL's answers is built anew when a view is shown again (ui/back.js): `lasting`
    // for what holds all season
    const renewed = [];
    const once = (load, {lasting = false} = {}) => {
        let value = null;
        if (!lasting) {
            renewed.push(() => {
                value = null;
            });
        }
        return () => {
            if (!value) {
                value = load().catch((error) => {
                    value = null;
                    throw error;
                });
            }
            return value;
        };
    };

    // before week 1's kickoff the new site has no games: last season's final stands in. MFL's page
    // says so once a week is done; otherwise week 1's kickoff, and if that can't be had, in season.
    const beforeSeason = once(() => beforeWeek1(season), {lasting: true});
    const players = once(async () => playersMap(await playerList(season)), {lasting: true});
    const rules = once(async () => readRules(await cached(`fuad.rules.${season}`, DAY, () => exp("rules"))), {lasting: true});
    // the week's injury report, read again when Scores is shown again or goes to a week
    // (`renewInjuries`), as a starter can be ruled out meanwhile; one that can't be read then leaves the last
    const reports = new Map();
    const injuries = (week) => {
        if (!reports.has(week)) {
            reports.set(week, weekInjuries(context, week));
        }
        return reports.get(week);
    };
    const renewInjuries = (week) => {
        const last = reports.get(week);
        if (last) {
            reports.set(week, weekInjuries(context, week).then((report) => report || last));
        }
    };
    // the projections feed, read once a page, as MFL's page reads it
    const projected = new Map();
    const feedOf = (week) => {
        if (!projected.has(week)) {
            projected.set(week, feedText(context, week).then((text) => {
                const read = readProjections(text);
                if (!read) {
                    pageChanged("projections feed");
                    throw new Error("MFL's projections feed has changed");
                }
                return read;
            }).catch((error) => {
                projected.delete(week);
                throw error;
            }));
        }
        return projected.get(week);
    };
    // a player the injury report has ruled out projects 0, as everywhere in v2 (ui/projections.js)
    const projections = async (week) => {
        const [read, report] = await Promise.all([feedOf(week), injuries(week)]);
        return withoutRuledOut(new Map(read), report);
    };
    const leagueOf = (year) => exp("league", {}, {year});
    const namesFor = (year = season) => leagueOf(year).catch(() => null).then(namesOf);
    // the season shown in Standings, Power and Winners: this one, or last one's final before week 1
    const shownSeason = () => beforeSeason().then((before) => (before ? season - 1 : season));
    // whether this season is over: its championship week ended (as the header's "Season over") and
    // MFL's scores final through it, so its places stand. One whose end can't be read is going on,
    // for this drawing: a read that failed is tried again the next.
    const seasonOver = async () => {
        const facts = await seasonFacts(context).catch(() => null);
        if (!(facts && facts.seasonEnd && Date.now() >= facts.seasonEnd)) {
            return false;
        }
        const weeks = seasonWeeks(await leagueOf(season).catch(() => null));
        return Boolean(weeks) && Number(window.completedWeek) >= weeks.championship;
    };
    // the year a view names: only last season's, before week 1, as the site is the season's own
    const shown = async () => {
        const year = await shownSeason();
        return {year, final: year !== season ? String(year) : "", over: year !== season || await seasonOver()};
    };
    // the league model with every team's contracts and cap (lib/league.js), from the page's own load,
    // and the values and picks Teams has (team-values.js), for Power's dynasty value
    const leagueModel = once(async () => {
        const built = await pageLeague();
        const settings = built.raw.league;
        return {built, settings, names: namesOf(settings)};
    });
    const {valuesAndPicks} = teamValueLoads({season, franchiseId, exp, once, league: leagueModel, beforeSeason});
    // MFL's page a view replaces, for its "Couldn't load" (nav.js basicHref)
    const basic = (view, year = season) => basicHref(`League/${view}`, {base: `${host}/${year}`, leagueId: context.leagueId});

    const root = document.createElement("main");
    root.id = "fuad-league";
    root.innerHTML = VIEWS.map((view) => `<div class="fuad-league-view" data-view="${view}" hidden></div>`).join("");
    (document.querySelector(".pagebody") || document.body).prepend(root);
    wireToggles(root);

    const drawn = new Map();
    let visible = null;
    const views = {
        scores: async (mount, refreshes) => {
            const schedule = once(() => exp("schedule"));
            const [before, lastScheduled] = await Promise.all([beforeSeason(), schedule().then((found) => Math.max(0, ...asArray(found && found.weeklySchedule)
                .filter((week) => asArray(week.matchup).length).map((week) => Number(week.week))), () => 0)]);
            return drawScores(mount, {
                context, viewer, exp, feed, before, lastScheduled, teamHref, lastRegular: Number(window.standingsEndWeek) || 14, basic: basic("Scores"),
                names: () => namesFor(), players, rules, projections, injuries, renewInjuries, schedule, league: () => leagueOf(season), refreshes,
                showing: () => document.documentElement.classList.contains("fuad-league-on") && viewOf(window.location.hash) === "scores"
            });
        },
        standings: async (mount, refreshes) => {
            const {year, final, over} = await shown();
            mount.innerHTML = '<div class="fuad-division-panels"></div><div class="fuad-picture-panel"></div>';
            const lastRegularOf = (league) => Number(league.lastRegularSeasonWeek) || 14;
            const load = async () => {
                const [settings, standing, ytd] = await Promise.all([leagueOf(year), exp("leagueStandings", {}, {year}), exp("weeklyResults", {W: "YTD"}, {year, optional: true})]);
                const lastRegular = lastRegularOf(settings);
                const divisions = standings(standing, settings, namesOf(settings), ytd ? allPlayRecords(ytd, lastRegular) : null);
                const inPlayoffs = playoffsShown({over, completedWeek: window.completedWeek, currentWeek: window.liveScoringWeek, lastRegular});
                return {divisions, picture: playoffPicture(divisions), inPlayoffs, league: settings, ytd};
            };
            // the playoffs as they stand (bracket-model.js): a rounds league's from the weekly results,
            // any other's from MFL's brackets; null without either, the seeds showing in their place
            const bracket = async ({picture, league, ytd}) => {
                const seeds = new Map((picture ? picture.seeds : []).map((seed) => [seed.seed, seed.team.id]));
                const currentWeek = over ? Infinity : Number(window.liveScoringWeek) || Infinity;
                const completedWeek = over ? Infinity : Number(window.completedWeek) || 0;
                if (settings.playoffs.rounds.length) {
                    const weeks = seasonWeeks(league);
                    const rounds = roundsShown(ytd && roundsBracket(ytd, {rounds: settings.playoffs.rounds, weeks, seeds, completedWeek, currentWeek}),
                        {currentWeek, playoffsStart: weeks ? weeks.playoffsStart : Infinity});
                    return rounds ? {rounds, ranked: true} : null;
                }
                const list = asArray((await exp("playoffBrackets", {}, {year, optional: true}) || {}).playoffBracket);
                if (!list.length) {
                    return null;
                }
                const brackets = await Promise.all(placeBrackets(list).filter(Boolean).map((entry) => exp("playoffBracket", {BRACKET_ID: entry.id}, {year, optional: true})));
                const rounds = bracketRounds(brackets, {seeds, completedWeek, currentWeek});
                return rounds ? {rounds} : null;
            };
            const shared = once(load);
            drawPanel(mount.firstElementChild, {
                what: "standings", key: `fuad.league.standings.${year}`, maxAge: 2 * MINUTE, rows: 10, load: shared, basic: basic("Standings", year), refreshes,
                render: (value, body) => {
                    mount.firstElementChild.classList.remove("fuad-panel");
                    body.innerHTML = standingsMarkup(value.divisions, {viewer, final, teamHref});
                }
            });
            drawPanel(mount.lastElementChild, {
                what: "the playoff picture", key: `fuad.league.playoffs.${year}`, maxAge: 2 * MINUTE, rows: 6, basic: basic("Standings", year), refreshes,
                // in the playoffs, the bracket; seeds that go by a record not known (a score MFL left
                // out) aren't drawn
                load: () => shared().then(async (value) => {
                    const drawn = value.inPlayoffs ? await bracket(value) : null;
                    if (!drawn && !value.picture) {
                        throw new Error("a record the seeds go by isn't known");
                    }
                    return {picture: value.picture, inPlayoffs: value.inPlayoffs, bracket: drawn, names: [...namesOf(value.league)]};
                }),
                render: (value, body) => {
                    mount.lastElementChild.classList.remove("fuad-panel");
                    if (value.bracket) {
                        body.innerHTML = bracketMarkup(value.bracket, {viewer, names: new Map(value.names), title: final ? `${final} playoffs` : "Playoffs", teamHref});
                        return;
                    }
                    const title = final ? `${final} playoff seeds` : value.inPlayoffs ? "Playoff seeds" : "Playoff picture";
                    body.innerHTML = pictureMarkup(value.picture, {viewer, title, showHunt: !value.inPlayoffs, teamHref});
                }
            });
        },
        power: async (mount, refreshes) => {
            const year = await shownSeason();
            const final = year !== season ? String(year) : "";
            mount.innerHTML = '<div class="fuad-power-panel"></div><div class="fuad-positions-panel"></div><div class="fuad-dynasty-panel"></div>';
            const [, positionsMount, dynastyMount] = mount.children;
            drawPanel(mount.firstElementChild, {
                what: "power rankings", key: `fuad.league.power.${year}`, maxAge: 10 * MINUTE, rows: 10, basic: basic("Power", year), refreshes,
                load: async () => {
                    const response = await pageFetch(`${host}/${year}/options?L=${context.leagueId}&O=101`, {credentials: "include"});
                    if (!response.ok) {
                        throw Object.assign(new Error(httpStatus(response)), {status: response.status});
                    }
                    const teams = readPowerPage(await response.text());
                    if (!teams) {
                        pageChanged("Power Rank page");
                        throw new Error("MFL's Power Rank page has changed");
                    }
                    return teams;
                },
                render: (teams, body) => {
                    mount.firstElementChild.classList.remove("fuad-panel");
                    body.innerHTML = powerMarkup(teams, {viewer, final, teamHref});
                }
            });
            drawPanel(positionsMount, {
                what: "starter points by position", key: `fuad.league.positions.${year}`, maxAge: 10 * MINUTE, rows: 10, basic: basic("Power", year), refreshes,
                load: async () => {
                    const [ytd, settings, known] = await Promise.all([exp("weeklyResults", {W: "YTD"}, {year}), leagueOf(year), players()]);
                    const positions = new Map([...known].map(([id, player]) => [id, player.position]));
                    return positionPoints(ytd, positions, namesOf(settings), lineupPositions(settings));
                },
                render: (rows, body) => {
                    positionsMount.classList.remove("fuad-panel");
                    body.innerHTML = positionsMarkup(rows, {viewer, teamHref});
                }
            });
            // this season's rosters, whichever season the panels above show (dynasty-model.js); not
            // drawn without values (a league without them, or a file that can't be had, logged); MFL's
            // picks not read fail it, so the last copy stays rather than none.
            // Kept an hour: it asks for the whole league and MFL's picks, and between the values'
            // daily run and the week's results only another team's move changes it (this device's
            // own moves outdate it at once)
            drawPanel(dynastyMount, {
                what: "dynasty values", key: `fuad.league.dynasty.${season}`, maxAge: 60 * MINUTE, rows: 10, basic: basic("Power"), refreshes,
                load: async () => {
                    if (!valuesShown()) {
                        return null;
                    }
                    const [{built, settings, names}, before] = await Promise.all([leagueModel(), beforeSeason()]);
                    const franchises = [...built.franchises.values()];
                    const found = await valuesAndPicks({teamIds: franchises.map((team) => team.franchiseId), seasons: 1, bySlot: false});
                    if (!found) {
                        return null;
                    }
                    const share = laterSeason(settings, season) ? 0
                        : seasonLeft({before, completedWeek: Number(window.completedWeek) || 0, lastRegular: Number(settings.lastRegularSeasonWeek) || 14});
                    const players = built.rosteredPlayers.map((player) => ({
                        id: player.playerId, team: player.franchise.franchiseId, position: player.nflPosition, years: player.years, lengthDue: Boolean(player.lengthDue), salary: player.salary
                    }));
                    const teams = franchises.map((team) => ({id: team.franchiseId, name: names.get(team.franchiseId) || team.teamName, capUsed: team.capTotal}));
                    return {asked: found.values.asked, rows: dynastyRanking(found.values, {players, teams, held: found.held, positions: lineupPositions(settings), share})};
                },
                render: (value, body) => {
                    dynastyMount.classList.remove("fuad-panel");
                    dynastyMount.hidden = !value;
                    body.innerHTML = value ? positionsMarkup(value.rows, {
                        viewer, teamHref, heading: "Dynasty value by position", body: "fuad-dynasty-body", text: valueText, credit: dynastyCredit(value)
                    }) : "";
                }
            });
        },
        winners: async (mount, refreshes) => {
            const {year, final, over} = await shown();
            mount.innerHTML = '<div class="fuad-winners-panel"></div><div class="fuad-champions-panel"></div>';
            const championsMount = mount.lastElementChild;
            drawPanel(championsMount, {
                what: "the champions", rows: 6, refreshes,
                load: async () => {
                    const list = await champions(context);
                    // highlighting the viewer's titles is a nicety: without the careers, none
                    const career = viewer ? await careers(context).catch(() => null) : null;
                    return {list, mine: (viewer && titles(list, career)[viewer]) || []};
                },
                render: ({list, mine}, body) => {
                    championsMount.classList.remove("fuad-panel");
                    body.innerHTML = championsMarkup(list, mine);
                }
            });
            const winnersMount = mount.firstElementChild;
            drawPanel(winnersMount, {
                what: "winnings", key: `fuad.league.winners.${year}`, maxAge: 10 * MINUTE, rows: 10, refreshes,
                load: async () => {
                    const [settings, accounting, ytd, standing, brackets] = await Promise.all([
                        leagueOf(year), exp("accounting", {}, {year, optional: true}), exp("weeklyResults", {W: "YTD"}, {year}),
                        exp("leagueStandings", {}, {year}), exp("playoffBrackets", {}, {year, optional: true})
                    ]);
                    const lastRegular = Number(settings.lastRegularSeasonWeek) || 14;
                    const lastWeek = Number(settings.endWeek) || DEFAULT_END_WEEK;
                    const names = namesOf(settings);
                    const divisions = standings(standing, settings, names, allPlayRecords(ytd, lastRegular));
                    const rows = divisions.flatMap((division) => division.rows);
                    // each division's first, as Standings has them
                    const leaders = divisions.map((division) => division.rows[0].id);
                    if (byRounds()) {
                        // a past season's weeks are all done
                        const {places, note} = placesByRounds(ytd, settings, divisions, over ? Infinity : Number(window.completedWeek) || 0);
                        return winnings({accounting, weeklyResults: ytd, standingRows: rows, lastRegularWeek: lastRegular, places, placesNote: note, names, divisionWinners: leaders});
                    }
                    // the places count once the last week has results
                    let places = null;
                    const played = asArray(ytd && ytd.weeklyResults).some((week) => Number(week.week) === lastWeek
                        && asArray(week.matchup).some((matchup) => asArray(matchup.franchise).some((team) => team.score !== undefined && team.score !== "")));
                    const list = asArray(brackets && brackets.playoffBracket);
                    if (played && list.length >= bracketCount()) {
                        const results = await Promise.all(placeBrackets(list).map((bracket) => exp("playoffBracket", {BRACKET_ID: bracket.id}, {year, optional: true})));
                        places = results.every(Boolean) ? playoffPlaces(results) : null;
                    }
                    return winnings({accounting, weeklyResults: ytd, standingRows: rows, lastRegularWeek: lastRegular, places, names, divisionWinners: leaders});
                },
                render: (result, body) => {
                    winnersMount.classList.remove("fuad-panel");
                    body.innerHTML = winnersMarkup(result, {viewer, final, over, teamHref, accountingHref: `${host}/${year}/accounting_report?L=${encodeURIComponent(context.leagueId)}`});
                }
            });
        }
    };

    // each view, shown again (ui/back.js), loads its panels again: `refreshes`, its latest drawing's
    const latest = new Map();
    const shownAgain = (view, refreshes) => {
        if (!latest.has(view)) {
            onBack({
                showing: () => document.documentElement.classList.contains("fuad-league-on") && viewOf(window.location.hash) === view,
                section: "League",
                // after what show() does on the view's drawing (Scores' resume), which may load it itself
                refresh: () => {
                    // the page's league load too, which the dynasty value is built from (Rosters' does the same)
                    if (pageLeague && pageLeague.renew) {
                        pageLeague.renew();
                    }
                    renewed.forEach((renew) => renew());
                    Promise.resolve(drawn.get(view)).then(() => latest.get(view).forEach((run) => run()));
                }
            });
        }
        latest.set(view, refreshes);
    };

    const show = () => {
        const on = document.documentElement.classList.contains("fuad-league-on");
        const view = on ? viewOf(window.location.hash) : null;
        // the page's other classes change too (a dialog opening): only a change of view counts
        if (view === visible) {
            return;
        }
        visible = view;
        root.querySelectorAll(".fuad-league-view").forEach((mount) => {
            mount.hidden = mount.dataset.view !== view;
        });
        if (!view) {
            return;
        }
        if (!drawn.has(view)) {
            const mount = root.querySelector(`[data-view="${view}"]`);
            const refreshes = [];
            shownAgain(view, refreshes);
            drawn.set(view, Promise.resolve().then(() => views[view](mount, refreshes)).catch((error) => {
                console.error(`[fuad] couldn't draw League's ${view}:`, error);
                drawn.delete(view);
                mount.innerHTML = `<div class="fuad-panel">${failedMarkup("this page", error, basic(view[0].toUpperCase() + view.slice(1)))}</div>`;
                armRetry(mount.querySelector("button"), error, () => {
                    visible = null;
                    show();
                });
            }));
        } else if (view === "scores") {
            drawn.get(view).then((scores) => scores && scores.resume());
        }
    };
    window.addEventListener("hashchange", show);
    new MutationObserver(show).observe(document.documentElement, {attributes: true, attributeFilter: ["class"]});
    show();
    return root;
}
