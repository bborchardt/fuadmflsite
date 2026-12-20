// What Rosters draws, as HTML: My team and each team's page, Teams, Players and Draft, from what
// rosters.js loads (rosters-model.js's sheets, pool and board).

import {FRANCHISE_PLAYER_COUNT, POSITIONS, ROOKIE_RANKED, ROSTER_MAX, SALARY_CAP, franchiseSalary, rookieBaselines, rookieSalary} from "../lib/rules.js";
import {esc} from "./html.js";
import {STAR} from "./watch.js";
import {historyLine, titles, versusLine} from "./history-model.js";
import {drafted, scalePicks, scaleRange, scaleText} from "./rosters-model.js";
import {contractYears, figure, money, valueText} from "./format.js";
import {teamPicturesMarkup, withIcon} from "./team-pictures.js";
import {teamValuesCredit, valuesCredit} from "./nfl-values-view.js";
import {pickValue} from "./nfl-values-model.js";
import {statsColumns} from "./nfl-usage-model.js";

const pts = (value) => figure(value, 1);

// Players' download, beside the search box; its label (the count) is set as the list is drawn (rosters.js)
const DOWNLOAD_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>';

// `reserve`, while the values aren't in: "loading" while they're on their way, "none" once they
// won't come. Their columns and rows are drawn all the same, so nothing moves when they're in: a quiet
// bar in a value's place while it loads, over `sample`, unseen, so its line and column measure as a
// value's will; a dash once it won't.
const notYet = (reserve, sample) => (reserve === "loading" ? `<span class="fuad-pending" aria-hidden="true">${sample}</span>` : "—");
const MONEY = "$000";
const VALUE = "0,000";
// the credit's line, held for it while the values load
const creditSpace = '<p class="fuad-meta fuad-values-credit" aria-hidden="true">&nbsp;</p>';
// an owner's spot holds a line while the owners load, for a member (they're filled in after drawing)
const ownerSpace = (owners) => (owners ? "&nbsp;" : "");

// ---- Pieces shared by My team and a team's page ----

// `worth`: the team's value by season, in dollars (team-values-model.js), shown under each season's
// cap used, the rows labelled beside the boxes
export function capPanel(sheet, worth = null, {reserve = null} = {}) {
    return `<section class="fuad-panel fuad-cap" aria-label="Cap and roster">
        <div class="fuad-cap-figures">
            <div class="fuad-cap-figure">
                <span class="fuad-label">Cap used</span>
                <span class="fuad-cap-big"><span class="${sheet.tight ? "fuad-caution" : ""}">${esc(money(sheet.capUsed))}</span><span class="fuad-meta"> of $${SALARY_CAP}</span></span>
                <span class="fuad-meta">${esc(money(sheet.salaries))} salaries + ${esc(money(sheet.penaltyTotal))} penalties</span>
            </div>
            <div class="fuad-cap-figure">
                <span class="fuad-label">Active</span>
                <span class="fuad-cap-big">${sheet.active} / ${ROSTER_MAX}</span>
                <span class="fuad-meta">${sheet.ir ? `+ ${sheet.ir} on IR` : "None on IR"}</span>
            </div>
        </div>
        ${worth || reserve ? `<div class="fuad-cap-seasons fuad-valued-seasons">
            <ol class="fuad-season-labels" aria-hidden="true"><li>Season</li><li>Cap</li><li>Value</li></ol>
            <ol class="fuad-season-boxes">${sheet.seasons.map((season, k) => `<li><span class="fuad-meta">’${String(season.season).slice(2)}</span><span class="${season.tight ? "fuad-caution" : ""}"><span class="fuad-hidden">cap used </span>${esc(money(season.used))}</span><span class="fuad-season-value${worth ? "" : " fuad-muted"}"><span class="fuad-hidden">value </span>${worth ? esc(money(worth[k])) : notYet(reserve, MONEY)}</span></li>`).join("")}</ol>
        </div>` : `<div class="fuad-cap-seasons">
            <span class="fuad-label">Used by season</span>
            <ol class="fuad-season-boxes">${sheet.seasons.map((season) => `<li><span class="fuad-meta">’${String(season.season).slice(2)}</span><span class="${season.tight ? "fuad-caution" : ""}">${esc(money(season.used))}</span></li>`).join("")}</ol>
        </div>`}
    </section>`;
}

