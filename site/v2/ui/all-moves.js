// All moves and All bids: MFL's Transactions page (`options?O=03`) and Previously Processed Waivers
// page (`processed_waivers`), each with v2's own view over it, reached from Home's Recent moves.
// All moves draws the season's transactions in Recent moves' rows; All bids reads the run from the
// page itself, so anything v2 can't read leaves MFL's page as it is.

import {keepHere, keptHere} from "./kept.js";
import {displayName, exportUrl, fetchExport, transactionSides} from "../lib/mfl.js";
import {playersFromExport} from "../lib/league.js";
import {mflTime} from "../lib/zone.js";
import {esc} from "./html.js";
import {drawPanel} from "./panel.js";
import {lenient, strict} from "./checked.js";
import {pageFetch} from "./page-fetch.js";
import {recentMoves} from "./home-model.js";
import {moveRows} from "./move-rows.js";
import {playerList} from "./player-list.js";
import {playerIdOf, readBidRun, runPlayers} from "./bids-model.js";
import {plural, yearsText as lengthText, clock, dayText} from "./format.js";
import {downloadButton, saveFile} from "./csv.js";
import {fileName} from "./csv-model.js";
import {movesCsv, movesLabel} from "./all-moves-model.js";
import siteSettings from "../lib/settings.js";

const KINDS = [["All", null], ["Adds", "Add"], ["Drops", "Drop"], ["Bids", "Bid"], ["Trades", "Trade"], ["IR", "IR"]];
const CHEVRON_DOWN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>';

const yearsText = (years) => (years ? ` · ${lengthText(years)}` : "");

// today's teams by id, from MFL's page
function teamNames() {
    return new Map(Object.values(window.franchiseDatabase || {}).filter((team) => team.id && team.id !== "0000").map((team) => [team.id, String(team.name).trim()]));
}

function players(season) {
    return playerList(season).then(playersFromExport);
}

// `check`: ui/checked.js's. All moves lists what it can of a changed export ("—"); All bids' voided
// bids go by a win's transaction not being there, so they need every one whole.
const transactions = ({season, leagueId}, check = lenient) =>
    fetchExport(exportUrl(window.location.origin, season, "transactions", {L: leagueId}), "transactions", {fetchImpl: pageFetch, init: {cache: "no-store"}, check: check || undefined});

// v2's view at the top of MFL's page body, MFL's own content hidden under it (fuad.css)
function mountOn(id, className) {
    const body = document.querySelector(".pagebody");
    if (!body) {
        return null;
    }
    const mount = document.createElement("div");
    mount.id = id;
    body.prepend(mount);
    document.documentElement.classList.add(className);
    return mount;
}

// `extra`: what goes at its right (All moves' download)
function head(title, meta, extra = "") {
    return `<div class="fuad-page-head">
        <div class="fuad-page-title"><h2>${esc(title)}</h2><span class="fuad-meta" data-meta>${esc(meta)}</span></div>${extra}
    </div>`;
}

// ---- All moves ----

