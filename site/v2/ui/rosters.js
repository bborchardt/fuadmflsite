// Rosters, rebuilt on MFL's home page: My team, Teams (and each team's page under it), Players and
// Draft, each under its own # (`#rosters-teams/0004` for one team) and loaded the first time it shows.
// Names open the player popup with its Rosters actions (popup.js).

import {keepHere, keptHere, onSectionTap} from "./kept.js";
import {onBack} from "./back.js";
import {leagueRules, listProjection, weekFeed} from "./projections.js";
import {API_BASE, asArray, exportSection, exportUrl, fetchExport, numberOf} from "../lib/mfl.js";
import {atMost, drawPanel} from "./panel.js";
import {beforeWrite, cached, save, saved} from "./store.js";
import {lenient} from "./checked.js";
import {pageFetch} from "./page-fetch.js";
import {lineupPositions} from "../lib/rules.js";
import {beforeWeek1, laterSeason} from "./context.js";
import {basicHref, playerHref, proposalHref, rebuiltFor, sections} from "./nav.js";
import {franchiseView} from "./franchise-salaries.js";
import {careers, champions, series} from "./history.js";
import {watchList, whenPopupClosed} from "./watch.js";
import {
    FIRST_DIRECTION, SEASONS_SHOWN, boardPicksOf, byeWeeks, draftBoard, filterPlayers, pickNumbers, picksOf, playerPool, withStats, withValues, pointsById,
    sortPlayers, teamSheets
} from "./rosters-model.js";
import {NO_WORTH, keptWorth, teamValues, worthKey, worthToKeep} from "./team-values-model.js";
import {teamValueLoads} from "./team-values.js";
import {keptSeasonValues, seasonValues, valuesMissing, valuesShown} from "./nfl-values.js";
import {loadUsage, seasonFigures, statsPosition} from "./nfl-usage.js";
import siteSettings from "../lib/settings.js";
import {downloadLabel, playersCsv, playersFileName} from "./players-file-model.js";
import {draftMarkup, fillOwners, historyMarkup, ownersOf, picksPanels, playerChips, playerLayout, playerRows, playersFrame, teamMarkup, teamsMarkup} from "./rosters-view.js";

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
// the teams' values kept (rosters.js worthKept): shown until a write on this device as a 2-minute
// copy is, for a day at most, as the values change daily
const WORTH_AGE = 2 * MINUTE;
const WORTH_KEPT = DAY;

// Players' table and a desktop's scrollbar, each moved sideways to the other's place: the scroll event
// one sends back a frame later is passed over, as followed it would set the table back to where it was,
// stopping a finger's swipe as it glides on. The headings' copy only follows (fuad.css), its events unread
const echoes = new WeakMap();
function moveTo(part, x) {
    const was = part.scrollLeft;
    part.scrollLeft = x;
    if (part.scrollLeft !== was && !part.matches(".fuad-players-head")) {
        echoes.set(part, part.scrollLeft);
    }
}

export const VIEWS = ["my-team", "teams", "players", "draft"];