// the roster by position, then this season's penalties as its last group. `cut` adds the cut
// columns (the member's own team). `values` (ui/nfl-values.js) adds each player's two at the end,
// under a Value label; a phone shows them in place of the salary and years when `show` is "value"
export function rosterTable(sheet, {cut, pointsLabel = "Pts", values = null, reserve = null, show = "contract"}) {
    const valued = Boolean(values || reserve);
    const byValue = valued && show === "value";
    const columns = (cut ? 8 : 6) + (valued ? 2 : 0);
    // on a phone, the salary and years, or the values
    const contract = byValue ? " fuad-wide" : "";
    const valueCell = byValue ? "" : " fuad-wide";
    const worth = (row, kind) => {
        if (!values) {
            return `<td class="fuad-num${valueCell} fuad-muted">${notYet(reserve, VALUE)}</td>`;
        }
        const value = values.players.get(row.id);
        const shown = value ? value[kind] : null;
        return `<td class="fuad-num${valueCell}${shown === null ? " fuad-muted" : ""}">${esc(valueText(shown))}</td>`;
    };
    const player = (row) => `<tr>
        <th scope="row" class="fuad-team">
            <button type="button" class="fuad-name" data-player="${esc(row.id)}">${esc(row.name)}</button>${row.ir ? ' <span class="fuad-tag">IR</span>' : ""}
            <span class="fuad-meta fuad-phone-only">${esc(`${row.nfl || "FA"} · bye ${row.bye || "—"} · ${pts(row.points)} pts`)}</span>
        </th>
        <td class="fuad-num${contract}">${row.rfa ? "—" : esc(money(row.salary))}</td>
        <td class="fuad-num fuad-muted${contract}">${esc(contractYears(row))}</td>
        ${cut ? `<td class="fuad-num fuad-wide">${row.cutPenalty ? esc(money(row.cutPenalty)) : "—"}</td><td class="fuad-num fuad-wide">${esc(money(row.capAfterCut))}</td>` : ""}
        <td class="fuad-mid fuad-wide">${esc(row.nfl || "FA")}</td><td class="fuad-num fuad-wide">${esc(row.bye || "—")}</td><td class="fuad-num fuad-wide">${esc(pts(row.points))}</td>${valued ? worth(row, "redraft") + worth(row, "dynasty") : ""}
    </tr>`;
    const head = `<tr><th scope="col">Player</th><th scope="col" class="fuad-num${contract}">Salary</th><th scope="col" class="fuad-num${contract}">Years</th>
        ${cut ? '<th scope="col" class="fuad-num fuad-wide">Cut penalty</th><th scope="col" class="fuad-num fuad-wide">Cap used after cut</th>' : ""}
        <th scope="col" class="fuad-mid fuad-wide">NFL</th><th scope="col" class="fuad-num fuad-wide">Bye</th><th scope="col" class="fuad-num fuad-wide">${esc(pointsLabel)}</th>${valued ? `<th scope="col" class="fuad-num fuad-col-redraft${valueCell}"><span class="fuad-value-head" aria-hidden="true">Value</span>Redraft<span class="fuad-hidden"> value</span></th><th scope="col" class="fuad-num${valueCell}">Dynasty<span class="fuad-hidden"> value</span></th>` : ""}</tr>`;
    // a group's band, with the space above it as its own row (a table row takes no margin)
    const band = (name, note, total) => `<tr class="fuad-band-gap" aria-hidden="true"><td colspan="${columns}"></td></tr>
        <tr class="fuad-group"><th scope="rowgroup"><span class="fuad-band-pos">${esc(name)}</span><span>${esc(note)}</span></th><td class="fuad-num">${byValue ? `<span class="fuad-wide">${esc(money(total))}</span>` : esc(money(total))}</td><td colspan="${columns - 2}"></td></tr>`;
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const penalties = sheet.penalties.length ? `<tbody>
        ${band("Penalties", count(sheet.penalties.length, "penalty", "penalties"), sheet.penaltyTotal)}
        ${sheet.penalties.map((penalty) => `<tr>
            <th scope="row" class="fuad-team">${esc(penalty.who)}<span class="fuad-meta">${esc([penalty.when && `Cut ${penalty.when}`, penalty.terms].filter(Boolean).join(" · "))}</span></th>
            <td class="fuad-num">${byValue ? `<span class="fuad-wide">${esc(money(penalty.amount))}</span>` : esc(money(penalty.amount))}</td><td colspan="${columns - 2}"></td>
        </tr>`).join("")}
    </tbody>` : "";
    const choice = (value, label) => `<button type="button" class="fuad-filter" aria-pressed="${show === value}" data-show="${value}">${label}</button>`;
    return `<section class="fuad-panel" aria-label="Roster">
        ${valued ? `<div class="fuad-chip-row-group fuad-chip-one fuad-roster-show" role="group" aria-label="Show"><span class="fuad-chip-row-label">Show</span>${choice("contract", "Contract")}${choice("value", "Value")}</div>` : ""}
        <div class="fuad-table-scroll"><table class="fuad-table fuad-roster${valued ? " fuad-roster-valued" : ""}">
            <thead>${head}</thead>
            ${sheet.groups.map((group) => `<tbody>
                ${band(group.position, count(group.players.length, "player", "players"), group.salary)}
                ${group.players.map(player).join("")}
            </tbody>`).join("")}
            ${penalties}
        </table></div>
    </section>`;
}

// `years` null, or a year with no rows: the picks aren't known (rosters-model.js picksOf). `values`
// (ui/nfl-values.js) adds each held pick's, by its slot once it has one (nfl-values-model.js
// pickValue), under a heading row
export function picksPanels(years, {nextYear, live, values = null, reserve = null, teams = 0}) {
    const valued = Boolean(values || reserve);
    const worth = (year, row) => {
        if (!values) {
            return `<span class="fuad-pick-value fuad-muted">${row.traded ? "" : notYet(reserve, VALUE)}</span>`;
        }
        const value = row.traded ? null : pickValue(values.picks, {year, round: row.round, slot: Number(String(row.number).split(".")[1]) || null, teams});
        return `<span class="fuad-pick-value${value === null ? " fuad-muted" : ""}">${row.traded ? "" : esc(valueText(value))}</span>`;
    };
    const heading = (year) => `<li class="fuad-pick-head" aria-hidden="true"><span>Round</span><span>${year.rows.some((row) => row.number) ? "Pick" : ""}</span><span class="fuad-pick-value">Value</span></li>`;
    return `<div class="fuad-picks">${(years || [{year: null, rows: null}]).map((year) => !year.rows ? `<section class="fuad-panel" aria-label="Draft picks">
        <h2 class="fuad-panel-heading">${year.year === null ? "" : `${year.year} `}Draft picks</h2>
        <p class="fuad-muted fuad-empty">—</p>
    </section>` : `<section class="fuad-panel" aria-label="${year.year} draft picks">
        <h2 class="fuad-panel-heading">${year.year} draft picks</h2>
        ${year.year === nextYear && live ? '<p class="fuad-meta fuad-if">If the season ended today</p>' : ""}
        <ul class="fuad-rows fuad-pick-rows${valued ? " fuad-pick-valued" : ""}">${valued ? heading(year) : ""}${year.rows.map((row) => `<li class="${row.traded ? "fuad-muted" : ""}">
            <span>Round ${row.round}</span><span class="fuad-pick-number">${esc(row.number)}</span>${valued ? worth(year.year, row) : ""}${row.note || !valued ? `<span class="fuad-meta fuad-pick-note">${esc(row.note)}</span>` : ""}
        </li>`).join("")}</ul>
    </section>`).join("")}</div>`;
}