export function drawAllMoves({context, franchiseId, teamHref}) {
    if (franchiseId === "0000") {
        return;
    }
    const mount = mountOn("fuad-all-moves", "fuad-all-moves-on");
    if (!mount) {
        return;
    }
    const teams = teamNames();
    const state = {team: "", kind: null};
    const known = () => players(context.season);
    const rows = moveRows({context, players: known, teams, teamHref, withBids: Boolean(franchiseId)});
    mount.innerHTML = `${head("All moves", "", downloadButton(movesLabel(0)))}
        <div class="fuad-moves-filters">
            <label class="fuad-select"><span class="fuad-hidden">Team</span><select data-team>
                <option value="">All teams</option>${[...teams].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join("")}
            </select>${CHEVRON_DOWN}</label>
            <div class="fuad-chip-row-group fuad-chip-one" role="group" aria-label="Kind">${KINDS.map(([label, kind]) => `<button type="button" class="fuad-filter" aria-pressed="${kind === null}" data-kind="${kind || ""}">${esc(label)}</button>`).join("")}</div>
        </div>
        <section class="fuad-panel fuad-moves-days" aria-label="Moves"></section>`;
    // the team and kind, as Back left them (ui/kept.js); the page's own link starts afresh
    const kept = keptHere("allMoves");
    if (kept && teams.has(kept.team)) {
        state.team = kept.team;
        mount.querySelector("[data-team]").value = kept.team;
    }
    if (kept && KINDS.some(([, kind]) => kind && kind === kept.kind)) {
        state.kind = kept.kind;
        mount.querySelectorAll("[data-kind]").forEach((button) => button.setAttribute("aria-pressed", String((button.dataset.kind || null) === state.kind)));
    }
    const keep = () => keepHere("allMoves", {team: state.team, kind: state.kind});
    const list = mount.querySelector(".fuad-moves-days");
    rows.listen(list);
    const meta = mount.querySelector("[data-meta]");
    const download = mount.querySelector(".fuad-download");
    let all = [];
    let shown = [];
    download.disabled = true;
    // what's listed: the team's and kind's, named in the file
    download.addEventListener("click", () => {
        const kind = (KINDS.find(([, each]) => each && each === state.kind) || [""])[0];
        saveFile(fileName(siteSettings.wordmark, "moves", kind, state.team ? teams.get(state.team) : "", context.season), movesCsv(shown));
    });

    const show = () => {
        shown = all.filter((move) => (!state.team || move.teamIds.includes(state.team)) && (!state.kind || move.kind === state.kind));
        meta.textContent = plural(shown.length, "move");
        download.setAttribute("aria-label", movesLabel(shown.length));
        download.title = movesLabel(shown.length);
        download.disabled = !shown.length;
        const days = [];
        shown.forEach((move) => {
            if (!days.length || days[days.length - 1].when !== move.when) {
                days.push({when: move.when, moves: []});
            }
            days[days.length - 1].moves.push(move);
        });
        const body = list.querySelector(".fuad-panel-body");
        body.innerHTML = days.length
            ? days.map((day, i) => `<div class="fuad-moves-day" data-day="${i}"><h3 class="fuad-label">${esc(day.when)}</h3>${rows.markup(day.moves, {when: false})}</div>`).join("")
            : '<p class="fuad-muted fuad-empty">No moves.</p>';
        days.forEach((day, i) => rows.fill(body.querySelector(`[data-day="${i}"]`), day.moves));
    };

    mount.querySelector("[data-team]").addEventListener("change", (event) => {
        state.team = event.target.value;
        keep();
        show();
    });
    mount.querySelector("[role=group]").addEventListener("click", (event) => {
        const chip = event.target.closest("[data-kind]");
        if (!chip) {
            return;
        }
        state.kind = chip.dataset.kind || null;
        keep();
        mount.querySelectorAll("[data-kind]").forEach((button) => button.setAttribute("aria-pressed", String(button === chip)));
        show();
    });

    // MFL's list is under v2's view: Basic view, when the moves can't load, stands v2 aside for it
    list.addEventListener("click", (event) => {
        if (event.target.closest("[data-fuad-basic]")) {
            event.preventDefault();
            mount.remove();
            document.documentElement.classList.remove("fuad-all-moves-on");
        }
    });
    drawPanel(list, {
        what: "the moves", rows: 8, basic: window.location.href,
        load: async () => {
            const [found, knownPlayers] = await Promise.all([transactions(context), known()]);
            const franchises = new Map([...teams].map(([id, name]) => [id, {teamName: name}]));
            return recentMoves(found, {players: knownPlayers, franchises, limit: Infinity});
        },
        render: (moves) => {
            all = moves;
            show();
        }
    });
}

// ---- All bids ----

// a run's day and time in the league's zone, from its moment, which the option's value is; else from
// MFL's text ("Wed Oct 1 11:00:00 p.m. CT 2025"), written in the zone the member picked on MFL
function runLabel(option) {
    const at = /^\d{9,}$/.test(option.value) ? Number(option.value) : mflTime(option.textContent);
    return at ? {day: dayText(at), time: clock(at).replace(":00 ", " ")} : {day: String(option.textContent).trim(), time: ""};
}

// the bids MFL awarded that have no won-bid transaction for that team and player: the commissioner
// voided them, deleting the transaction (docs/design.md)
// `players_`: the players export's promise, shared with the popup's ids
async function voided(context, period, list, players_) {
    const [found, known] = await Promise.all([transactions(context, strict), players_]);
    const wins = new Set([].concat(found && found.transaction || [])
        .filter((transaction) => transaction.type === "BBID_WAIVER" && Number(transaction.timestamp) === Number(period))
        .map((transaction) => {
            const player = known.get(transactionSides(transaction).added[0]);
            return player ? `${transaction.franchise}|${player.fullName}` : null;
        }).filter(Boolean));
    return new Set(list.filter((player) => player.won && !wins.has(`${player.won.team}|${displayName(player.name)}`)).map((player) => player.name));
}

function bidItem(bid, teams, teamHref, {won = false, tag = ""} = {}) {
    return `<li class="${won ? "fuad-run-won" : ""}">
        <span class="fuad-run-team"><a href="${esc(teamHref(bid.team))}">${esc(teams.get(bid.team) || `Team ${bid.team}`)}</a>${tag}</span>
        <span class="fuad-run-amount">$${bid.amount}<span class="fuad-meta">${esc(yearsText(bid.years))}${bid.reason ? ` · ${esc(bid.reason)}` : ""}</span></span>
    </li>`;
}

