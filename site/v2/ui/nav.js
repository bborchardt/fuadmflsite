// The five sections and their views: where each goes, and which pages belong to it. A view that v2
// has rebuilt lives on the home page under its own # (`#league-standings`); until then it's the
// nearest MFL page or home page tab.

import {ROUTES, routesMatch} from "./routes.js";

// MFL picks a home page tab by its position in the URL's #, as in a link kept from v1
const TABS = {Main: 0, Standings: 1, Transactions: 2, Contracts: 3, Calendar: 4, Commish: 5, Links: 6};

// the views v2 draws itself, on the home page
export const REBUILT = ["Home", "League/Scores", "League/Standings", "League/Power", "League/Winners", "Rosters/My team", "Rosters/Teams", "Rosters/Players", "Rosters/Draft"];

// A link to a screen that starts on a player (Rosters' popup's Drop or IR, IR's Drop him instead):
// `#player-<id>` after MFL's page's address, `/player-<id>` after a home page view's #
export const playerHref = (href, playerId) => href && `${href}${href.includes("#") ? "/" : "#"}player-${encodeURIComponent(playerId)}`;

// The player such a link asks a screen to start on, if it's asked of this screen: `view` is its home
// page view (`moves-drop`), or null on MFL's page. Taken out of the address once read, the view kept.
export function askedPlayer(view = null, browser = globalThis) {
    const {location, history} = browser;
    const found = location.hash.match(/^#(?:([^/]+)\/)?player-(\d+)$/);
    if (!found || (found[1] || null) !== view) {
        return null;
    }
    history.replaceState(view ? history.state : null, "", location.pathname + location.search + (view ? `#${view}` : ""));
    return found[2];
}

// Trades' proposal on the home page, a page under Trades' list (`#moves-trades/0002`): the team, and a
// counter (`/counter-1003`, kept in the address, as a fresh read needs it) or a player to start with
// (`/player-14783`, Rosters' popup's Propose a trade, taken out once read); null for the list itself
export function askedProposal(hash) {
    const found = String(hash || "").match(/^#moves-trades\/(\d{4})(?:\/(counter|player)-(\d+))?$/);
    return found ? {partner: found[1], counter: found[2] === "counter" ? found[3] : null, player: found[2] === "player" ? found[3] : null} : null;
}

// a proposal with `partner` under Trades' list `href`: on the home page as a page under it, else MFL's
// proposal page; `then`: "counter-1003" or "player-14783"
export function proposalHref(href, {franchiseId, partner, then = ""}) {
    if (href.includes("#")) {
        return `${href}/${partner}${then ? `/${then}` : ""}`;
    }
    return `${href}&FRANCHISE=${franchiseId},${partner}${then ? `#${then}` : ""}`;
}

// and a member's own screens that write (here.js): Lineup and Moves › Add, Drop, IR and Trades, its
// proposals included; the commissioner's view and a logged-out one stay MFL's
export function rebuiltFor(franchiseId) {
    return franchiseId && franchiseId !== "0000" ? [...REBUILT, "Lineup", "Moves/Add", "Moves/Drop", "Moves/IR", "Moves/Trades"] : REBUILT;
}

// The MFL page each rebuilt view replaces, which its "Couldn't load" offers as Basic view; none for
// Winners and Players, which MFL has no page for. `base` is the season's (`https://…/2026`), `team`
// a team's id for a team's page.
const BASIC = {"League/Scores": "ajax_ls", "League/Standings": "standings", "League/Power": "options?O=101",
    "Rosters/Teams": "options?O=07", "Rosters/Team": "options?O=07&F=", "Rosters/Draft": "options?O=17"};
export function basicHref(name, {base, leagueId, team = ""}) {
    const path = BASIC[name];
    if (!path) {
        return null;
    }
    const [page, query = ""] = path.split("?");
    const params = new URLSearchParams(query);
    params.set("L", leagueId);
    if (params.has("F")) {
        params.set("F", team);
    }
    return `${base}/${page}?${params}`;
}

// MFL sends anyone logged out from these to its login screen; v2 draws its own page for each instead,
// saying what logging in is for
export const NEEDS_LOGIN = {
    "Lineup": "set your lineup",
    "Moves/Add": "make moves",
    "Moves/Drop": "make moves",
    "Moves/Trades": "make moves",
    "Moves/IR": "make moves",
    "Rosters/My team": "see your team"
};

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

// Home isn't `#home`: that's the id of MFL's page body on the home page, and browsers scroll to it,
// past the frame (Safari even with a scroll margin)
export function viewHash(section, view) {
    return section === "Home" && !view ? "#home-page" : `#${slug(section)}${view ? `-${slug(view)}` : ""}`;
}

// `rebuilt` lists the "Section" or "Section/View" names v2 draws itself
export function sections({base, leagueId, franchiseId, rebuilt = []}) {
    const page = (path) => `${base}/${path}${path.includes("?") ? "&" : "?"}L=${leagueId}`;
    const option = (code, extra = "") => `${base}/options?L=${leagueId}&O=${code}${extra}`;
    const tab = (name) => `${base}/home/${leagueId}#${TABS[name]}`;
    const member = franchiseId && franchiseId !== "0000";
    // `after` is where a view's login page leads once logged in
    const own = (href, sectionName, viewName) => {
        const name = viewName ? `${sectionName}/${viewName}` : sectionName;
        const home = `${base}/home/${leagueId}${viewHash(sectionName, viewName)}`;
        const after = rebuilt.includes(name) ? home : href;
        return !franchiseId && NEEDS_LOGIN[name] ? {href: home, after, login: NEEDS_LOGIN[name]} : {href: after};
    };
    const all = [
        // with the pages v2 draws for it (routes.js): the message board's, All moves, All bids and Rules
        {name: "Home", href: tab("Main"), match: routesMatch("Home", {tabs: ["Main"]})},
        {name: "Lineup", href: page("lineup"), match: routesMatch("Lineup")},
        {name: "League", views: [
            {name: "Scores", href: page("ajax_ls"), match: {paths: ["ajax_ls"], options: ["22"]}},
            {name: "Standings", href: tab("Standings"), match: {paths: ["standings"], tabs: ["Standings"]}},
            {name: "Power", href: option("101"), match: {options: ["101"]}},
            // MFL has no page for it, so it shows once v2 draws it; the accounting report its heading links is under it (routes.js)
            {name: "Winners", href: null, match: routesMatch("League/Winners")}
        ]},
        {name: "Moves", views: [
            // and MFL's own pages under them: editing a claim (O=255), offering or answering a trade, IR's form
            {name: "Add", href: page("add_drop"), match: routesMatch("Moves/Add", {options: ["255"]})},
            {name: "Drop", href: option("257"), match: routesMatch("Moves/Drop")},
            {name: "Trades", href: option("05"), match: routesMatch("Moves/Trades", {paths: ["trade_offer", "trade_response"]})},
            {name: "IR", href: option("18"), match: routesMatch("Moves/IR", {paths: ["ir"]})}
        ]},
        {name: "Rosters", views: [
            // the commissioner has no team of their own
            ...(member || !franchiseId ? [{name: "My team", href: option("07", `&F=${franchiseId}`), match: {options: ["07"], mine: true}}] : []),
            {name: "Teams", href: option("07"), match: {options: ["07"]}},
            {name: "Players", href: tab("Contracts"), match: {tabs: ["Contracts"]}},
            {name: "Draft", href: option("17"), match: {options: ["17"]}}
        ]}
    ];
    return all.map((section) => {
        if (!section.views) {
            return {...section, ...own(section.href, section.name), hash: viewHash(section.name)};
        }
        const views = section.views
            .map((view) => ({...view, ...own(view.href, section.name, view.name), hash: viewHash(section.name, view.name)}))
            .filter((view) => view.href);
        // logged out, Rosters opens on Teams rather than My team's login page
        return {...section, views, href: (views.find((view) => !view.login) || views[0]).href};
    });
}

// a team's page under Teams (`teams`, Rosters › Teams' href), rebuilt or MFL's: id → href
export function teamLinks(teams) {
    return (id) => (teams.includes("#") ? `${teams}/${encodeURIComponent(id)}` : `${teams}&F=${encodeURIComponent(id)}`);
}

// v2's page for a link to MFL's page that one of v2's views draws in its place (a team's roster in
// MFL's reports, the site menu's Add/Drops), so a page goes by one name only; null for any other,
// and for one with more in its address (a week, a sort), which v2's view may not show. The site
// menu's (`menu`) reports stay MFL's, so its Printer Friendly Page prints them: only a screen that
// writes leads to v2's, where a move goes through v2's checks.
export function ownHref(all, href, {origin, season, leagueId, franchiseId, teamHref, menu = false}) {
    let url;
    try {
        url = new URL(href);
    } catch (error) {
        return null;
    }
    const params = url.searchParams;
    if (url.origin !== origin || !url.pathname.startsWith(`/${season}/`) || params.get("L") !== String(leagueId)
        || ![...params.keys()].every((key) => ["L", "O", "F"].includes(key))) {
        return null;
    }
    const team = params.get("F");
    if (team !== null) {
        return !menu && url.pathname === `/${season}/options` && ["01", "07"].includes(params.get("O")) && /^\d{4}$/.test(team) && team !== "0000"
            ? teamHref(team) : null;
    }
    // a view v2 draws, not a login page or MFL's page itself; Home's pages (All moves, Rules) and a
    // page under a view (routes.js `under`: Winners' Accounting) are pages of their own
    const page = pageOf(url);
    if (ROUTES.some((route) => route.under && pageMatches(route.match, page, franchiseId))) {
        return null;
    }
    const found = locate(all, page, franchiseId);
    const view = found && found.view;
    return view && !view.login && view.href.includes("/home/") && (!menu || found.section.name === "Moves") ? view.href : null;
}

// whether following `href` loads another page, rather than changing this one's #
export function leavesPage(href, here = window.location) {
    const to = new URL(href, here.href);
    return `${to.origin}${to.pathname}${to.search}` !== `${here.origin}${here.pathname}${here.search}`;
}

// {path, option, team, tab, hash} for a page: the MFL page name, its O= report, its F= team, and on
// the home page the name of the tab a numeric # picks, or v2's own view #
export function pageOf(location) {
    const path = (location.pathname.match(/^\/\d{4}\/([a-z_]+)/) || [])[1] || "";
    const params = new URLSearchParams(location.search);
    let tab = null;
    let hash = null;
    if (path === "home") {
        const number = location.hash.match(/^#(\d+)/);
        if (number) {
            tab = Object.keys(TABS).find((name) => TABS[name] === Number(number[1])) || null;
        } else if (/^#[a-z]/.test(location.hash)) {
            hash = location.hash;
        } else {
            tab = "Main";
        }
    }
    return {path, option: params.get("O"), team: params.get("F"), tab, hash};
}

// whether `page` (pageOf) is one of the pages a `match` names: home page tabs, MFL page names, O= reports
export function pageMatches(match, page, franchiseId) {
    if (match.tabs && page.tab && match.tabs.includes(page.tab)) {
        return true;
    }
    if (match.paths && match.paths.includes(page.path)) {
        return true;
    }
    if (match.options && page.path === "options" && match.options.includes(page.option)) {
        return match.mine === undefined || match.mine === Boolean(franchiseId && page.team === franchiseId);
    }
    return false;
}

function matches(item, page, franchiseId) {
    // a view's own page under it (`#rosters-teams/0004`, one team) belongs to the view
    if (page.hash) {
        return item.href.endsWith(page.hash.split("/")[0]) && item.href.includes("/home/");
    }
    return pageMatches(item.match, page, franchiseId);
}

// the screen v2 draws over MFL's page (routes.js), if any; the commissioner keeps `members` pages whole
export function routeFor(page, franchiseId) {
    return ROUTES.find((route) => pageMatches(route.match, page, franchiseId) && !(route.members && franchiseId === "0000")) || null;
}

// the section and view a page belongs to; null for pages left to the site menu
export function locate(all, page, franchiseId) {
    const found = find(all, page, franchiseId);
    // a home page # that isn't one of v2's views (MFL's own anchors) is the Main tab
    return found || !page.hash ? found : find(all, {...page, hash: null, tab: "Main"}, franchiseId);
}

function find(all, page, franchiseId) {
    for (const section of all) {
        if (section.match && matches(section, page, franchiseId)) {
            return {section, view: null};
        }
        for (const view of section.views || []) {
            if (matches(view, page, franchiseId)) {
                return {section, view};
            }
        }
    }
    return null;
}