// ---- Players ----

export const OWNER_CHIPS = ["All", "Mine", "Other teams", "Free agents"];

// on phones, so the Owner row has room for the Watching star
const SHORT_CHIPS = {"Other teams": "Others", "Free agents": "FAs"};

// `extra`: more chips at the row's end (the Rookies chip, then the Watching star)
export function chipRow(label, names, chosen, key, extra = "") {
    return `<div class="fuad-chip-row-group" role="group" aria-label="${esc(label)}">${names.map((name) => {
        const on = name === "All" ? !chosen.length : chosen.includes(name);
        const text = SHORT_CHIPS[name]
            ? `<span class="fuad-desktop-only">${esc(name)}</span><span class="fuad-phone-only">${esc(SHORT_CHIPS[name])}</span>`
            : esc(name);
        return `<button type="button" class="fuad-filter" aria-pressed="${on}" data-chip="${esc(key)}" data-value="${esc(name)}">${text}</button>`;
    }).join("")}${extra}</div>`;
}

// ---- Draft ----

export function tagsPanel(view, year) {
    const tags = POSITIONS.map((position) => ({position: position.code, top: (view.topSalaries[position.code] || []).slice(0, FRANCHISE_PLAYER_COUNT)}))
        .map((tag) => ({...tag, price: franchiseSalary(tag.top)}));
    return `<section class="fuad-panel" aria-labelledby="fuad-tags">
        <h2 class="fuad-panel-heading" id="fuad-tags">${year} franchise tags</h2>
        <div class="fuad-tags" role="group" aria-label="Tag prices">${tags.map((tag, i) => `<button type="button" class="fuad-tag-tile" aria-expanded="false" aria-controls="fuad-tag-${i}">
            <span class="fuad-label">${esc(tag.position)}</span><span class="fuad-tag-price">$${tag.price}</span>
        </button>`).join("")}</div>
        ${tags.map((tag, i) => `<ol class="fuad-tag-top" id="fuad-tag-${i}" hidden>${tag.top.map((player) => `<li><span>${esc(player.fullName)}</span><span class="fuad-meta">${esc(money(player.salary))}</span></li>`).join("")}</ol>`).join("")}
    </section>`;
}

const teamLink = (id, name) => `<a href="#rosters-teams/${esc(id)}">${esc(name)}</a>`;

// `order` null: not known (rosters.js)
export function orderPanel(order, year, {final}) {
    if (!order) {
        return `<section class="fuad-panel" aria-labelledby="fuad-order">
        <h2 class="fuad-panel-heading" id="fuad-order">${year} draft order</h2>
        <p class="fuad-muted fuad-empty">—</p>
    </section>`;
    }
    const list = (rows) => `<ol class="fuad-rows fuad-order">${rows.map((row) => `<li>
            <span class="fuad-seed">${row.pick || ""}</span>
            <span class="fuad-row-text"><span class="fuad-row-title">${teamLink(row.id, row.name)}</span><span class="fuad-meta">${esc(row.why)}</span>
                ${(row.traded || []).map((line) => `<span class="fuad-caution fuad-traded">${esc(line)}</span>`).join("")}</span>
        </li>`).join("")}</ol>`;
    // the playoff teams' picks aren't numbered until the playoffs are played: they get a group of their own
    const open = order.findIndex((row) => !row.pick);
    const picks = (first, last) => first === last ? `Pick ${first}` : `Picks ${first}–${last}`;
    const groups = open < 0 ? list(order)
        : `${open ? `<h3 class="fuad-label fuad-subhead">${picks(1, open)} · out of the playoffs</h3>${list(order.slice(0, open))}` : ""}
        <h3 class="fuad-label fuad-subhead">${picks(open + 1, order.length)} · by playoff finish</h3>${list(order.slice(open))}`;
    return `<section class="fuad-panel" aria-labelledby="fuad-order">
        <h2 class="fuad-panel-heading" id="fuad-order">${year} draft order</h2>
        ${final ? "" : '<p class="fuad-meta fuad-if">If the season ended today</p>'}
        ${order.some((row) => !row.traded) ? '<p class="fuad-meta">Traded picks —</p>' : ""}
        ${groups}
    </section>`;
}

// `baselines` (rules.js rookieBaselines) null: the scale isn't known, so a pick shows none
export function boardPanel(board, {year, viewer, before, open, baselines}) {
    return `<section class="fuad-panel" aria-labelledby="fuad-board">
        <h2 class="fuad-panel-heading" id="fuad-board">${year} rookie draft</h2>
        <div class="fuad-rounds" style="--fuad-picks: ${Math.max(0, ...board.map((round) => round.picks.length))}">${board.map((round) => `<div class="fuad-round">
            <button type="button" class="fuad-round-toggle" aria-expanded="${open(round.round)}" aria-controls="fuad-round-${round.round}"><span>Round ${round.round}</span><span class="fuad-meta" aria-hidden="true">${open(round.round) ? "Hide" : "Show"}</span></button>
            <ul class="fuad-rows fuad-board-picks" id="fuad-round-${round.round}"${open(round.round) ? "" : " hidden"}>${round.picks.map((pick) => `<li class="${pick.team === viewer ? "fuad-row-mine" : ""}">
                <span class="fuad-meta">${esc(pick.number)}</span>
                ${before
                    ? `<span class="fuad-row-text"><span class="fuad-row-title">${teamLink(pick.team, pick.teamName)}</span>${pick.from ? `<span class="fuad-caution">from ${esc(pick.from)}</span>` : ""}</span><span class="fuad-meta">${baselines ? esc(scaleRange(pick.overall, baselines)) : ""}</span>`
                    : `<span class="fuad-row-text"><span class="fuad-row-title">${pick.player ? `<button type="button" class="fuad-name" data-player="${esc(pick.player.id)}">${esc(pick.player.name)}</button> <span class="fuad-meta">${esc(pick.player.position)}</span>` : "—"}</span><span class="fuad-meta">${teamLink(pick.team, pick.teamName)}</span></span><span class="fuad-num">${pick.salary === null ? "—" : esc(money(pick.salary))}</span>`}
            </li>`).join("")}</ul>
        </div>`).join("")}</div>
    </section>`;
}

