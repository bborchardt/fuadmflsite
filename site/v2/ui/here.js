// A screen that writes, drawn on the home page (Lineup, Moves › Drop, IR and Trades; docs/design.md: A
// member's screens that write) from MFL's own page for it, fetched and read as that page's own screen
// reads it, without loading MFL's page, its scripts or v2 again. MFL's page is read afresh on every
// arrival (its section or view tapped, another view left for it, Back to it), with placeholders
// meanwhile, as on the first: what the member changed and didn't save goes when they leave. Coming back to the
// app reads it afresh too, unless they've started on it. A page v2 can't use (MFL changed it, a
// refusal, logged out since) sends the member to MFL's page itself, where the screen draws as it
// always has; a season that can't be used (`closed`) isn't read at all.

import {httpStatus} from "../lib/mfl.js";
import {mflFetch} from "./page-fetch.js";
import {armRetry, failedMarkup, placeholders} from "./panel.js";
import {onSectionTap} from "./kept.js";

// a save or move under way, which the screen marks on its element: an arrival waits for it
export const SAVING = "fuad-saving";

// MFL's links in a page fetched from `base` (Lineup's week picker's `lineup?…`, a form's action) made
// whole, as drawn on the home page they'd lead elsewhere
export function anchored(doc, base) {
    for (const [selector, name] of [["a[href]", "href"], ["form[action]", "action"]]) {
        for (const node of doc.querySelectorAll(selector)) {
            const value = node.getAttribute(name);
            if (!/^(?:[a-z]+:|#)/i.test(value)) {
                node.setAttribute(name, new URL(value, base).href);
            }
        }
    }
    return doc;
}

// `id`: the screen's element; `on`: the root's class while it's the view (frame.js); `tap`: the
// section or view whose tap starts it afresh (kept.js); `url`: MFL's page, or a function giving it from
// the address, when the view's # names one of several (Trades' list, or a proposal with one team: a
// change between them is an arrival); `leave()`: undoes what a drawing set outside its element (a
// phone's step bar), as the view is left or another of its pages shown; `what`: "your lineup", as
// failedMarkup names it. `reads()`: the screen's own reads, which don't wait on MFL's page, started with
// each read of it, as the two in turn would cost a round trip or more on a phone. `draw({source, mount,
// standAside, flash, again, reads})` draws MFL's page `source` into `mount` with those reads;
// `again(flash)` reads MFL's page afresh after a move and draws it with `flash` (what the move left: its
// done line, its error). `closed()`: a note to draw in the screen's place, or null, asked on each
// arrival before MFL's page or the reads (ui/closed.js).
export function drawHere({id, on, tap, url, what, draw, reads: started = null, closed = null, leave = () => {}}) {
    const root = document.documentElement;
    const showing = () => root.classList.contains(on);
    const page = typeof url === "function" ? url : () => url;
    // the page the last read was of
    let drawnOf = null;
    let current = null;
    // the last drawing of MFL's page, which a move's outcome is drawn after, though placeholders have
    // taken its place
    let drawn = null;
    let touched = false;
    // only the latest read is drawn, as arrivals can come close together; `reading` while one waits on MFL
    let latest = 0;
    let reading = false;
    const fresh = () => {
        const mount = document.createElement("div");
        mount.id = id;
        for (const type of ["click", "input", "change"]) {
            mount.addEventListener(type, () => {
                touched = true;
            }, true);
        }
        return mount;
    };
    // in a new element, which the last drawing's own redraws (a deadline, a save) can't reach, and
    // whose Retry isn't a change
    // `flash`: what a move left, kept for Retry, so its outcome isn't lost with the read after it
    const failed = (error, flash = null) => {
        const mount = document.createElement("div");
        mount.id = id;
        mount.innerHTML = `<section class="fuad-panel">${failedMarkup(what, error, page())}</section>`;
        current.replaceWith(mount);
        current = mount;
        drawn = null;
        touched = false;
        armRetry(mount.querySelector("button"), error, () => {
            mount.innerHTML = `<section class="fuad-panel">${placeholders(8)}</section>`;
            read(false, flash);
        });
    };
    // an arrival's: the last drawing may no longer be MFL's
    let blanked = null;
    const blank = () => {
        if (current === blanked) {
            return;
        }
        leave();
        const mount = fresh();
        blanked = mount;
        mount.innerHTML = `<section class="fuad-panel">${placeholders(8)}</section>`;
        current.replaceWith(mount);
        current = mount;
        touched = false;
    };
    const load = async (flash = null) => {
        const asked = ++latest;
        // the drawing a move leaves stays, locked, until MFL's page is in (placeholders need no lock)
        if (!current.querySelector(".fuad-placeholder")) {
            current.classList.add("fuad-here-locked");
        }
        current.setAttribute("aria-busy", "true");
        reading = true;
        // a # in it (a proposal's counter) is for MFL's page itself, should the view give way to it
        const of = page();
        drawnOf = of;
        const note = closed ? await closed() : null;
        if (asked !== latest) {
            return;
        }
        if (note) {
            reading = false;
            const mount = fresh();
            mount.innerHTML = note;
            current.replaceWith(mount);
            current = mount;
            drawn = null;
            touched = false;
            return;
        }
        const reads = started ? started() : null;
        // a read not drawn (a newer one since, MFL's page not one v2 can use) fails unheard
        if (reads) {
            reads.catch(() => {});
        }
        let doc;
        try {
            const response = await mflFetch(of.split("#")[0], {credentials: "include", cache: "no-store"});
            if (!response.ok) {
                throw Object.assign(new Error(`MFL answered ${httpStatus(response)}`), {status: response.status});
            }
            doc = anchored(new DOMParser().parseFromString(await response.text(), "text/html"), of);
        } catch (error) {
            if (asked === latest) {
                reading = false;
                console.error(`[fuad] couldn't read ${what}'s page:`, error);
                // not the last drawing, which may no longer be MFL's
                failed(error, flash);
            }
            return;
        }
        if (asked !== latest) {
            return;
        }
        reading = false;
        const mount = fresh();
        current.replaceWith(mount);
        current = mount;
        drawn = mount;
        touched = false;
        await draw({
            source: doc, mount, flash, reads,
            // MFL's page in the view's place, so Back doesn't come back to it and go on again; a
            // drawing a newer one has replaced stays where it is, as does one the member has left,
            // read again when they come back
            standAside: () => {
                if (current === mount && showing()) {
                    window.location.replace(of);
                }
            },
            // the read after a move, which an arrival waiting for the move takes as its own (below)
            again: (next) => {
                if (drawn === mount) {
                    read(false, next);
                }
            }
        });
    };
    // a drawing that fails partway says so, with Retry, rather than leave the view blank; one a newer
    // read has replaced fails quietly. The first is passed on too, for app.js to log
    const read = (passOn = false, flash = null) => {
        const asked = latest + 1;
        return load(flash).catch((error) => {
            if (asked !== latest) {
                return;
            }
            if (!passOn) {
                console.error(`[fuad] couldn't draw ${what}:`, error);
            }
            failed(error, flash);
            if (passOn) {
                throw error;
            }
        });
    };
    // arrivals close together (a section tap and the view it shows) read once
    let queued = false;
    // whether the queued arrival is all coming back to the app, which a later one to the view isn't
    let keepQueued = false;
    // `keep`: coming back to the app, not to the view, which keeps the drawing, and the member's place
    // in it, dimmed until the read
    const arrive = ({keep = false} = {}) => {
        // at once, before the view is drawn again; a save or move under way keeps its drawing (below)
        if (!keep && showing() && !current.classList.contains(SAVING)) {
            blank();
        }
        keepQueued = queued ? keepQueued && keep : keep;
        if (queued) {
            return;
        }
        queued = true;
        // a read still waiting on MFL counts as begun since, if it's of the page now asked for (not
        // Trades' list, a proposal tapped as it loads)
        const since = reading && drawnOf === page() ? latest - 1 : latest;
        const go = () => {
            // a save or move under way finishes first; a read begun since the arrival (the move's
            // own, drawing its outcome) is as fresh as the arrival asks, so it's the arrival's read
            if (current.classList.contains(SAVING)) {
                setTimeout(go, 250);
                return;
            }
            queued = false;
            if (showing() && latest === since) {
                if (!keepQueued) {
                    blank();
                }
                read();
            }
        };
        setTimeout(go, 0);
    };
    current = fresh();
    blanked = current;
    current.innerHTML = `<section class="fuad-panel">${placeholders(8)}</section>`;
    (document.querySelector(".pagebody") || document.body).prepend(current);
    let wasShowing = showing();
    new MutationObserver(() => {
        const now = showing();
        if (now && !wasShowing) {
            arrive();
        } else if (!now && wasShowing) {
            leave();
        }
        wasShowing = now;
    }).observe(root, {attributes: true, attributeFilter: ["class"]});
    // another of the view's pages (a proposal from the list, the list from a proposal)
    window.addEventListener("hashchange", () => {
        if (showing() && drawnOf !== null && page() !== drawnOf) {
            leave();
            arrive();
        }
    });
    onSectionTap(tap, () => arrive());
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) {
            arrive();
        }
    });
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && !touched) {
            arrive({keep: true});
        }
    });
    return read(true);
}

// a screen's mark that a save or move is under way (SAVING), with no class left once it's done
export function markSaving(mount, saving) {
    if (saving) {
        mount.classList.add(SAVING);
    } else if (mount.classList.contains(SAVING)) {
        mount.classList.remove(SAVING);
        if (!mount.classList.length) {
            mount.removeAttribute("class");
        }
    }
}