// "#rosters-teams/0004" → {view: "teams", team: "0004"}
function routeOf(hash) {
    const match = String(hash).match(/^#rosters-([a-z-]+?)(?:\/(\d{4}))?$/);
    return match && VIEWS.includes(match[1]) ? {view: match[1], team: match[2] || null} : null;
}

// ---- The section ----

// a toggle (a round, a tag's tile, the rookie scale) and what it opens, its word saying which
// a file the page made, saved as a download: on an iPhone, Safari asks first and keeps it in Files
function saveFile(name, text) {
    const url = URL.createObjectURL(new Blob([text], {type: "text/csv;charset=utf-8"}));
    const link = Object.assign(document.createElement("a"), {href: url, download: name});
    document.body.appendChild(link);
    link.click();
    link.remove();
    // after the browser has started the download, which reads the blob
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function setOpen(toggle, open) {
    toggle.setAttribute("aria-expanded", String(open));
    document.getElementById(toggle.getAttribute("aria-controls")).hidden = !open;
    const word = toggle.querySelector('[aria-hidden="true"]');
    if (word) {
        word.textContent = open ? "Hide" : "Show";
    }
}

// `league()` is the page's one league load (app.js), shared with Home
export function drawRosters({context, franchiseId, dataBase, league: pageLeague}) {
    const viewer = franchiseId && franchiseId !== "0000" ? franchiseId : null;
    const host = window.location.origin;
    const season = context.season;
    const WORTH_KEY = worthKey(season, {guest: !franchiseId});
    const base = `${host}/${season}`;
    const nav = sections({base, leagueId: context.leagueId, franchiseId, rebuilt: rebuiltFor(franchiseId)});
    const moves = nav.find((section) => section.name === "Moves").views;
    const moveHref = (name) => (moves.find((view) => view.name === name) || {}).href || null;
    const actions = {
        drop: (playerId) => playerHref(moveHref("Drop"), playerId),
        // Moves › IR opens with him ticked
        ir: (playerId) => playerHref(moveHref("IR"), playerId),
        // Moves › Add opens with him chosen
        add: (playerId) => playerHref(moveHref("Add"), playerId),
        // Moves › Trades' proposal for the two teams, with the player chosen if one is named
        trade: (teamId, playerId = null) => (viewer ? proposalHref(moveHref("Trades"), {franchiseId: viewer, partner: teamId, then: playerId ? `player-${encodeURIComponent(playerId)}` : ""}) : null)
    };

    // A figure MFL left out of an export shows "—" (ui/checked.js lenient). `optional`: done without
    // when MFL can't give it, but not when it's changed it, which a panel can't read as "none";
    // `unknown`: shown as not known ("—") either way. The contracts and cap come from the page's
    // league load (`league()`), held to lib/shapes.js as Moves' checks are.
    const exp = (type, params = {}, {base: from = host, optional = false, unknown = false, year = season, check = lenient} = {}) => {
        const leagueParams = from === host ? {L: context.leagueId, ...params} : params;
        const request = fetchExport(exportUrl(from, year, type, leagueParams), exportSection(type, params), {fetchImpl: pageFetch, init: {cache: "no-store"}, check: check || undefined});
        const warned = (error) => {
            if (error && error.changed && !unknown) {
                throw error;
            }
            console.warn(`[fuad] couldn't load ${type}:`, error);
            return null;
        };
        return optional || unknown ? request.catch(warned) : request;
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

    // before week 1: MFL's page says so once a week is done; else week 1's kickoff; in season on error
    const beforeSeason = once(() => beforeWeek1(season), {lasting: true});
    // the league model with every team's contracts, cap and penalties (lib/league.js), from the
    // page's own load
    const league = once(async () => {
        const built = await pageLeague();
        const {league: settings, salaryAdjustments, freeAgents} = built.raw;
        const names = new Map(asArray(settings.franchises && settings.franchises.franchise).map((team) => [team.id, team.name]));
        // for a member or the commissioner only, and kept out of what the panels save (fillOwners)
        const owners = franchiseId ? ownersOf(settings) : new Map();
        return {built, settings, salaryAdjustments, freeAgents, names, owners};
    });
    const {futureDraftPicks: futurePicks, order, coming, valuesAndPicks} = teamValueLoads({season, franchiseId, exp, once, league, beforeSeason});
    const extras = once(async () => {
        const [futureDraftPicks, byes, points] = await Promise.all([
            futurePicks(),
            cached(`fuad.byes.${season}`, DAY, () => exp("nflByeWeeks", {}, {base: API_BASE})).catch(() => null),
            // before week 1 the new site has no points: last season's, from its own site
            beforeSeason().then((before) => exp("playerScores", {W: "YTD"}, {unknown: true, year: before ? season - 1 : season}))
        ]);
        return {futureDraftPicks, byes: byeWeeks(byes), points: pointsById(points)};
    });
    const sheets = once(async () => {
        const [{built, salaryAdjustments, names}, {futureDraftPicks, byes, points}, board] = await Promise.all([league(), extras(), coming()]);
        return teamSheets(built, {salaryAdjustments, futureDraftPicks, byes, points, season, names, board});
    });

    // Each team's value by season (team-values-model.js) and the values it's from, or null while there
    // are none to show, asked again by the next drawing then. Kept in the browser apart from the
    // panels' copies (worthKept), as working them out waits on the draft order's reads, which the
    // panels don't.
    let worthLoading = null;
    renewed.push(() => {
        worthLoading = null;
    });
    // the last worked out on this page, and when it was asked for, which a write since outdates
    let worthNow = null;
    const teamWorth = () => {
        const asked = Date.now();
        worthLoading = worthLoading || league().then(async ({built, settings}) => {
            const teamIds = [...built.franchises.values()].map((team) => team.franchiseId);
            const found = await valuesAndPicks({teamIds, seasons: SEASONS_SHOWN});
            if (!found) {
                // none to show at all: the next visit holds no place for them. Values that couldn't
                // be had just now (GitHub down) are asked for again, their place held.
                if (valuesMissing(season, laterSeason(settings, season))) {
                    save(WORTH_KEY, NO_WORTH, WORTH_KEPT, asked);
                }
                return null;
            }
            const players = built.rosteredPlayers.map((player) => ({id: player.playerId, team: player.franchise.franchiseId, years: player.years}));
            const worth = {values: found.values, teams: teamIds.length, byTeam: teamValues(found.values, {players, held: found.held, season, seasons: SEASONS_SHOWN})};
            save(WORTH_KEY, worthToKeep({...worth, renewed: laterSeason(settings, season)}), WORTH_KEPT, asked);
            worthNow = {worth, asked};
            return worth;
        }).then((worth) => {
            if (!worth) {
                worthLoading = null;
            }
            return worth;
        }, (error) => {
            worthLoading = null;
            console.warn("[fuad] couldn't work out the teams' values:", error);
            return null;
        });
        return worthLoading;
    };
    // The teams' values a drawing starts with: those worked out on this page, else those kept from an
    // earlier visit (with the values file kept beside them) while no write on this device has
    // outdated them, as the panels' copies are; NO_WORTH where the last visit found none to show;
    // else null, the drawing holding their place until teamWorth answers (worthStart).
    const worthKept = () => {
        if (worthNow && !beforeWrite(worthNow.asked, WORTH_AGE)) {
            return worthNow.worth;
        }
        const entry = saved(WORTH_KEY);
        const kept = entry && Date.now() - entry.storedAt < WORTH_KEPT && !beforeWrite(entry.storedAt, WORTH_AGE) ? keptWorth(entry.value, SEASONS_SHOWN) : null;
        if (!kept || kept === NO_WORTH) {
            return kept;
        }
        const values = keptSeasonValues(season, kept.renewed);
        return values ? {values, teams: kept.teams, byTeam: kept.byTeam} : null;
    };
    // what a drawing starts with: the values (worthKept), or `reserve`, the place it holds for them
    // (rosters-view.js notYet): "loading" while they may come, none where there are none to show
    const worthStart = () => {
        const kept = worthKept();
        const worth = kept && kept !== NO_WORTH ? kept : null;
        return {worth, reserve: !worth && kept !== NO_WORTH && valuesShown() ? "loading" : null};
    };
    // the values teamWorth works out, for a drawing that `current()` says is still shown: `drawn`
    // draws it again with them or, once they won't come, with dashes in the place it held
    const worthIn = (shown, current, drawn) => {
        teamWorth().then((found) => {
            if (!current()) {
                return;
            }
            if (found) {
                drawn({worth: found, reserve: null});
            } else if (!shown.worth && shown.reserve) {
                drawn({worth: null, reserve: "none"});
            }
        });
    };

    const root = document.createElement("main");
    root.id = "fuad-rosters";
    root.innerHTML = VIEWS.map((view) => `<div class="fuad-rosters-view" data-view="${view}" hidden></div>`).join("");
    (document.querySelector(".pagebody") || document.body).prepend(root);

    // names open the popup with the Rosters actions; toggles open and close in place
    root.addEventListener("click", (event) => {
        const row = event.target.closest("tr[data-href]");
        if (row && !event.target.closest("a, button")) {
            window.location.hash = row.dataset.href;
            return;
        }
        const name = event.target.closest("[data-player]");
        if (name && typeof window.fuadOpenPlayer === "function") {
            window.fuadOpenPlayer(name.dataset.player, {opener: name, actions});
            return;
        }
        const toggle = event.target.closest(".fuad-tag-tile, .fuad-round-toggle, .fuad-scale-toggle");
        if (toggle) {
            const open = toggle.getAttribute("aria-expanded") !== "true";
            if (toggle.classList.contains("fuad-tag-tile")) {
                toggle.parentElement.querySelectorAll(".fuad-tag-tile").forEach((other) => {
                    other.setAttribute("aria-expanded", "false");
                    document.getElementById(other.getAttribute("aria-controls")).hidden = true;
                });
            }
            setOpen(toggle, open);
            if (toggle.classList.contains("fuad-round-toggle")) {
                toggle.dispatchEvent(new CustomEvent("fuad-round", {bubbles: true}));
            }
        }
    });

    // what each view does when it's back on screen, and when Rosters' own link starts it afresh
    const shown = new Map();
    onSectionTap("Rosters", () => shown.forEach((view) => view.reset()));

    const showOwners = (body) => {
        if (franchiseId) {
            league().then(({owners}) => fillOwners(body, owners))
                .catch((error) => console.warn("[fuad] couldn't load the owners:", error));
        }
    };

    // a team in My team's layout: yours with the cut columns, another's with Propose a trade
    // `fromTeams`: opened from Teams, with Propose a trade
    const teamPage = (mount, view, teamId, {fromTeams, refreshes}) => {
        // a phone's roster shows the salaries or the values, kept as Players' choices are (ui/kept.js)
        let show = "contract";
        let redraw = () => {};
        const take = (kept) => {
            show = kept && kept.show === "value" ? "value" : "contract";
        };
        take(keptHere("team"));
        shown.set(view, {
            resume: () => {
                take(keptHere("team"));
                redraw();
            },
            reset: () => {
                take(null);
                redraw();
            }
        });
        drawPanel(mount, {
            what: teamId === viewer ? "your team" : "this team", key: `fuad.rosters.team.${season}.${teamId}`, maxAge: 2 * MINUTE, rows: 10, refreshes,
            basic: basicHref("Rosters/Team", {base: `${host}/${season}`, leagueId: context.leagueId, team: teamId}),
            load: async () => {
                const [all, {futureDraftPicks}, {names}, before, board] = await Promise.all([sheets(), extras(), league(), beforeSeason(), coming()]);
                const sheet = all.find((entry) => entry.id === teamId);
                if (!sheet) {
                    throw new Error(`no team ${teamId}`);
                }
                // before the draft its picks first, then the two years after it, also tradable
                // the board has this year's, should MFL still list them as future picks
                const later = picksOf(teamId, futureDraftPicks, {names, nextYear: season + 1});
                const after = later ? later.filter((entry) => !board || entry.year > season) : [{year: null, rows: null}];
                return {sheet, picks: board ? [boardPicksOf(teamId, board, season), ...after] : after, live: !before};
            },
            render: ({sheet, picks, live}, body) => {
                const own = teamId === viewer;
                mount.classList.remove("fuad-panel");
                // the team's all-time record and titles (the record alone if the champions can't be had),
                // then on another team's page the viewer's record against it, from the viewer's series
                const history = Promise.all([
                    careers(context), champions(context).catch(() => null),
                    viewer && !own ? series(context, viewer).catch(() => null) : null
                ]).then(([career, list, mine]) => historyMarkup(teamId, {career, champions: list, mine}))
                    .catch((error) => console.warn("[fuad] couldn't load the team's history:", error));
                // next year's pick numbers once the order is known (it needs the standings)
                const numbered = live ? order().then((ordered) => (ordered.rows ? Promise.all([league(), extras()]).then(([{names}, {futureDraftPicks}]) =>
                    picksOf(teamId, futureDraftPicks, {names, numbers: pickNumbers(ordered.rows), nextYear: season + 1})) : null))
                    .catch((error) => console.warn("[fuad] couldn't number the picks:", error)) : Promise.resolve(null);
                // drawn again as the values come in and as Show changes, but not over a refresh's
                // placeholders or failure, which drew since; each drawing fills in the rest
                const drawing = {};
                body.fuadDrawing = drawing;
                const ours = () => body.fuadDrawing === drawing && Boolean(body.querySelector(".fuad-team-head"));
                // the values kept, or their place held, until they're in (worthStart)
                let {worth, reserve} = worthStart();
                const start = {worth, reserve};
                const draw = () => {
                    // the record's lines held for it: its own, and the viewer's against it on another team's page
                    body.innerHTML = teamMarkup({sheet, picks, live, own, fromTeams, tradeHref: fromTeams && viewer && !own ? actions.trade(teamId) : null, season, worth, reserve, show,
                        owners: Boolean(franchiseId), historyLines: viewer && !own ? 2 : 1});
                    showOwners(body);
                    // none to show (a new team, a failed read) gives up the lines held
                    history.then((markup) => {
                        const line = body.querySelector("[data-history]");
                        if (line && body.fuadDrawing === drawing) {
                            line.innerHTML = markup || "";
                        }
                    });
                    numbered.then((years) => {
                        const mountPicks = body.querySelector(".fuad-picks-mount");
                        if (years && mountPicks && body.fuadDrawing === drawing) {
                            mountPicks.innerHTML = picksPanels(years, {nextYear: season + 1, live, values: worth && worth.values, reserve, teams: worth ? worth.teams : 0});
                        }
                    });
                };
                redraw = () => {
                    if (ours()) {
                        draw();
                    }
                };
                draw();
                worthIn(start, ours, (next) => {
                    ({worth, reserve} = next);
                    draw();
                });
                body.onclick = (event) => {
                    const choice = event.target.closest("[data-show]");
                    if (choice) {
                        show = choice.dataset.show;
                        keepHere("team", {show});
                        draw();
                        const again = body.querySelector(`[data-show="${show}"]`);
                        if (again) {
                            again.focus();
                        }
                    }
                };
            }
        });
    };

    const views = {
        "my-team": (mount, route, refreshes) => teamPage(mount, "my-team", viewer, {fromTeams: false, refreshes}),
        teams: (mount, route, refreshes) => {
            if (route.team) {
                teamPage(mount, "teams", route.team, {fromTeams: true, refreshes});
                return;
            }
            shown.delete("teams");
            drawPanel(mount, {
                what: "teams", key: `fuad.rosters.teams.${season}`, maxAge: 2 * MINUTE, rows: 10, refreshes,
                basic: basicHref("Rosters/Teams", {base: `${host}/${season}`, leagueId: context.leagueId}),
                load: async () => (await sheets()).map((sheet) => ({id: sheet.id, name: sheet.name, capUsed: sheet.capUsed, tight: sheet.tight, picksLine: sheet.picksLine, picksYear: sheet.picksYear, active: sheet.active, ir: sheet.ir, seasons: sheet.seasons})),
                render: (list, body) => {
                    mount.classList.remove("fuad-panel");
                    // with the values kept, or their place held, until they're in, as they're loaded
                    // apart from the list
                    const drawing = {};
                    body.fuadDrawing = drawing;
                    const draw = ({worth, reserve}) => {
                        body.innerHTML = teamsMarkup(list, {viewer, season, worth, reserve, owners: Boolean(franchiseId)});
                        showOwners(body);
                    };
                    const start = worthStart();
                    draw(start);
                    // not over a refresh's placeholders or failure, which drew since
                    worthIn(start, () => body.fuadDrawing === drawing && Boolean(body.querySelector(".fuad-teams")), draw);
                }
            });
        },
        players: (mount, route, refreshes) => {
            // the sort the list starts on, once it's known whether the season has begun
            let firstSort = null;
            const fresh = () => ({positions: [], years: [], owners: [], watching: false, rookies: false, text: "", sort: firstSort, direction: firstSort && FIRST_DIRECTION[firstSort], show: "points"});
            const state = fresh();
            // a phone's last pick of its columns, which a desktop's Contract goes back to
            let phonePick = "points";
            // the filters, search and sort, as each way here expects (ui/kept.js)
            const keep = () => keepHere("players", state);
            let showState = () => {};
            const take = (kept) => {
                const next = fresh();
                if (kept) {
                    ["positions", "years", "owners"].forEach((key) => {
                        if (Array.isArray(kept[key])) {
                            next[key] = kept[key].map(String);
                        }
                    });
                    next.watching = kept.watching === true;
                    next.rookies = kept.rookies === true;
                    next.text = typeof kept.text === "string" ? kept.text : "";
                    next.show = ["value", "contract", "stats"].includes(kept.show) ? kept.show : "points";
                    if (Object.prototype.hasOwnProperty.call(FIRST_DIRECTION, kept.sort)) {
                        next.sort = kept.sort;
                        next.direction = kept.direction === 1 || kept.direction === -1 ? kept.direction : null;
                    }
                }
                // left on Stats, the pick before it stands
                if (next.show !== "stats") {
                    phonePick = next.show;
                }
                // the list is long: redrawn only for a change
                if (JSON.stringify(next) !== JSON.stringify(state)) {
                    Object.assign(state, next);
                    showState();
                }
            };
            take(keptHere("players"));
            shown.set("players", {
                // Back finds the list as it was left, any other way here afresh (ui/kept.js)
                resume: () => {
                    const kept = keptHere("players");
                    take(kept);
                    if (!kept) {
                        keep();
                    }
                    // drawn while hidden, Stats' pinned parts weren't measured
                    window.requestAnimationFrame(() => repin());
                },
                reset: () => take(null)
            });
            let repin = () => {};
            // Players' own tab, tapped on Players, starts it afresh in this entry, as its section's link
            // does; a tab from another view is a new entry, which resume starts afresh
            onSectionTap("Rosters/Players", () => {
                if (window.location.hash === "#rosters-players") {
                    take(null);
                    keep();
                }
            });
            // the member's watch list (watch.js) for the Watching chip; a star in the player popup changes it
            let watched = null;
            let redrawn = () => {};
            let watching = null;
            if (viewer) {
                watching = watchList(context).then((list) => {
                    watched = list;
                    redrawn();
                }, (error) => console.warn("[fuad] couldn't load the watch list:", error));
                window.addEventListener("fuad-watch", () => {
                    if (state.watching) {
                        whenPopupClosed(redrawn);
                    }
                });
            }
            // the players' values, today's or the season's copy (ui/nfl-values.js): the list waits a
            // moment for them (atMost), else draws without them and again once they're in
            let values = null;
            let valuesIn = () => {};
            // asked as the list draws, and again by a later draw while there are none (the league not
            // loading, which the list says itself)
            let asking = null;
            const askValues = () => {
                // the list draws from the league, so it's in, and the file waits on nothing
                asking = asking || league().then(({settings}) => seasonValues(season, laterSeason(settings, season))).then((read) => {
                    values = read;
                    if (values) {
                        valuesIn();
                    } else {
                        asking = null;
                    }
                }, () => {
                    asking = null;
                }).catch((error) => console.error("[fuad] Players couldn't draw the values:", error));
            };
            // the hub's usage stats, for Stats: as the values, the list draws without them and again once
            // they're in; only the season Pts has (last season's before week 1). The league's scoring, for
            // the season's expected points, is asked only once Stats is shown, as MFL is asked for it
            let stats = null;
            let statsIn = () => {};
            let askingStats = null;
            const askStats = (pointsSeason) => {
                // a page open from before week 1 into the season: last season's are put away
                if (stats && stats.read.season !== pointsSeason) {
                    stats = null;
                    askingStats = null;
                }
                askingStats = askingStats || loadUsage().then((read) => {
                    if (read && read.season === pointsSeason) {
                        stats = {read, rules: null};
                        statsIn();
                    } else {
                        askingStats = null;
                    }
                }).catch((error) => {
                    askingStats = null;
                    console.error("[fuad] Players couldn't draw the stats:", error);
                });
            };
            let askingRules = null;
            const askRules = () => {
                askingRules = askingRules || leagueRules(context).then((rules) => {
                    // rules that can't be had aren't asked for again this page, as each ask is MFL's
                    if (rules && stats) {
                        stats.rules = rules;
                        statsIn();
                    }
                }).catch((error) => console.error("[fuad] Players couldn't draw the expected points:", error));
            };
            // each player's figures, worked out once for the stats and rules they're from
            let figured = null;
            // a desktop's Show row picks the whole table or Stats, a phone's its columns (fuad.css)
            const wide = window.matchMedia("(min-width: 64.01em)");
            // drawn again when loaded again: its taps go to the latest drawing's
            let onTap = () => {};
            let tapsWired = false;
            let wideChanged = () => {};
            wide.addEventListener("change", () => wideChanged());
            // a desktop's Stats' columns, sized by the window's width
            // once a frame, however many times a window being dragged says it's resized
            let resized = false;
            window.addEventListener("resize", () => {
                if (!resized) {
                    resized = true;
                    window.requestAnimationFrame(() => {
                        resized = false;
                        repin();
                    });
                }
            });
            drawPanel(mount, {
                what: "players", rows: 12, refreshes,
                load: async () => {
                    // the values, the stats and the watch list asked beside MFL's reads, so the list draws
                    // with them (atMost) rather than moving when they're in: a chip or columns added
                    askValues();
                    const sideways = Promise.all([asking, beforeSeason().then((before) => {
                        askStats(before ? season - 1 : season);
                        return askingStats;
                    }), watching]);
                    // the week's projections, as Scores has them (ui/projections.js); MFL's own for a player
                    // the feed has none of, as on Lineup and Add
                    const week = Number(window.liveScoringWeek) || 1;
                    const [{built, settings, freeAgents, names}, {byes, points}, before, feed, projected] = await Promise.all([
                        league(), extras(), beforeSeason(), beforeSeason().then((before) => (before ? null : weekFeed(context, week))),
                        exp("projectedScores", {W: week}, {unknown: true})
                    ]);
                    await atMost(sideways);
                    const projections = new Map(asArray(projected && projected.playerScore).map((entry) => [entry.id, numberOf(entry.score)]));
                    if (feed) {
                        for (const [id, player] of built.players) {
                            // none for a week he doesn't play (a bye, no team), as Scores has it
                            const plays = player.team && player.team !== "FA" && Number(byes.get(player.team)) !== week;
                            const figure = plays ? listProjection(feed, id, player.nflPosition) : null;
                            if (figure !== null) {
                                projections.set(id, figure);
                            }
                        }
                    }
                    const positions = lineupPositions(settings);
                    return {pool: playerPool(built, {freeAgents, points, projections: before ? new Map() : projections, byes, names, offseason: before, positions}), before, positions};
                },
                render: ({pool, before, positions}, body) => {
                    // the headings are drawn twice (rosters-view.js): the table's own, which the keyboard uses
                    const shownOne = (selector) => [...body.querySelectorAll(selector)].find((found) => !found.closest(".fuad-players-head")) || null;
                    mount.classList.remove("fuad-panel");
                    askValues();
                    askStats(before ? season - 1 : season);
                    firstSort = before ? "points" : "projected";
                    const sorted = () => {
                        state.sort = state.sort || firstSort;
                        state.direction = state.direction || FIRST_DIRECTION[state.sort];
                    };
                    sorted();
                    // what's shown: a choice that isn't in yet (the values, the stats) shows as the list starts
                    const shownAs = () => (state.show === "stats" && !stats ? (wide.matches ? "contract" : "points")
                        : state.show === "value" && !values ? "points" : state.show);
                    // the sort a column shown has: a sort kept from a page that had other columns (Stats, the
                    // values, or a desktop's when a phone's are shown) sorts as the view starts until they're back
                    // a desktop's table is the whole one, whichever of a phone's it was left on
                    // Stats by Exp pts once the rules are in to work it out
                    const fallback = () => (shownAs() === "stats" ? (before || !stats.rules ? "points" : "expPts")
                        : wide.matches ? firstSort : {points: firstSort, value: "dynasty", contract: "salary"}[shownAs()]);
                    const sortKey = () => {
                        const keys = wide.matches ? layout.columns.filter(([, , sortable = true]) => sortable).map(([key]) => key) : ["name", ...layout.phoneKeys];
                        return keys.includes(state.sort) ? state.sort : fallback();
                    };
                    let layout = null;
                    let listed = pool;
                    const hasRookies = pool.some((player) => player.rookie);
                    let tbody = null;
                    let chips = null;
                    let none = null;
                    // the players listed, as the download saves them
                    let listedNow = [];
                    const redraw = () => {
                        const key = sortKey();
                        const direction = key === state.sort ? state.direction : FIRST_DIRECTION[key];
                        chips.innerHTML = playerChips(state, {positions, yearChips: layout.yearChips, viewer, watched, rookies: hasRookies, values: Boolean(values), stats: Boolean(stats),
                            wide: wide.matches, shown: shownAs(), note: Boolean(layout.stats) && layout.stats.set === "All" && state.positions.length !== 1});
                        const shown = sortPlayers(filterPlayers(listed, {...state, viewer, watched: state.watching ? watched : null}), key, direction);
                        tbody.innerHTML = playerRows(shown, layout, {before, viewer, sorted: key});
                        listedNow = shown;
                        const download = body.querySelector(".fuad-download");
                        download.setAttribute("aria-label", downloadLabel(shown.length));
                        download.title = downloadLabel(shown.length);
                        download.disabled = shown.length === 0;
                        none.hidden = shown.length > 0;
                        none.querySelector("button").hidden = !(state.positions.length || state.years.length || state.owners.length || state.watching || state.rookies);
                        body.querySelectorAll(".fuad-sort").forEach((button) => {
                            const on = button.dataset.sort === key;
                            button.closest("th").setAttribute("aria-sort", on ? (direction > 0 ? "ascending" : "descending") : "none");
                            button.querySelector(".fuad-sort-mark").textContent = on ? (direction > 0 ? " ▲" : " ▼") : "";
                        });
                        // the rows' figures size the columns the headings' copy follows
                        repin();
                    };
                    // Stats' pinned parts placed by what the text draws: the group names beside the player, however
                    // wide a name or the text makes his column; and the copy of the
                    // headings (rosters-view.js) as wide, column by column, as the table's own, laid over them, its
                    // scrollbar as wide as the table. Not while hidden (another Rosters view), which measures
                    // nothing: measured again when shown, and once the fonts are in
                    const pinHeadings = () => {
                        const scroll = body.querySelector(".fuad-players-scroll");
                        const table = scroll && scroll.querySelector("table");
                        const name = table && table.querySelector("thead .fuad-col-name:not(td)");
                        if (!name || !table.tHead.getBoundingClientRect().height) {
                            return;
                        }
                        const width = `${name.getBoundingClientRect().width}px`;
                        table.style.setProperty("--fuad-stats-name", width);
                        const head = body.querySelector(".fuad-players-head");
                        const bar = body.querySelector(".fuad-players-bar");
                        const block = scroll.closest(".fuad-players-block");
                        // all read, then all set: a read after a set would lay the page out again
                        const widths = [...table.tHead.querySelectorAll("th, td")].map((cell) => `${cell.getBoundingClientRect().width}px`);
                        const [tableWidth, headHeight] = [table.getBoundingClientRect().width, table.tHead.getBoundingClientRect().height];
                        const [inside, shown] = [scroll.scrollWidth, scroll.clientWidth];
                        // the table's own width, not its box's scroll, which a heading's sort mark a few px past its
                        // column would widen
                        const spills = tableWidth > shown + 1;
                        // a phone's or tablet's other table, too wide, in a box that may not scroll (fuad.css): its own
                        if (!wide.matches && spills && !layout.stats) {
                            block.classList.remove("fuad-pinned");
                            return;
                        }
                        const copy = head.querySelector("table");
                        copy.style.setProperty("--fuad-stats-name", width);
                        const cells = [...copy.tHead.querySelectorAll("th, td")];
                        widths.forEach((size, i) => Object.assign(cells[i].style, {width: size, minWidth: size, maxWidth: size}));
                        // whole px, as the table's scroll is, or one scrolled to the end would hold the other back
                        copy.style.width = `${Math.ceil(tableWidth)}px`;
                        head.style.marginBottom = `-${headHeight}px`;
                        bar.firstElementChild.style.width = `${inside}px`;
                        // Stats alone: another table is no box that scrolls (fuad.css), only wider than its place
                        bar.hidden = !wide.matches || !scroll.classList.contains("fuad-stats-scroll") || inside <= shown;
                        if (layout.stats && inside > shown && !wheeled.has(block)) {
                            wheeled.add(block);
                            block.addEventListener("wheel", (event) => across(event, block), {passive: false});
                        }
                        // the table's own headings hidden under the copy only once it's laid over them
                        block.classList.add("fuad-pinned");
                        head.scrollLeft = scroll.scrollLeft;
                        moveTo(bar, scroll.scrollLeft);
                    };
                    repin = pinHeadings;
                    // a sideways wheel or trackpad swipe over Stats moves the three in the same frame: left to the
                    // browser, the table would move a frame before the headings that follow it, which wobble (a
                    // finger's swipe, which sends no wheel events, is followed by the scroll event). Only where the
                    // table scrolls sideways, as a wheel listener that can cancel slows every scroll over it
                    const wheeled = new WeakSet();
                    const across = (event, block) => {
                        const scroll = block.querySelector(".fuad-players-scroll");
                        if (!block.classList.contains("fuad-pinned") || scroll.scrollWidth <= scroll.clientWidth || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) {
                            return;
                        }
                        const unit = event.deltaMode === 1 ? 16 : 1;
                        const by = event.deltaX * (event.deltaMode === 2 ? scroll.clientWidth : unit);
                        const x = Math.max(0, Math.min(scroll.scrollWidth - scroll.clientWidth, scroll.scrollLeft + by));
                        // at its end, the browser's own: a trackpad's swipe back
                        if (x === scroll.scrollLeft) {
                            return;
                        }
                        event.preventDefault();
                        // a slanted swipe's own share down the page, which the cancelled event would lose
                        if (event.deltaY) {
                            window.scrollBy(0, event.deltaY * (event.deltaMode === 2 ? window.innerHeight : unit));
                        }
                        block.querySelectorAll(".fuad-players-head, .fuad-players-scroll, .fuad-players-bar").forEach((part) => {
                            moveTo(part, x);
                        });
                    };
                    if (document.fonts) {
                        document.fonts.ready.then(() => repin());
                    }
                    // the frame, drawn whole once a load; for the values arriving and for Show, which change
                    // the columns, only the table and the credit, so the search box a member may be typing in
                    // stays (iOS won't raise the keyboard again for a box a script focuses)
                    let framed = false;
                    const drawFrame = () => {
                        listed = values ? withValues(pool, values) : pool;
                        if (stats) {
                            const {read, rules} = stats;
                            if (!figured || figured.pool !== pool || figured.rules !== rules) {
                                figured = {pool, rules, of: new Map(pool.map((player) => {
                                    const mine = statsPosition(player.position) && read.players.get(player.id);
                                    // expected points only for the season's own weeks, as the popup has them
                                    return [player.id, mine ? seasonFigures(mine, read, player.position, before ? null : rules) : null];
                                }))};
                            }
                            listed = withStats(listed, (player) => figured.of.get(player.id));
                            if (shownAs() === "stats" && !before && !rules) {
                                askRules();
                            }
                        }
                        layout = playerLayout({before, season, values, show: shownAs(), stats: stats && stats.read, positions: state.positions});
                        const panel = framed && body.querySelector(".fuad-players");
                        // a refresh's placeholders or failure in its place: its next drawing has the values
                        if (framed && !panel) {
                            return;
                        }
                        if (panel) {
                            const next = document.createElement("div");
                            next.innerHTML = playersFrame(layout, state.text);
                            panel.querySelector(".fuad-players-block").replaceWith(next.querySelector(".fuad-players-block"));
                            const credit = ".fuad-values-credit, .fuad-stats-credit";
                            const [was, now] = [panel.querySelector(credit), next.querySelector(credit)];
                            if (was) {
                                was.remove();
                            }
                            if (now) {
                                panel.appendChild(now);
                            }
                            tbody = body.querySelector("tbody");
                            redraw();
                            pinHeadings();
                            return;
                        }
                        framed = true;
                        body.innerHTML = playersFrame(layout, state.text);
                        tbody = body.querySelector("tbody");
                        chips = body.querySelector(".fuad-chips-block");
                        none = body.querySelector(".fuad-none");
                        // kept once typing stops: Safari refuses a page's history changes past ~100 a short while
                        let typing = null;
                        body.querySelector("input").addEventListener("input", (event) => {
                            state.text = event.target.value;
                            redraw();
                            clearTimeout(typing);
                            typing = setTimeout(keep, 500);
                        });
                        // leaving the box (a tap on a link) keeps it at once, in this entry
                        body.querySelector("input").addEventListener("change", () => {
                            clearTimeout(typing);
                            keep();
                        });
                        // Stats' columns as shown; any other Show the desktop's whole table (players-file-model.js)
                        body.querySelector(".fuad-download").addEventListener("click", () => {
                            const saving = layout.stats ? layout : playerLayout({before, season, values, show: "contract"});
                            const week = Number(window.liveScoringWeek) || 1;
                            saveFile(playersFileName({wordmark: siteSettings.wordmark, season, week, before, set: layout.stats ? layout.stats.set : null}), playersCsv(listedNow, saving));
                        });
                        redraw();
                    };
                    drawFrame();
                    pinHeadings();
                    valuesIn = () => redrawn(drawFrame);
                    statsIn = () => redrawn(drawFrame);
                    wideChanged = () => redrawn(drawFrame);
                    showState = () => {
                        sorted();
                        body.querySelector("input").value = state.text;
                        drawFrame();
                    };
                    if (!tapsWired) {
                        tapsWired = true;
                        body.addEventListener("click", (event) => onTap(event));
                        // the table, or a desktop's scrollbar, moved: the other and the headings' copy follow
                        body.addEventListener("scroll", (event) => {
                            const from = event.target;
                            const block = from instanceof Element && from.matches(".fuad-players-scroll, .fuad-players-bar") && from.closest(".fuad-players-block");
                            if (!block) {
                                return;
                            }
                            // cleared by its next event either way, so one gone stale can't pass over a member's own
                            const echo = echoes.get(from);
                            echoes.delete(from);
                            if (echo === from.scrollLeft) {
                                return;
                            }
                            block.querySelectorAll(".fuad-players-head, .fuad-players-scroll, .fuad-players-bar").forEach((other) => {
                                if (other !== from && other.scrollLeft !== from.scrollLeft) {
                                    moveTo(other, from.scrollLeft);
                                }
                            });
                        }, true);
                        // the table's own headings, unseen under their copy, show a keyboard's focus on it
                        const ringed = (event, on) => {
                            const sort = event.target.closest && event.target.closest(".fuad-players-scroll .fuad-sort");
                            const copy = sort && sort.closest(".fuad-players-block").querySelector(`.fuad-players-head [data-sort="${CSS.escape(sort.dataset.sort)}"]`);
                            if (copy) {
                                let keyboard = true;
                                try {
                                    keyboard = sort.matches(":focus-visible");
                                } catch {
                                    // Safari before 15.4 knows no :focus-visible: ringed for every focus
                                }
                                copy.classList.toggle("fuad-focus-ring", on && keyboard);
                            }
                        };
                        body.addEventListener("focusin", (event) => ringed(event, true));
                        // a click on the copy, hidden from a screen reader, sorts without focusing it
                        body.addEventListener("mousedown", (event) => {
                            if (event.target.closest(".fuad-players-head button")) {
                                event.preventDefault();
                            }
                        });
                        body.addEventListener("focusout", (event) => ringed(event, false));
                    }
                    onTap = (event) => {
                        const show = event.target.closest("[data-show]");
                        if (show) {
                            // a desktop's Contract is the whole table: a phone's pick, as it was before Stats, kept
                            state.show = show.dataset.show === "contract" && wide.matches ? phonePick : show.dataset.show;
                            if (state.show !== "stats") {
                                phonePick = state.show;
                            }
                            drawFrame();
                            keep();
                            body.querySelector(`[data-show="${show.dataset.show}"]`).focus();
                            return;
                        }
                        const chip = event.target.closest("[data-chip]");
                        if (chip && (chip.dataset.chip === "watching" || chip.dataset.chip === "rookies")) {
                            const key = chip.dataset.chip;
                            state[key] = !state[key];
                            redraw();
                            keep();
                            // turned off with none of the class listed, the chip is gone
                            (body.querySelector(`[data-chip="${key}"]`) || body.querySelector('[data-chip="owners"]')).focus();
                            return;
                        }
                        if (chip) {
                            const list = state[chip.dataset.chip];
                            const value = chip.dataset.value;
                            if (value === "All") {
                                list.length = 0;
                            } else if (list.includes(value)) {
                                list.splice(list.indexOf(value), 1);
                            } else {
                                list.push(value);
                            }
                            // Stats' columns are the position's
                            if (chip.dataset.chip === "positions" && layout.stats) {
                                drawFrame();
                            } else {
                                redraw();
                            }
                            keep();
                            body.querySelector(`[data-chip="${chip.dataset.chip}"][data-value="${CSS.escape(value)}"]`).focus();
                            return;
                        }
                        const sort = event.target.closest("[data-sort]");
                        if (sort) {
                            const key = sort.dataset.sort;
                            // the sort shown, which a kept value sort isn't until the values are in
                            const shown = sortKey();
                            const direction = shown === state.sort ? state.direction : FIRST_DIRECTION[shown];
                            state.direction = key === shown ? -direction : FIRST_DIRECTION[key];
                            state.sort = key;
                            redraw();
                            keep();
                            // not from the headings' copy, as a focus on the table's own would scroll the page to them
                            if (!sort.closest(".fuad-players-head")) {
                                shownOne(`[data-sort="${key}"]`).focus();
                            }
                            return;
                        }
                        if (event.target.closest("[data-show-all]")) {
                            state.positions.length = 0;
                            state.years.length = 0;
                            state.owners.length = 0;
                            state.watching = false;
                            state.rookies = false;
                            // Stats' columns are the position's
                            if (layout.stats) {
                                drawFrame();
                            } else {
                                redraw();
                            }
                            keep();
                        }
                    };
                    // a redraw from outside (the list arriving, a star changed) keeps focus on the chip or
                    // player it was on
                    redrawn = (draw = redraw) => {
                        const active = document.activeElement;
                        const data = (active && active.dataset) || {};
                        const chip = data.chip ? `[data-chip="${data.chip}"][data-value="${CSS.escape(data.value || "")}"]`
                            : data.sort ? `[data-sort="${CSS.escape(data.sort)}"]` : data.show ? `[data-show="${CSS.escape(data.show)}"]` : null;
                        const player = data.player ? `[data-player="${CSS.escape(data.player)}"]` : null;
                        const had = (chip || player) && body.contains(active);
                        draw();
                        // a player no longer on the list leaves focus on the Watching chip
                        const again = had && (shownOne(chip || player) || body.querySelector('[data-chip="watching"]'));
                        if (again) {
                            again.focus();
                        }
                    };
                }
            });
        },
        draft: (mount, route, refreshes) => {
            // the rounds open, as each way here expects (ui/kept.js): as drawn, unless Back finds them kept
            const toggles = () => [...mount.querySelectorAll(".fuad-round-toggle")];
            const openRounds = () => toggles().filter((toggle) => toggle.getAttribute("aria-expanded") === "true").map((toggle) => toggle.getAttribute("aria-controls"));
            let first = null;
            let want = keptHere("draft");
            const showRounds = () => {
                const open = want || first;
                if (!open || !Array.isArray(open)) {
                    return;
                }
                toggles().forEach((toggle) => setOpen(toggle, open.includes(toggle.getAttribute("aria-controls"))));
            };
            mount.addEventListener("fuad-round", () => {
                want = openRounds();
                keepHere("draft", want);
            });
            shown.set("draft", {
                resume: () => {
                    const kept = keptHere("draft");
                    want = kept;
                    showRounds();
                    if (!kept && first) {
                        keepHere("draft", openRounds());
                    }
                },
                reset: () => {
                    want = null;
                    showRounds();
                }
            });
            onSectionTap("Rosters/Draft", () => {
                if (window.location.hash === "#rosters-draft" && first) {
                    want = null;
                    showRounds();
                    keepHere("draft", openRounds());
                }
            });
            drawPanel(mount, {
                what: "the draft", rows: 10, refreshes,
                basic: basicHref("Rosters/Draft", {base: `${host}/${season}`, leagueId: context.leagueId}),
                load: async () => {
                    const [{built, names}, before, results, ordered] = await Promise.all([league(), beforeSeason(), exp("draftResults", {}, {optional: true}),
                        // shown as not known, not left out
                        order().catch((error) => {
                            console.warn("[fuad] couldn't work out the draft order:", error);
                            return {rows: null, final: false};
                        })]);
                    const salaries = new Map(built.rosteredPlayers.map((player) => [player.playerId, player.salary]));
                    const board = draftBoard(results, {names, players: built.players, salaries});
                    let tags = null;
                    try {
                        tags = await franchiseView(season, built, dataBase);
                    } catch (error) {
                        console.warn("[fuad] couldn't load franchise salaries:", error);
                    }
                    return {board, before, tags, order: ordered};
                },
                render: ({board, before, tags, order: ordered}, body) => {
                    mount.classList.remove("fuad-panel");
                    // in season the rounds start closed where they're a round at a time (fuad.css: below 57em);
                    // wider shows them all
                    const phone = window.matchMedia && window.matchMedia("(max-width: 57em)").matches;
                    body.innerHTML = draftMarkup({board, before, tags, order: ordered, viewer, season, phone});
                    first = openRounds();
                    showRounds();
                }
            });
        }
    };

    // each view, shown again (ui/back.js), loads its panels again: `refreshes`, its latest drawing's
    // (Teams' list or a team's page)
    const latest = new Map();
    const shownAgain = (view, refreshes) => {
        if (!latest.has(view)) {
            onBack({
                showing: () => document.documentElement.classList.contains("fuad-rosters-on") && (routeOf(window.location.hash) || {}).view === view,
                section: "Rosters",
                refresh: () => {
                    if (pageLeague.renew) {
                        pageLeague.renew();
                    }
                    renewed.forEach((renew) => renew());
                    latest.get(view).forEach((run) => run());
                }
            });
        }
        latest.set(view, refreshes);
    };

    const drawn = new Map();
    let visible = null;
    const show = () => {
        const on = document.documentElement.classList.contains("fuad-rosters-on");
        const route = on ? routeOf(window.location.hash) : null;
        // redirected before anything shows, so the view left doesn't flash
        // the commissioner has no team of their own, so Teams
        if (route && route.view === "my-team" && !viewer) {
            window.location.replace("#rosters-teams");
            return;
        }
        // your own team, from any team link, is My team
        if (route && route.view === "teams" && viewer && route.team === viewer) {
            window.location.replace("#rosters-my-team");
            return;
        }
        const key = route ? `${route.view}/${route.team || ""}` : null;
        // the page's other classes change too (a dialog opening): only a change of view counts
        if (key === visible) {
            return;
        }
        visible = key;
        root.querySelectorAll(".fuad-rosters-view").forEach((mount) => {
            mount.hidden = !route || mount.dataset.view !== route.view;
        });
        if (!route) {
            return;
        }
        const mount = root.querySelector(`[data-view="${route.view}"]`);
        // a team's page and the list share Teams' mount: each change redraws it
        if (drawn.get(route.view) !== key) {
            drawn.set(route.view, key);
            const refreshes = [];
            shownAgain(route.view, refreshes);
            try {
                views[route.view](mount, route, refreshes);
            } catch (error) {
                console.error(`[fuad] couldn't draw Rosters' ${route.view}:`, error);
                drawn.delete(route.view);
            }
        } else if (shown.has(route.view)) {
            shown.get(route.view).resume();
        }
        if (route.team) {
            window.scrollTo(0, 0);
        }
    };
    window.addEventListener("hashchange", show);
    new MutationObserver(show).observe(document.documentElement, {attributes: true, attributeFilter: ["class"]});
    show();
    return root;
}