export function myPicksPanel(board, {viewer, year, baselines}) {
    const mine = board.flatMap((round) => round.picks).filter((pick) => pick.team === viewer);
    return `<section class="fuad-panel" aria-labelledby="fuad-my-picks">
        <h2 class="fuad-panel-heading" id="fuad-my-picks">Your ${year} picks</h2>
        ${mine.length ? `<ul class="fuad-rows fuad-my-picks">${mine.map((pick) => `<li><span class="fuad-pick-number">${esc(pick.number)}</span>
            <span class="fuad-row-text"><span>${baselines ? esc(scaleText(pick.overall, baselines)) : ""}</span>${pick.from ? `<span class="fuad-caution">from ${esc(pick.from)}</span>` : ""}</span></li>`).join("")}</ul>`
            : '<p class="fuad-muted fuad-empty">No picks this year.</p>'}
    </section>`;
}

// `note`: where a ranked scale's first picks come from (scaleNote)
// `year`: the draft it prices
export function scalePanel(baselines, year, note = "") {
    if (!baselines) {
        return `<section class="fuad-panel fuad-scale" aria-labelledby="fuad-scale">
        <h2 class="fuad-panel-heading" id="fuad-scale">${year} rookie scale</h2>
        <p class="fuad-muted fuad-empty">Couldn’t load the trade deadline salaries the rookie scale is set from.</p>
    </section>`;
    }
    const rows = scalePicks(baselines);
    const said = note ? `<p class="fuad-meta fuad-scale-note">${esc(note)}</p>` : "";
    return `<section class="fuad-panel fuad-scale" aria-labelledby="fuad-scale">
        <button type="button" class="fuad-scale-toggle fuad-phone-only" aria-expanded="false" aria-controls="fuad-scale-table">
            <span class="fuad-panel-heading" id="fuad-scale">${year} rookie scale</span><span class="fuad-meta fuad-scale-summary">Pick 1: ${esc(scaleText(1, baselines))}</span>
        </button>
        <h2 class="fuad-panel-heading fuad-desktop-only">${year} rookie scale</h2>
        <div class="fuad-table-scroll fuad-scale-table" id="fuad-scale-table" hidden>${said}<table class="fuad-table">
            <thead><tr><th scope="col">Pick</th>${POSITIONS.map((position) => `<th scope="col" class="fuad-num">${position.code}</th>`).join("")}</tr></thead>
            <tbody>${rows.map((pick) => `<tr><th scope="row">${pick}</th>${POSITIONS.map((position) => `<td class="fuad-num">$${rookieSalary(baselines[position.code], pick)}</td>`).join("")}</tr>`).join("")}</tbody>
        </table></div>
    </section>`;
}

// A ranked scale's source, by franchiseView's phase (tags): the deadline before the draft's
// snapshot, or salaries as they stand where there's none yet. "" for a scale of fixed amounts.
export function scaleNote(tags, season) {
    if (!ROOKIE_RANKED || !tags) {
        return "";
    }
    const deadline = tags.phase === "previous" ? season - 1 : season;
    const ranks = POSITIONS.map((position) => `${position.code}${position.rookieRank}`);
    const from = `Pick 1 is paid the ${ranks.slice(0, -1).join(", ")}${ranks.length > 1 ? " and " : ""}${ranks[ranks.length - 1]} salaries`;
    if (tags.phase === "projected") {
        return `${from} as they stand now, until the ${deadline} trade deadline sets them.`;
    }
    if (tags.missing) {
        return `${from} as they stand now: there’s no snapshot from the ${deadline} trade deadline.`;
    }
    const short = POSITIONS.filter((position) => (tags.topSalaries[position.code] || []).length < position.rookieRank).map((position) => position.code);
    return `${from} at the ${deadline} trade deadline.${short.length ? ` ${short.join(", ")} had fewer under contract, so ${short.length > 1 ? "they start" : "it starts"} at $1.` : ""}`;
}

// ---- A team's page and Teams ----

// a team in My team's layout, headed by its picture, name, owner (filled in for anyone logged in,
// fillOwners) and record. `fromTeams`: opened from Teams (the browser's Back and the Teams view lead out), where
// `tradeHref` is Propose a trade, on another team's page for a member logged in
// `worth`: the teams' values (rosters.js teamWorth), or null while there are none to show, `reserve`
// their place meanwhile (notYet); `show` the roster's phone choice, its salaries or its values.
// `owners`: the owner will be filled in; `historyLines`: the lines the record will take, held for them
export function teamMarkup({sheet, picks, live, own, fromTeams, tradeHref, season, worth = null, reserve = null, show = "contract", owners = false, historyLines = 1}) {
    const {banner, icon} = teamPicturesMarkup(sheet.id);
    return `
<div class="fuad-team-head">
    ${banner}${icon}
    <div class="fuad-team-title">
        <h2 class="fuad-team-name">${esc(sheet.name)}</h2>
        <div class="fuad-meta fuad-owner" data-owner="${esc(sheet.id)}">${ownerSpace(owners)}</div>
        <div class="fuad-meta fuad-history" data-history>${"<span>&nbsp;</span>".repeat(historyLines)}</div>
    </div>
    ${fromTeams && tradeHref ? `<a class="fuad-cta" href="${esc(tradeHref)}">Propose a trade</a>` : ""}
</div>
${capPanel(sheet, (worth && worth.byTeam.get(sheet.id)) || null, {reserve: worth ? "none" : reserve})}
${rosterTable(sheet, {cut: own, pointsLabel: live ? "Pts" : `${season - 1} pts`, values: worth && worth.values, reserve, show})}
<div class="fuad-picks-mount">${picksPanels(picks, {nextYear: season + 1, live, values: worth && worth.values, reserve, teams: worth ? worth.teams : 0})}</div>
${worth ? teamValuesCredit(worth.values) : reserve ? creditSpace : ""}`;
}

