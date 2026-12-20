// Loads each league page's version, as the header in MFL asks (mfl/message-header.html): the one its
// season's settings file names (settings/<league>/<season>.json, docs/settings.md), or the beta the
// header offers. ES5, a blocking script, so it parses and decides in any browser before MFL's page draws.
// The build fills SEASONS from settings/ (tools/start.mjs).

// the beta's offer, as v1 and v2 read it
window.fuadBeta = (function (versions) {
    return versions.beta ? {version: versions.beta, teams: versions.betaTeams, feedback: versions.betaFeedback} : null;
})(window.fuadVersions || {});
// Loads MAIN, or the beta a member chose straight away (not through MAIN, a second download on a
// slow phone). A choice being made or changed (?fuadBeta=, ?fuadPreview=, a stored preview) goes
// through MAIN, which decides (site/vN/loader.js). docs/design.md: previews and the beta.
// the script tag this writes calls it. A member can add this message to a home page tab of their
// own, so it can run twice on a page: the second does nothing (docs/mfl.md: Layout)
/* exported fuadLoad */
var fuadLoad = window.fuadLoad || (function () {
    // {league: {season: version}}: each listed league's seasons that have a file, with the version it names
    var SEASONS = {};
    // the version a test league runs (no file of its own, `extends` or not): one that reads settings,
    // moved on by hand once a newer one is promoted, so a version still being built isn't theirs
    var UNLISTED = "v2";
    // what a browser older than the minimum gets instead (Safari before iOS 14.5, Chrome before 88): v1 is
    // FUAD's own code, with its rules written in, so no other league's; null for MFL's own pages
    var OLDER = {"48571": "v1"};
    var has = function (object, key) { return Object.prototype.hasOwnProperty.call(object, key); };
    var league = String(window.league_id);
    var season = (/^\/(\d{4})\//.exec(location.pathname) || [])[1] || (window.year ? String(window.year) : null);
    // the season's file, else the newest before it, else the first: as v2's lib/settings.js picks it
    var seasonVersion = function (seasons) {
        var names = Object.keys(seasons).sort();
        var before = season ? names.filter(function (name) { return Number(name) <= Number(season); }) : names;
        return seasons[before.length ? before[before.length - 1] : names[0]];
    };
    var MAIN = has(SEASONS, league) ? seasonVersion(SEASONS[league]) : UNLISTED;
    var OLDER_HERE = has(OLDER, league) ? OLDER[league] : null;
    var BASE = "https://bborchardt.github.io/fuadmflsite/";
    var root = document.documentElement;
    var stored = function (key) { try { return localStorage.getItem(key); } catch (e) { return null; } };
    // Classic MFL: a member's choice from v2's site menu, kept in this browser for this league. No
    // version runs, so it holds however broken one is; its line on MFL's page leads back.
    var CLASSIC = "fuad.classic." + league;
    var classic = Boolean(stored(CLASSIC));
    // for the header's cover on the next page: up unless this season runs v1, which draws no cover
    if (season) {
        try { localStorage.setItem("fuad.version." + league + "." + season, MAIN); } catch (e) {}
    }
    // read by hand, as URLSearchParams and padStart are newer than the browsers this sends to v1
    var param = function (name) {
        var found = new RegExp("[?&]" + name + "=([^&#]*)").exec(location.search);
        return found ? decodeURIComponent(found[1].replace(/\+/g, " ")) : null;
    };
    var params = {has: function (name) { return param(name) !== null; }, get: param};
    // the minimum (Safari 14.1 on iOS 14.5, Chrome 88, Firefox 79): WeakRef, which came with
    // all of ES2020 and flex gap, and :where(), whose rules an older Chrome drops
    var capable = typeof WeakRef === "function" && (function () {
        try { document.querySelector(":where(html)"); return true; } catch (e) { return false; }
    })();
    if (!capable) { window.fuadBeta = null; }
    var offer = window.fuadBeta;
    var team = function (id) { return ("0000" + id).slice(-Math.max(4, String(id).length)); };
    // logged out, MFL sets no franchise_id: "guest" in teams
    var viewer = window.franchise_id ? team(window.franchise_id) : "guest";
    var offered = offer && /^v\d+$/.test(String(offer.version)) && offer.version !== MAIN
        && (!Array.isArray(offer.teams) || offer.teams.map(team).indexOf(viewer) >= 0);
    var direct = offered && !params.has("fuadBeta") && !params.has("fuadPreview") && !stored("fuad.preview")
        && stored("fuad.beta") === offer.version;
    var version = classic ? null : !capable ? OLDER_HERE : direct ? offer.version : MAIN;

    // hidden until the version has drawn (it shows the page again), so MFL's page doesn't show first;
    // after 30 seconds, whatever is there shows. v1 draws only its own tabs, so it's hidden only while
    // a choice may hand the page on. The header put the cover up where it may be needed; down here where not.
    if (!classic && (version && version !== "v1" || stored("fuad.beta") || stored("fuad.preview") || params.has("fuadBeta") || params.has("fuadPreview"))) {
        root.classList.add("fuad-cloak");
        setTimeout(function () { root.classList.remove("fuad-cloak"); }, 30000);
    } else {
        root.classList.remove("fuad-cloak");
    }

    var whenBody = function (then) {
        if (document.body && document.readyState !== "loading") { then(); } else { document.addEventListener("DOMContentLoaded", then); }
    };
    // MAIN didn't load or start: MFL's own pages, with a note where the custom tabs would be
    var gaveUp = false;
    var unavailable = function () {
        gaveUp = true;
        root.classList.remove("fuad-cloak");
        whenBody(function () {
            ["fuad-contracts", "commishdiv", "fuadlinksdiv"].forEach(function (id) {
                var mount = document.getElementById(id);
                if (mount) { mount.innerHTML = '<div class="fuad-unavailable">League tools are temporarily unavailable. MFL&rsquo;s own pages still work.</div>'; }
            });
        });
    };
    // styled here, as no version's stylesheet loads: MFL's page in whatever skin, at any width
    var classicLine = function () {
        whenBody(function () {
            var line = document.createElement("div");
            line.id = "fuad-classic";
            line.style.cssText = "padding: 8px 12px; background: #F2F3F5; color: #24292F; border-bottom: 1px solid #D0D7DE; font: 14px/1.4 -apple-system, system-ui, sans-serif; text-align: center;";
            line.appendChild(document.createTextNode("You\u2019re using Classic MFL on this device. "));
            var link = document.createElement("a");
            link.href = location.pathname + location.search;
            link.style.cssText = "color: #0969DA; text-decoration: underline; white-space: nowrap;";
            link.addEventListener("click", function (event) {
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
                    try { localStorage.removeItem(CLASSIC); } catch (e) {}
                }
            });
            link.textContent = "Back to the league site";
            line.appendChild(link);
            document.body.insertBefore(line, document.body.firstChild);
        });
    };
    // the beta didn't load or start: MAIN runs the page, with the bar that leads out of the beta. As
    // handed the page, but not in the beta ("fallback", not "beta"), so MAIN doesn't act as the beta.
    // The way out is v2's (site/v2/loader.js: LEAVE_BETA): this page afresh, the choice cleared as
    // the link is followed in this tab
    var fallen = false;
    var fallBack = function () {
        var sheet = document.getElementById("fuad-css");
        if (sheet) { sheet.remove(); }
        fallen = true;
        window.fuadLoader = {mode: "fallback", barShown: true};
        whenBody(function () {
            var bar = document.createElement("div");
            bar.id = "fuad-preview";
            bar.textContent = "The beta couldn\u2019t load, so this is the current site. ";
            var link = document.createElement("a");
            link.href = location.pathname + location.search;
            link.addEventListener("click", function (event) {
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
                    try { localStorage.removeItem("fuad.beta"); } catch (e) {}
                }
            });
            link.textContent = "Leave the beta";
            bar.appendChild(link);
            document.body.appendChild(bar);
        });
        add(MAIN, unavailable, function () { if (!window.fuadLoader.started) { unavailable(); } });
    };
    var add = function (which, onerror, onload) {
        var css = document.createElement("link");
        css.id = "fuad-css";
        css.rel = "stylesheet";
        css.href = BASE + which + "/fuad.css";
        document.head.appendChild(css);
        var js = document.createElement("script");
        js.type = "module";
        js.src = BASE + which + "/fuad.js";
        js.onerror = onerror;
        js.onload = onload;
        document.head.appendChild(js);
    };
    if (direct) {
        // as if MAIN had handed the page over; the version draws its own bar
        window.fuadLoader = {mode: "beta", feedback: /^https:\/\//.test(String(offer.feedback || "")) ? String(offer.feedback) : null, barShown: false};
    }
    var done = false;
    var failed = function () {
        if (!done) {
            done = true;
            (direct ? fallBack : unavailable)();
        }
    };
    // fetched but not started (a syntax error, a failing import): MAIN sets window.fuadLoader as it
    // starts, a version handed the page sets .started
    var started = function () { return Boolean(window.fuadLoader && (!direct || window.fuadLoader.started)); };
    var loaded = function () { if (!started()) { failed(); } };
    // A row to the commissioner's devices form from each browser, a day's first and then one for
    // each page with errors, at most 20 a day: what ran, the browser, the screen and the errors the
    // versions' code logged or threw, so the minimum follows what members use and an error is seen
    // without anyone reporting it. Sent from here, so it comes whichever version ran, or none.
    // Only this league's, and not with storage blocked, which couldn't tell the day's rows were sent.
    // The team is as MFL gives it: the commissioner's 0000, or the team their Become views as.
    var DEVICES = "https://docs.google.com/forms/d/e/1FAIpQLSfwQQTKkvZSWjmZN9b3iW4sm5Nqofd6_5HADLUGcTiwPfAcuw/formResponse";
    var FIELDS = {team: "entry.1422535318", ran: "entry.888647309", browser: "entry.1496348607", screen: "entry.522083357", errors: "entry.1958694095", page: "entry.1906909294"};
    var errors = {};
    var noted = 0;
    var noteError = function (what) {
        what = String(what).slice(0, 160);
        if (errors[what] || noted < 10) {
            noted += errors[what] ? 0 : 1;
            errors[what] = (errors[what] || 0) + 1;
        }
    };
    var ours = function (text) { return String(text || "").indexOf(BASE) >= 0; };
    // v1's and v2's errors are logged as "[fuad] couldn't draw Home:", the error after it
    var logError = window.console && console.error;
    if (typeof logError === "function") {
        console.error = function (first, error) {
            try {
                if (typeof first === "string" && first.indexOf("[fuad]") === 0) {
                    noteError(first.replace(/:\s*$/, "") + (error && error.message ? ": " + error.message : ""));
                }
            } catch (e) {}
            return logError.apply(console, arguments);
        };
    }
    window.addEventListener("unhandledrejection", function (event) {
        if (event.reason && ours(event.reason.stack)) { noteError("unhandled: " + event.reason.message); }
    });
    var ran = function () {
        var loader = window.fuadLoader || {};
        var name = classic ? "classic" : window.fuadVersion ? window.fuadVersion : gaveUp ? "none" : "loading";
        var fell = loader.mode === "fallback" || (loader.mode === "beta" && !loader.started && window.fuadVersion === MAIN);
        return name + (fell ? "-fallback" : "") + (capable ? "" : "-old");
    };
    var report = function () {
        try {
            if (String(window.league_id) !== "48571") { return; }
            var labels = Object.keys(errors);
            var today = new Date().toDateString();
            var day = (localStorage.getItem("fuad.deviceRows") || "").split("|");
            var rows = day[0] === today ? Number(day[1]) || 0 : 0;
            if ((rows && !labels.length) || rows >= 20) { return; }
            var stamp = today + "|" + (rows + 1);
            localStorage.setItem("fuad.deviceRows", stamp);
            if (localStorage.getItem("fuad.deviceRows") !== stamp) { return; }
            var app = navigator.standalone === true || Boolean(window.matchMedia && matchMedia("(display-mode: standalone)").matches);
            var body = new URLSearchParams();
            body.set(FIELDS.team, viewer);
            body.set(FIELDS.ran, ran());
            body.set(FIELDS.browser, navigator.userAgent);
            body.set(FIELDS.screen, screen.width + "x" + screen.height + " @" + (window.devicePixelRatio || 1) + ", window " + window.innerWidth + (app ? ", app" : ""));
            body.set(FIELDS.errors, labels.map(function (label) { return label + " x" + errors[label]; }).join("; "));
            body.set(FIELDS.page, location.pathname + (params.get("O") ? "?O=" + params.get("O") : ""));
            errors = {};
            noted = 0;
            // keepalive: a member moving on to another page mustn't cancel it
            fetch(DEVICES, {method: "POST", mode: "no-cors", keepalive: true, body: body})["catch"](function () {});
        } catch (e) {}
    };
    // once the page has settled, and as it's left, for errors after that
    setTimeout(report, 15000);
    window.addEventListener("pagehide", report);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") { report(); } });

    // Safari reports a syntax error in a module only to the page, with no load or error event
    window.addEventListener("error", function (event) {
        if (ours(event.filename)) { noteError("uncaught: " + event.message + " (" + String(event.filename).slice(BASE.length) + ":" + event.lineno + ")"); }
        if (event.filename === BASE + version + "/fuad.js" && !started()) {
            failed();
        } else if (fallen && event.filename === BASE + MAIN + "/fuad.js" && !window.fuadLoader.started) {
            unavailable();
        }
    });
    // written into the page while it's being read, so the stylesheet holds the first paint as a link
    // in the page would; added by script if this runs later, where writing would replace the page
    if (classic) {
        classicLine();
    } else if (!version) {
        unavailable();
    } else if (document.readyState === "loading") {
        document.write('<link id="fuad-css" rel="stylesheet" href="' + BASE + version + '/fuad.css">'
            // eslint-disable-next-line no-useless-escape -- unescaped, the closing tag would end this script
            + '<script type="module" src="' + BASE + version + '/fuad.js" onerror="fuadLoad.failed()" onload="fuadLoad.loaded()"><\/script>');
    } else {
        add(version, failed, loaded);
    }
    return {failed: failed, loaded: loaded, capable: capable};
})();
// a second copy has made the offer again, and a browser below the minimum is offered no beta
if (!fuadLoad.capable) { window.fuadBeta = null; }
