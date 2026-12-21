// MFL's Add/Drop form, read from its page and filled as MFL's picker script (picker.js) fills it, so
// the page needn't run: the picker puts the chosen ids in two hidden fields and, for a player whose name
// carries a lock mark, turns the button into "Submit Request", which makes the move a blind bid. Only
// the page v2 knows is taken: picker.js at the version v2 copies, set up as v2 copies it; any other is
// MFL changing the rule, and Add gives way to MFL's page (docs/design.md: Outside change).
// tools/verify/picker.py fills each saved page both ways and compares what's posted.

import {readPlayerLists} from "./add-model.js";

export const PICKER_VERSION = "2.06";

// the page's own set-up of the picker, its whitespace aside: which fields a pick fills and how it's
// checked (0: not the commissioner)
const SET_UP = [
    "function picker_onselect_add() { picker_locked_check('add','add_drop_submit','add_note_field_id',0,'FORCE_WAIVER','amt_field_id,round_field_id,comments_field_id'); return; }",
    "function picker_onselect_drop() { return; }",
    'init_picker("add","add_pid_field_id","add_name_field_id",-1,0,"add_settings_field_id");',
    'init_picker("drop","drop_pid_field_id","drop_name_field_id",-1,1,"");'
];
const squeeze = (text) => text.replace(/\s+/g, " ").replace(/([({;,]) /g, "$1").replace(/ ([)};])/g, "$1");

export const pageScripts = (doc) => [...doc.querySelectorAll("script")].map((script) => script.textContent).join("\n");

// The form's fields: MFL opens it inside a table, so a browser running the page gives them to it
// (docs/mfl.md), but a page only parsed may not (Chromium's DOMParser leaves the form empty). They're
// the named fields after it, in the page's order, up to the next form, read as a browser would post them.
const FIELDS = "input[name], select[name], textarea[name], button[name]";
export function addForm(doc, base = doc.baseURI) {
    const add = doc.getElementById("add_pid_field_id");
    const forms = [...doc.querySelectorAll("form")];
    // Node.DOCUMENT_POSITION_FOLLOWING, which a page parsed in the daily job (jsdom) has no global for
    const before = (a, b) => Boolean(a.compareDocumentPosition(b) & 4);
    const form = add && forms.filter((each) => before(each, add)).pop();
    if (!form) {
        return null;
    }
    const next = forms.find((each) => before(form, each) && !form.contains(each));
    const fields = [...doc.querySelectorAll(FIELDS)].filter((field) => before(form, field) && (!next || before(field, next)));
    const named = (name) => fields.find((field) => field.name === name) || null;
    // whole: `base` is MFL's page, as a page drawn on the home page would otherwise post to its address
    const written = form.getAttribute("action") || "add_drop";
    let action = written;
    try {
        action = new URL(written, base).href;
    } catch (error) {
        // a page parsed with no address of its own (the daily job's), which never posts it
    }
    return {action, fields, named};
}

// what the browser would post: the fields in order, a box only when ticked, no buttons
function posted(form) {
    const body = new URLSearchParams();
    for (const field of form.fields) {
        if (field.disabled || field.tagName === "BUTTON" || ["submit", "button", "reset", "image", "file"].includes(field.type)) {
            continue;
        }
        if ((field.type === "checkbox" || field.type === "radio") && !field.checked) {
            continue;
        }
        if (field.tagName === "SELECT") {
            [...field.options].filter((option) => option.selected).forEach((option) => body.append(field.name, option.value));
            continue;
        }
        body.append(field.name, field.value);
    }
    return body;
}

// {form, lists, submit, problem} from MFL's Add/Drop page: `problem` the first thing that isn't as v2
// knows it, for the devices form (a page cut short has no lists; MFL's change, a picker version), or ""
function checkAddPage(doc, base) {
    const form = addForm(doc, base);
    const scripts = pageScripts(doc);
    const lists = readPlayerLists(scripts);
    const picker = [...doc.querySelectorAll("script[src]")].map((script) => script.getAttribute("src")).filter((src) => /\/picker\.js(\?|$)/.test(src));
    const squeezed = squeeze(scripts);
    const submit = form && form.named("SUBMIT");
    const problem = (() => {
        if (!form || !lists || !lists.add.length) {
            return !form ? "no form" : !lists ? "no player lists" : "no players to add";
        }
        if (!submit || submit.id !== "add_drop_submit") {
            return submit ? "SUBMIT isn't #add_drop_submit" : "no SUBMIT";
        }
        const missing = ["add_pid", "drop_pid", "ROUND", "COMMENTS", "BBID_AMT"].find((name) => !form.named(name));
        if (missing) {
            return `no ${missing}`;
        }
        if (picker.length !== 1) {
            return `${picker.length} picker.js`;
        }
        const version = new URL(picker[0], "https://x/").searchParams.get("VERSION");
        if (version !== PICKER_VERSION) {
            return `picker.js VERSION=${version}`;
        }
        const setUp = SET_UP.findIndex((line) => !squeezed.includes(squeeze(line)));
        return setUp >= 0 ? `picker set-up ${setUp + 1} changed` : "";
    })();
    return {form, lists, submit: submit ? submit.value : "", problem};
}

// {form, lists, submit} from MFL's Add/Drop page, or null when it isn't the page v2 knows
export function readAddPage(doc, base = doc.baseURI) {
    const {form, lists, submit, problem} = checkAddPage(doc, base);
    return problem ? null : {form, lists, submit};
}

// why readAddPage gives null, for the devices form
export const addPageProblem = (doc, base = doc.baseURI) => checkAddPage(doc, base).problem;

// picker_locked_check's rule: a name marked locked (#), dropped recently (*) or with its game started
// (!) is added by a blind bid
export function asBidOnMfl(rawName) {
    let at = rawName.indexOf("#");
    if (at < 0) {
        at = rawName.indexOf("*");
        if (at < 0) {
            at = rawName.indexOf("!");
        }
    }
    return at > 0;
}

// The fields MFL's form posts for a claim (`bid` and `round` given) or an add made at once
export function addFields(page, {add, drop = null, bid = null, round = null, comment = ""}) {
    const {form, lists} = page;
    const addEntry = lists.add.find((player) => player.id === add);
    const dropEntry = drop ? lists.drop.find((player) => player.id === drop) : null;
    if (!addEntry || (drop && !dropEntry)) {
        throw new Error("MFL's page doesn't list that player");
    }
    const asBid = asBidOnMfl(addEntry.rawName);
    if (asBid !== (bid !== null)) {
        throw new Error(asBid ? "MFL would take it as a blind bid" : "MFL would make it at once");
    }
    form.named("add_pid").value = add;
    form.named("drop_pid").value = drop || "";
    if (form.named("FORCE_WAIVER")) {
        form.named("FORCE_WAIVER").checked = false;
    }
    if (bid !== null) {
        if (![...form.named("ROUND").options].some((option) => Number(option.value) === round)) {
            throw new Error(`MFL's page has no group ${round}`);
        }
        form.named("BBID_AMT").value = String(bid);
        form.named("ROUND").value = String(round);
        form.named("COMMENTS").value = comment;
    }
    const fields = posted(form);
    fields.set("SUBMIT", asBid ? "Submit Request" : page.submit);
    return fields;
}