// Each team's owner, and on a team's page their email, filled into the page's [data-owner] spots.
// They're for whoever is logged in only and are never part of a saved copy (store.js), which could be
// shown to whoever opens the page next on that device, so they're filled in after it's drawn.
export function fillOwners(root, owners) {
    for (const spot of root.querySelectorAll("[data-owner]")) {
        const owner = owners.get(spot.getAttribute("data-owner"));
        if (!owner) {
            // the line held for it (ownerSpace) goes
            spot.innerHTML = "";
            continue;
        }
        const emails = spot.hasAttribute("data-name-only") ? [] : owner.emails;
        spot.innerHTML = [esc(owner.name), ...emails.map((email) => `<a href="mailto:${esc(encodeURI(email))}">${esc(email)}</a>`)].join(" · ");
    }
}

// {team: {name, emails}} from MFL's league export, which names owners only to someone logged in; an
// owner may give more than one address
export function ownersOf(league) {
    const owners = new Map();
    for (const team of [].concat(((league || {}).franchises || {}).franchise || [])) {
        const name = team && typeof team.owner_name === "string" ? team.owner_name.trim() : "";
        const emails = (team && typeof team.email === "string" ? team.email : "").split(/[\s,;]+/)
            .filter((email) => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email));
        if (team && team.id && name) {
            owners.set(team.id, {name, emails});
        }
    }
    return owners;
}

// the team's all-time record and titles, then on another team's page the viewer's record against it
export function historyMarkup(teamId, {career, champions, mine}) {
    return [historyLine(career[teamId], titles(champions, career)[teamId]), versusLine(mine && mine[teamId])]
        .filter(Boolean).map((line) => `<span>${esc(line)}</span>`).join("");
}

const capBar = (team, viewer) => `<span class="fuad-power-bar" aria-hidden="true"><span class="${team.id === viewer ? "fuad-bar-mine" : ""}" style="width: ${Math.min(100, Math.round(team.capUsed / SALARY_CAP * 100))}%"></span></span>`;

// every team by cap used: rows on phones, a table with the later seasons on desktop. With `worth`
// (rosters.js teamWorth), each season's cap used and value as two labelled rows, a team's figures
// in one block
const yearText = (season) => `’${String(season).slice(2)}`;

function valuedTeamsMarkup(list, {viewer, worth, reserve, owners}) {
    const seasons = list[0] ? list[0].seasons.map((entry) => entry.season) : [];
    const picksYear = list[0] ? list[0].picksYear : "";
    const cap = (entry) => `<span class="${entry.tight ? "fuad-caution" : ""}">${esc(money(entry.used))}</span>`;
    const roster = (team) => `${team.active} / ${ROSTER_MAX}${team.ir ? ` + ${team.ir}` : ""}`;
    // a team's values, or what holds their place (notYet), a season each
    const valuesOf = (team) => {
        const values = worth && worth.byTeam.get(team.id);
        return seasons.map((season, k) => (values ? {text: esc(money(values[k])), muted: ""} : {text: notYet(worth ? "none" : reserve, MONEY), muted: " fuad-muted"}));
    };
    return `<section class="fuad-panel" aria-label="Teams by cap used">
    <ul class="fuad-rows fuad-team-list fuad-phone-only">${list.map((team) => {
        const values = valuesOf(team);
        return `<li class="${team.id === viewer ? "fuad-row-mine" : ""}">
        <a class="fuad-team-row" href="#rosters-teams/${esc(team.id)}">
            <span class="fuad-row-title">${withIcon(team.id, `${esc(team.name)}<span class="fuad-meta fuad-owner" data-owner="${esc(team.id)}" data-name-only>${ownerSpace(owners)}</span>`)}</span>
            <span class="fuad-meta">${team.picksYear} picks ${esc(team.picksLine)} · ${roster(team)}${team.ir ? " IR" : ""}</span>
            <span class="fuad-season-grid"><span></span>${seasons.map((season) => `<span class="fuad-season-year">${yearText(season)}</span>`).join("")}
                <span class="fuad-season-label">Cap</span>${team.seasons.map(cap).join("")}
                <span class="fuad-season-label">Value</span>${values.map((value) => `<span class="fuad-season-value${value.muted}">${value.text}</span>`).join("")}</span>
        </a></li>`;
    }).join("")}</ul>
    <div class="fuad-table-scroll fuad-desktop-only"><table class="fuad-table fuad-teams fuad-teams-valued">
        <thead><tr><th scope="col">Team</th><th scope="col"><span class="fuad-hidden">Figure</span></th>${seasons.map((season) => `<th scope="col" class="fuad-num">${yearText(season)}</th>`).join("")}<th scope="col" class="fuad-num">${picksYear} picks</th><th scope="col" class="fuad-num">Roster</th><th scope="col"><span class="fuad-hidden">Open</span></th></tr></thead>
        ${list.map((team) => {
            const mine = team.id === viewer ? " fuad-row-mine" : "";
            const href = `#rosters-teams/${esc(team.id)}`;
            const values = valuesOf(team);
            return `<tbody class="fuad-team-pair">
            <tr class="fuad-row-link${mine}" data-href="${href}">
                <th scope="rowgroup" rowspan="2" class="fuad-team">${withIcon(team.id, `<a href="${href}">${esc(team.name)}</a><span class="fuad-meta fuad-owner" data-owner="${esc(team.id)}" data-name-only>${ownerSpace(owners)}</span>`)}</th>
                <th scope="row" class="fuad-row-label">Cap</th>${team.seasons.map((entry) => `<td class="fuad-num">${cap(entry)}</td>`).join("")}
                <td class="fuad-num" rowspan="2">${esc(team.picksLine)}</td><td class="fuad-num" rowspan="2">${roster(team)}</td><td class="fuad-chevron" rowspan="2" aria-hidden="true">›</td>
            </tr>
            <tr class="fuad-row-link fuad-value-row${mine}" data-href="${href}">
                <th scope="row" class="fuad-row-label">Value</th>${values.map((value) => `<td class="fuad-num${value.muted}">${value.text}</td>`).join("")}
            </tr></tbody>`;
        }).join("")}
    </table></div>
    ${worth ? teamValuesCredit(worth.values) : creditSpace}