// `id`: the player's, opening the popup; null leaves the name as text
function playerBlock(player, teams, teamHref, {isVoided, id}) {
    const count = (player.won ? 1 : 0) + player.bids.length;
    const top = player.won
        ? bidItem(player.won, teams, teamHref, {won: true, tag: isVoided ? '<span class="fuad-tag fuad-tag-muted">Voided</span>' : '<span class="fuad-tag fuad-tag-accent">Won</span>'})
        : '<li class="fuad-run-none"><span class="fuad-muted">Not awarded</span></li>';
    return `<section class="fuad-panel fuad-run-player">
        <div class="fuad-run-who"><h3>${id ? `<button type="button" class="fuad-name" data-player="${esc(id)}">${esc(displayName(player.name))}</button>` : esc(displayName(player.name))}</h3><span class="fuad-meta">${esc([player.position, player.nfl, plural(count, "bid")].join(" · "))}</span></div>
        <ul class="fuad-run-bids">${top}${player.bids.map((bid) => bidItem(bid, teams, teamHref)).join("")}</ul>
    </section>`;
}

// Resolves to false, leaving MFL's page, when the page isn't one v2 can read (logged out, or changed)
export function drawAllBids({context, franchiseId, teamHref}) {
    if (franchiseId === "0000") {
        return false;
    }
    const groups = readBidRun(document.body.innerHTML);
    const select = document.querySelector("select[name=PERIOD]");
    if (!groups || !select || !select.options.length) {
        return false;
    }
    const mount = mountOn("fuad-all-bids", "fuad-all-bids-on");
    if (!mount) {
        return false;
    }
    const teams = teamNames();
    const options = [...select.options];
    const at = Math.max(0, options.findIndex((option) => option.selected));
    const period = options[at].value;
    const label = runLabel(options[at]);
    const list = runPlayers(groups);
    const bids = list.reduce((sum, player) => sum + (player.won ? 1 : 0) + player.bids.length, 0);
    // another run is MFL's own form with that run picked
    const runHref = (option) => {
        if (!option) {
            return null;
        }
        const form = select.form;
        if (form && form.action) {
            const fields = new URLSearchParams(new FormData(form));
            fields.set("PERIOD", option.value);
            return `${form.action.split("?")[0]}?${fields}`;
        }
        return `${window.location.origin}/${context.season}/processed_waivers?LEAGUE_ID=${context.leagueId}&PERIOD=${encodeURIComponent(option.value)}`;
    };
    // the list is newest first: earlier runs further down
    const earlier = runHref(options[at + 1]);
    const later = runHref(options[at - 1]);
    // drawn again as the voided bids and the players' ids arrive
    let gone = new Set();
    let ids = new Map();
    const draw = () => {
        mount.innerHTML = `${head("All bids", plural(options.length, "bid run"))}
            <div class="fuad-run-picker">
                ${earlier ? `<a class="fuad-step" href="${esc(earlier)}" aria-label="Earlier run">‹</a>` : '<span class="fuad-step" aria-hidden="true"></span>'}
                <div class="fuad-week-label"><span class="fuad-week-name">${esc(label.day)}</span><span class="fuad-label">${esc([label.time, plural(bids, "bid")].filter(Boolean).join(" · "))}</span></div>
                ${later ? `<a class="fuad-step" href="${esc(later)}" aria-label="Later run">›</a>` : '<span class="fuad-step" aria-hidden="true"></span>'}
            </div>
            ${list.length ? list.map((player) => playerBlock(player, teams, teamHref, {isVoided: gone.has(player.name), id: ids.get(player.name) || null})).join("") : '<section class="fuad-panel"><p class="fuad-muted fuad-empty">No bids in this run.</p></section>'}`;
    };
    draw();
    // one read of the players: `cached` doesn't share a load still on its way
    const known = players(context.season);
    // voided bids once the transactions arrive; without them (or MFL changed them) the run shows as MFL has it
    voided(context, period, list, known).then((found) => {
        if (found.size) {
            gone = found;
            draw();
        }
    }).catch((error) => console.warn("[fuad] couldn't check the run for voided bids:", error));
    // a name opens the player popup once v2 knows his id
    known.then((found) => {
        ids = new Map(list.map((player) => [player.name, playerIdOf(player, found)]).filter(([, id]) => id));
        if (ids.size) {
            draw();
        }
    }).catch((error) => console.warn("[fuad] couldn't load the players for the popup:", error));
    mount.addEventListener("click", (event) => {
        // another run takes this one's place in the history, so the browser's Back returns to Home
        // rather than through every run paged since
        const step = event.target.closest("a.fuad-step");
        if (step && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
            event.preventDefault();
            window.location.replace(step.href);
            return;
        }
        const name = event.target.closest("[data-player]");
        if (name && typeof window.fuadOpenPlayer === "function") {
            window.fuadOpenPlayer(name.dataset.player, {opener: name});
        }
    });
    return true;
}