</section>`;
}

// `reserve`: the values' place while they aren't in (notYet); `owners`: as teamMarkup's
export function teamsMarkup(list, {viewer, season, worth = null, reserve = null, owners = false}) {
    if (worth || reserve) {
        return valuedTeamsMarkup(list, {viewer, worth, reserve, owners});
    }
    const later = list[0] ? list[0].seasons.slice(1) : [];
    return `<section class="fuad-panel" aria-label="Teams by cap used">
    <ul class="fuad-rows fuad-team-list fuad-phone-only">${list.map((team) => `<li class="${team.id === viewer ? "fuad-row-mine" : ""}">
        <a class="fuad-team-row" href="#rosters-teams/${esc(team.id)}">
            <span class="fuad-team-line"><span class="fuad-row-title">${withIcon(team.id, `${esc(team.name)}<span class="fuad-meta fuad-owner" data-owner="${esc(team.id)}" data-name-only>${ownerSpace(owners)}</span>`)}</span><span class="fuad-figure ${team.tight ? "fuad-caution" : ""}">${esc(money(team.capUsed))}</span></span>
            ${capBar(team, viewer)}
            <span class="fuad-meta">${team.picksYear} picks ${esc(team.picksLine)} · ${team.active} / ${ROSTER_MAX}${team.ir ? ` + ${team.ir} IR` : ""}</span>
        </a></li>`).join("")}</ul>
    <div class="fuad-table-scroll fuad-desktop-only"><table class="fuad-table fuad-teams">
        <thead><tr><th scope="col">Team</th><th scope="col">Cap used</th><th scope="col" class="fuad-num">${list.length ? list[0].picksYear : season + 1} picks</th>
            ${later.map((entry) => `<th scope="col" class="fuad-num">’${String(entry.season).slice(2)}</th>`).join("")}<th scope="col" class="fuad-num">Roster</th><th scope="col"><span class="fuad-hidden">Open</span></th></tr></thead>
        <tbody>${list.map((team) => `<tr class="fuad-row-link${team.id === viewer ? " fuad-row-mine" : ""}" data-href="#rosters-teams/${esc(team.id)}">
            <th scope="row" class="fuad-team">${withIcon(team.id, `<a href="#rosters-teams/${esc(team.id)}">${esc(team.name)}</a><span class="fuad-meta fuad-owner" data-owner="${esc(team.id)}" data-name-only>${ownerSpace(owners)}</span>`)}</th>
            <td><span class="fuad-power-cell">${capBar(team, viewer)}<span class="${team.tight ? "fuad-caution" : ""}">${esc(money(team.capUsed))}</span></span></td>
            <td class="fuad-num">${esc(team.picksLine)}</td>
            ${team.seasons.slice(1).map((entry) => `<td class="fuad-num ${entry.tight ? "fuad-caution" : "fuad-muted"}">${esc(money(entry.used))}</td>`).join("")}
            <td class="fuad-num">${team.active} / ${ROSTER_MAX}${team.ir ? ` + ${team.ir}` : ""}</td>
            <td class="fuad-chevron" aria-hidden="true">›</td>
        </tr>`).join("")}</tbody>
    </table></div>
</section>`;
}

// ---- Players ----

// the two value columns, under one Value heading
const VALUE_KEYS = ["redraft", "dynasty"];

// the table's columns, the two a phone shows, and the Years left chips: before the season last
// season's points, no projections, and free agents' own chip. `values`: the players' values are
// shown, a phone's two columns theirs when `show` is "value". `show` is what the Show row has picked,
// as it's shown (rosters.js): "points", "value" or "contract" a phone's two columns (a desktop's
// table has them all); "stats" the Stats table, from `stats` (the usage file's season) for the
// `positions` picked, with the season's expected points (none before week 1, as Pts is last season's
// and the rules this one's)
export function playerLayout({before, season, values = null, show = "points", stats = null, positions = []}) {
    const yearChips = before ? ["All", "FA", "1", "2", "3", "4", "5"] : ["All", "1", "2", "3", "4", "5"];
    if (show === "stats" && stats) {
        const {set, usage, advanced} = statsColumns(positions);
        const figures = [...usage, ...advanced];
        const lead = [["name", "Player"], ...(before ? [] : [["projected", "Proj"]]), ["points", before ? `${season - 1} pts` : "Pts"], ...(before ? [] : [["expPts", "Exp pts"]])];
        return {
            columns: [...lead, ...figures.map(({key, label}) => [key, label])],
            phoneKeys: [...lead.map(([key]) => key).filter((key) => key === "points" || key === "expPts"), ...figures.map(({key}) => key)],
            stats: {season: stats.season, set, lead: lead.length, usage: usage.length, advanced: advanced.length,
                formats: new Map(figures.map(({key, format}) => [key, format]))},
            yearChips, values
        };
    }
    return {
        columns: [["name", "Player"], ...(before ? [] : [["projected", "Proj"]]), ["points", before ? `${season - 1} pts` : "Pts"], ["salary", "Salary"], ["years", "Years"],
            ...(values ? [["redraft", "Redraft"], ["dynasty", "Dynasty"]] : []), ["owner", "Team", false]],
        phoneKeys: values && show === "value" ? VALUE_KEYS : show === "contract" ? ["salary", "years"] : before ? ["points", "salary"] : ["projected", "points"],
        yearChips,
        values
    };
}

const onPhone = (key, phoneKeys) => (key === "name" || phoneKeys.includes(key) ? "" : " fuad-wide");

// Players' frame: the search, the chips' place, the table's head; its rows come from playerRows. With
// values, the two value columns sit under a Value label (desktop: a phone has picked them with Show),
// drawn from the first's cell, as a second header row would leave the fixed layout without their
// widths; and the credit FantasyCalc's terms ask for goes under the table. The headings are drawn
// twice: the copy above the table stays at the window's top as the page scrolls (the table's own,
// unseen, are the ones a screen reader and the keyboard use), and under a desktop's Stats a scrollbar stays at the window's foot (rosters.js keeps
// both in step), as a box that scrolls sideways can't have headings that stay in the window's sight
export function playersFrame({columns, phoneKeys, values, stats}, text) {
    const heads = `${stats ? statsGroups(columns, phoneKeys, stats) : ""}<tr>${columns.map(([key, label, sortable = true]) => {
        const numeric = key === "name" || key === "owner" ? "" : " fuad-num";
        const over = key === VALUE_KEYS[0] ? '<span class="fuad-value-head" aria-hidden="true">Value</span>' : "";
        const said = VALUE_KEYS.includes(key) ? '<span class="fuad-hidden"> value</span>' : "";
        return `<th scope="col" class="fuad-col-${key}${onPhone(key, phoneKeys)}${numeric}${pinned(key, stats)}">${over}${sortable ? `<button type="button" class="fuad-sort" data-sort="${key}">${esc(label)}${said}<span class="fuad-sort-mark" aria-hidden="true"></span></button>` : esc(label)}</th>`;
    }).join("")}</tr>`;
    const tableClass = `fuad-table fuad-player-table${values && !stats ? " fuad-valued" : ""}${stats ? " fuad-stats-table" : ""}`;
    return `
<section class="fuad-panel fuad-players">
    <div class="fuad-find-row"><label class="fuad-find"><span class="fuad-hidden">Find a player</span><input type="search" placeholder="Find a player" autocomplete="off" value="${esc(text)}"></label><button type="button" class="fuad-download">${DOWNLOAD_ICON}</button></div>
    <div class="fuad-chips-block"></div>
    <div class="fuad-players-block"><div class="fuad-players-head" aria-hidden="true" data-follows><table class="${tableClass}"><thead>${heads.replace(/<button /g, '<button tabindex="-1" ')}</thead></table></div>
    <div class="fuad-table-scroll fuad-players-scroll${stats ? " fuad-stats-scroll" : ""}"><table class="${tableClass}">
        <thead>${heads}</thead>
        <tbody></tbody>
    </table></div><div class="fuad-players-bar" aria-hidden="true" hidden><div></div></div></div>
    <p class="fuad-muted fuad-empty fuad-none" hidden>No players match. <button type="button" class="fuad-quiet-link" data-show-all>Show all</button></p>
    ${stats ? STATS_CREDIT : values ? valuesCredit(values, {format: values.format}) : ""}
</section>`;
}

// the Stats table's player stays as it scrolls
const pinned = (key, stats) => (stats && key === "name" ? " fuad-pin" : "");

// the Stats table's group headings, over the usage and advanced figures; empty over the columns
// before them, each shown where its column is
function statsGroups(columns, phoneKeys, {season, set, lead, usage, advanced}) {
    const empty = columns.slice(0, lead).map(([key]) => `<td class="fuad-col-${key}${onPhone(key, phoneKeys)}${pinned(key, true)}"></td>`).join("");
    const group = (count, name) => (count ? `<th scope="colgroup" colspan="${count}" class="fuad-stats-group"><span class="fuad-label">${esc(`${season} ${name} · ${set === "All" ? "All positions" : set}`)}</span></th>` : "");
    return `<tr class="fuad-stats-groups">${empty}${group(usage, "usage")}${group(advanced, "advanced")}</tr>`;
}

// as the player popup credits them (ui/nfl-usage-view.js)
const STATS_CREDIT = '<p class="fuad-meta fuad-stats-credit">Stats: <a href="https://github.com/nflverse/nflverse-data" target="_blank" rel="noopener">nflverse</a>, Next Gen Stats, PFR, FTN · Exp: <a href="https://github.com/ffverse/ffopportunity" target="_blank" rel="noopener">ffverse</a></p>';

function playerCell(player, key, {phoneKeys, before, stats, sorted}) {
    // the sorted column the brightest, the years and team muted (a desktop's, fuad.css)
    const phone = onPhone(key, phoneKeys) + (key === sorted ? " fuad-sorted" : "") + (key === "owner" || key === "years" ? " fuad-player-aside" : "");
    if (stats && (key === "expPts" || stats.formats.has(key))) {
        const value = player.stats ? player.stats.figures[key] : null;
        const known = value !== null && value !== undefined && !Number.isNaN(value);
        const below = known && player.stats.below.has(key) ? " fuad-below" : "";
        return `<td class="fuad-num${known ? below : " fuad-muted"}${phone}">${known ? esc(key === "expPts" ? value.toFixed(1) : stats.formats.get(key)(value)) : "—"}</td>`;
    }
    switch (key) {
        case "name": {
            // the money and years not repeated beside a phone's Salary and Years columns
            const contract = player.fa ? "Free agent" : player.rfa ? "RFA" : phoneKeys.includes("years") ? "" : `${before ? "" : `${money(player.salary)} · `}${contractYears(player)}`;
            return `<th scope="row" class="fuad-team${pinned("name", stats)}"><button type="button" class="fuad-name" data-player="${esc(player.id)}">${esc(player.name)}</button>
    <span class="fuad-meta fuad-phone-only">${esc([player.position, player.nfl, contract, player.fa ? "" : player.ownerName].filter(Boolean).join(" · "))}</span>
    <span class="fuad-meta fuad-desktop-meta">${esc([player.position, player.nfl, !stats && player.bye ? `Bye ${player.bye}` : ""].filter(Boolean).join(" · "))}</span></th>`;
        }
        case "projected": return `<td class="fuad-num${phone}">${esc(figure(player.projected, 1))}</td>`;
        case "points": return `<td class="fuad-num${phone}${stats ? " fuad-col-points" : ""}">${esc(pts(player.points))}</td>`;
        case "salary": return `<td class="fuad-num${phone}">${player.salary === null ? "—" : esc(money(player.salary))}</td>`;
        case "years": return player.fa && !before ? `<td class="fuad-num fuad-muted${phone}">—</td>` : `<td class="fuad-num${phone}">${player.fa ? "UFA" : player.rfa ? "RFA" : esc(contractYears(player))}</td>`;
        case "redraft":
        case "dynasty": return `<td class="fuad-num${player[key] === null ? " fuad-muted" : ""}${phone}">${esc(valueText(player[key]))}</td>`;
        default: return `<td class="${phone}">${esc(player.ownerName)}</td>`;
    }
}

// the players shown, the viewer's own marked
export function playerRows(shown, {columns, phoneKeys, stats}, {before, viewer, sorted = null}) {
    return shown.map((player) => `<tr class="${player.owner && player.owner === viewer ? "fuad-row-mine" : ""}">${columns.map(([key]) => playerCell(player, key, {phoneKeys, before, stats, sorted})).join("")}</tr>`).join("");
}

// the filter chips, `positions` the league's (lib/rules.js lineupPositions); the Owner row has Mine and the Watching star only for a member logged in.
// The Show row: a phone's picks its two number columns (points, values with `values`, or contract) or
// the Stats table (with `stats`); a desktop's (`wide`) the whole table or Stats. `shown`: what's shown
// (rosters.js); `note`: Stats are shown for all positions, which a position picked adds to;
// `rookies`: the season's class is listed (MFL's rookie mark), for the Rookies chip
export function playerChips(state, {positions, yearChips, viewer, watched, rookies = false, values = false, stats = false, wide = false, shown = state.show || "points", note = false}) {
    const choices = wide ? [["contract", "Contract"], ...(stats ? [["stats", "Stats"]] : [])]
        : [["points", "Points"], ...(values ? [["value", "Value"]] : []), ["contract", "Contract"], ...(stats ? [["stats", "Stats"]] : [])];
    const pressed = (key) => (wide ? (key === "stats") === (shown === "stats") : key === shown);
    const show = choices.length > 1
        ? `<div class="fuad-chip-row-group fuad-chip-one fuad-show-row" role="group" aria-label="Show"><span class="fuad-label fuad-chip-row-label" aria-hidden="true">Show</span>${choices.map(([key, label]) => `<button type="button" class="fuad-filter" aria-pressed="${pressed(key)}" data-show="${key}">${label}</button>`).join("")}${note ? '<span class="fuad-meta fuad-show-note">Pick a position for more detailed stats.</span>' : ""}</div>`
        : "";
    const star = viewer && watched ? `<button type="button" class="fuad-filter fuad-star-chip" aria-pressed="${state.watching}" data-chip="watching" data-value="Watching" aria-label="Watching" title="Watching">${STAR}</button>` : "";
    // left on, it stays to be turned off
    const rookie = rookies || state.rookies ? `<button type="button" class="fuad-filter" aria-pressed="${Boolean(state.rookies)}" data-chip="rookies" data-value="Rookies">Rookies</button>` : "";
    return chipRow("Position", ["All", ...positions], state.positions, "positions")
        + chipRow("Years left", yearChips, state.years, "years")
        + chipRow("Owner", viewer ? OWNER_CHIPS : OWNER_CHIPS.filter((name) => name !== "Mine"), state.owners, "owners", rookie + star)
        + show;
}

// ---- Draft ----

// the site's own draft: before it, the board (and the viewer's picks); after, next year's order and
// the results, whose rounds start closed on phones in season. `tags`: franchise tag prices, if had.
// The rookie scale is the next draft's, set from the same deadline as `tags`: a ranked one isn't known
// without them.
export function draftMarkup({board, before, tags, order, viewer, season, phone}) {
    const done = drafted(board);
    const tagYear = tags && tags.phase === "previous" ? season : season + 1;
    const baselines = rookieBaselines(tags ? tags.topSalaries : null);
    const parts = [];
    if (tags && !(before && done)) {
        parts.push(tagsPanel(tags, tagYear));
    }
    if (before && !done) {
        if (viewer) {
            parts.push(myPicksPanel(board, {viewer, year: season, baselines}));
        }
        parts.push(boardPanel(board, {year: season, viewer, before: true, open: () => true, baselines}));
    } else {
        if (!before && order) {
            parts.push(orderPanel(order.rows, season + 1, {final: order.final}));
        }
        parts.push(boardPanel(board, {year: season, viewer, before: false, open: (round) => !before ? !phone : round === 1, baselines}));
    }
    // without the tags, the draft it prices is the site's own until it's made or the season starts
    parts.push(scalePanel(baselines, tags ? tagYear : !before || done ? season + 1 : season, scaleNote(tags, season)));
    return parts.join("");
}
