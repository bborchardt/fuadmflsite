import {test} from "node:test";
import assert from "node:assert/strict";
import {controlSelector, deskProposal, listMarkup, phoneProposal, proposalCheck, stepTitle} from "../site/v2/ui/trades-view.js";

const at = (...utc) => Date.UTC(...utc) / 1000;
// Tuesday 13 Oct 2026, 1 p.m. CT
const NOW = at(2026, 9, 13, 18);

const player = (playerId, fullName, salary, years, extra = {}) => ({playerId, fullName, salary, years, capPenalty: 0, status: "ROSTER", nflPosition: "WR", team: "DET", ...extra});

// my team 0001 at $290 and the partner 0002 at $280, both 28 active
function leagueOf({mineCap = 290} = {}) {
    return {
        franchises: new Map([
            ["0001", {franchiseId: "0001", capTotal: mineCap, numPlayers: 28}],
            ["0002", {franchiseId: "0002", capTotal: 280, numPlayers: 28}]
        ]),
        players: new Map([
            ["olave", player("olave", "Chris Olave", 5, 1)],
            ["lamar", player("lamar", "Lamar Jackson", 40, 2, {nflPosition: "QB", team: "BAL"})],
            ["higbee", player("higbee", "Tyler Higbee", 8, 1, {nflPosition: "TE", team: "LAR"})]
        ])
    };
}

// Pat offers Lamar for Olave; I offer Higbee to Pat for nothing
const pendingTrades = {pendingTrade: [
    {trade_id: "11", offeringteam: "0002", offeredto: "0001", will_give_up: "lamar,", will_receive: "olave,", expires: String(NOW + 86400), comments: "fair?", timestamp: "1"},
    {trade_id: "12", offeringteam: "0001", offeredto: "0002", will_give_up: "higbee,", will_receive: "", expires: "", comments: "", timestamp: "2"}
]};

function viewOf({state = {}, league = leagueOf(), proposal = null, closed = false, ...rest} = {}) {
    return {
        state: {
            data: {league, mflNames: new Map(), groups: [], fresh: {pendingTrades}}, games: {teams: new Map(), all: [], deadline: at(2026, 10, 15, 18)},
            failed: false, busy: null, done: "", error: "", note: "", stillOpen: null, answer: {}, comment: {}, failure: {}, asking: null,
            give: new Set(), get: new Set(), step: "give", editing: false, expires: NOW + 7 * 86400, expKey: null, message: "", counter: null, ...state
        },
        franchiseId: "0001", season: 2026, names: new Map([["0001", "Mine"], ["0002", "Pat's Team"]]), positions: ["QB", "RB", "WR", "TE", "PK"], proposal, partners: [{id: "0001"}, {id: "0002"}],
        now: NOW, phase: "season", limits: true, closed, wide: true, addHref: "/add", listUrl: "/trades",
        proposeUrl: (partner) => `/trades&FRANCHISE=0001,${partner}`, teamHref: (id) => `/home#rosters-teams/${id}`, ...rest
    };
}

const button = (html, act) => html.match(new RegExp(`<button[^>]*data-act="${act}"[^>]*>[^<]*</button>`, "g")) || [];

test("an offer that would put the member over the cap can't be accepted, only rejected or countered", () => {
    // $290 − $5 + $40 = $325
    const html = listMarkup(viewOf());
    assert.match(html, /<strong>Blocked:<\/strong> you’d be at \$325 of \$300, so the trade would be void\./);
    assert.match(button(html, "answer")[0], /data-answer="accept"[^>]*disabled>Accept</);
    assert.doesNotMatch(button(html, "answer")[2], /disabled/);
    assert.match(html, /<p class="fuad-trades-comment">“fair\?”<\/p>/);
    assert.match(html, /<span class="fuad-meta">1 waiting<\/span>/);
    // room under the cap: Accept opens the comment box and its button
    const room = listMarkup(viewOf({league: leagueOf({mineCap: 250}), state: {answer: {11: "accept"}}}));
    assert.doesNotMatch(room, /Blocked:/);
    assert.match(button(room, "send-answer")[0], /data-id="11">Accept trade</);
    assert.match(room, /<textarea id="fuad-reply-11"/);
    // past the deadline no counter
    assert.match(button(listMarkup(viewOf({closed: true})), "answer")[1], /data-answer="counter"[^>]*disabled/);
});

test("the member's own offers: Withdraw asks first, and Withdrawing… while it goes", () => {
    const html = listMarkup(viewOf());
    assert.match(html, /<strong>You give<\/strong> Tyler Higbee<\/span><span><strong>You get<\/strong> nothing/);
    // each offer's team links to its page
    assert.match(html, /From <strong><a href="\/home#rosters-teams\/0002">Pat&#x27;s Team<\/a><\/strong>/);
    assert.match(html, /To <strong><a href="\/home#rosters-teams\/0002">Pat&#x27;s Team<\/a><\/strong>/);
    assert.match(button(html, "ask")[0], />Withdraw</);
    const asking = listMarkup(viewOf({state: {asking: "12", busy: "12"}}));
    assert.match(asking, /Withdraw this offer\?/);
    assert.match(button(asking, "withdraw")[0], /disabled>Withdrawing…</);
    assert.match(button(asking, "keep")[0], /disabled>Keep</);
});

test("the teams to propose to, each with cap used, until the deadline closes trades", () => {
    const html = listMarkup(viewOf());
    assert.match(html, /<a class="fuad-trades-partner" href="\/trades&amp;FRANCHISE&#x3D;0001,0002"><span>Pat&#x27;s Team<\/span><span class="fuad-trades-used fuad-muted">\$280 used ›<\/span><\/a>/);
    assert.doesNotMatch(html, /0001,0001/);
    assert.match(html, /Deadline /);
    const closed = listMarkup(viewOf({closed: true, pastDeadline: true}));
    assert.match(closed, /Closed since the deadline, .*Trades reopen after the season\./);
    assert.doesNotMatch(closed, /fuad-trades-partner/);
    // MFL's calendar closing trades outside the season, with no deadline passed
    const calendar = listMarkup(viewOf({closed: true, partners: []}));
    assert.match(calendar, /Closed for now by the league calendar\./);
    assert.doesNotMatch(calendar, /Deadline |fuad-trades-partner/);
});

const proposal = {partner: "0002", mine: [{id: "olave"}, {id: "higbee"}], theirs: [{id: "lamar"}], expiry: NOW + 7 * 86400, years: [2026, 2027]};

test("a proposal can be sent once something is ticked, it fits the cap, and its expiry is ahead", () => {
    const send = (html) => button(html, "send")[0];
    assert.match(send(deskProposal(viewOf({proposal}))), /disabled>Propose trade</);
    const fits = viewOf({proposal, state: {give: new Set(["olave"])}});
    assert.match(send(deskProposal(fits)), /data-act="send">Propose trade</);
    assert.match(deskProposal(fits), /give Chris Olave/);
    assert.equal(proposalCheck(fits).blocked, null);
    // Olave for Lamar takes me to $325
    const over = viewOf({proposal, state: {give: new Set(["olave"]), get: new Set(["lamar"])}});
    assert.match(proposalCheck(over).blocked, /\$325 of \$300/);
    assert.match(deskProposal(over), /fuad-trades-bar fuad-trades-bar-blocked/);
    assert.match(send(deskProposal(over)), /disabled/);
    const passed = deskProposal(viewOf({proposal, state: {give: new Set(["olave"]), expires: NOW - 3600}}));
    assert.match(passed, /Pick a later time:<\/strong> this one has passed\./);
    assert.match(send(passed), /disabled/);
    assert.match(send(deskProposal(viewOf({proposal, state: {give: new Set(["olave"]), counter: "11"}}))), />Reject and counter</);
});

test("the phone's proposal goes a step at a time, with Edit on review returning to a step", () => {
    const give = phoneProposal(viewOf({proposal, wide: false}));
    assert.match(give, /Trade with Pat&#x27;s Team · step 1 of 3/);
    assert.match(give, /data-side="give" data-id="olave"/);
    assert.match(button(give, "next")[0], />Next</);
    assert.match(button(phoneProposal(viewOf({proposal, wide: false, state: {step: "get", editing: true}})), "next")[0], />Done</);
    const review = phoneProposal(viewOf({proposal, wide: false, state: {step: "review", give: new Set(["higbee"])}}));
    assert.match(review, /step 3 of 3/);
    assert.deepEqual(button(review, "edit").map((edit) => edit.match(/data-step="(\w+)"/)[1]), ["give", "get"]);
    // a player on the phone opens the popup from his whole line
    assert.match(review, /<button type="button" class="fuad-trades-asset" data-act="player" data-id="higbee">/);
    assert.equal(stepTitle({step: "review", editing: true}), "Edit");
    assert.equal(stepTitle({step: "get"}), "You get");
});

test("a redraw finds the control that had focus by what it does and what it acts on", () => {
    assert.equal(controlSelector({act: "answer", id: "11", answer: "accept"}), '[data-act="answer"][data-id="11"][data-answer="accept"]');
    assert.equal(controlSelector({act: "edit", step: "give"}), '[data-act="edit"][data-step="give"]');
    assert.equal(controlSelector({act: "send"}), '[data-act="send"]');
});

test("with trade values: each player's two and each pick's one, on offers, the desktop's columns and the phone's lines, credited", () => {
    const values = {asked: Date.parse("2026-12-05T08:10:00.000Z"), format: "superflex, TE premium",
        players: new Map([["lamar", {redraft: 2214, dynasty: 4927}], ["olave", {redraft: 0, dynasty: 1200}]]),
        picks: new Map([["2027 1st", 2931], ["2026 1st (Mid)", 5000], ["2026 1st", 3000]])};
    const list = listMarkup(viewOf({values}));
    assert.match(list, /<span class="fuad-meta fuad-trades-values"><span>Redraft 2,214<\/span> · <span>Dynasty 4,927<\/span><\/span>/);
    assert.match(list, /Values: <a href="https:\/\/fantasycalc\.com"[^>]*>FantasyCalc<\/a>/);
    assert.doesNotMatch(listMarkup(viewOf()), /fuad-trades-values|FantasyCalc/);

    const picks = {...proposal, mine: [...proposal.mine, {id: "FP_0001_2027_1"}, {id: "DP_0_0"}]};
    const desk = deskProposal(viewOf({values, proposal: picks}));
    assert.match(desk, /<span class="fuad-trades-value-head">Value<\/span>Redraft<\/span><span class="fuad-num fuad-trades-value-cell">Dynasty<\/span>/);
    assert.match(desk, /<span class="fuad-num fuad-trades-value-cell"><span class="fuad-hidden">Redraft <\/span>0<\/span><span class="fuad-num fuad-trades-value-cell"><span class="fuad-hidden">Dynasty <\/span>1,200<\/span>/);
    // a player FantasyCalc doesn't value; a future pick by its round; this year's by its third (of two teams, 1.01 is the middle one)
    assert.match(desk, /<span class="fuad-num fuad-trades-value-cell fuad-muted"><span class="fuad-hidden">Redraft <\/span>—<\/span><span class="fuad-num fuad-trades-value-cell fuad-muted"><span class="fuad-hidden">Dynasty <\/span>—<\/span>/);
    assert.match(desk, /<span class="fuad-num fuad-trades-value-cell fuad-muted"><span class="fuad-hidden">Redraft <\/span>—<\/span><span class="fuad-num fuad-trades-value-cell"><span class="fuad-hidden">Dynasty <\/span>2,931<\/span>/);
    assert.match(desk, /<span class="fuad-num fuad-trades-value-cell fuad-muted"><span class="fuad-hidden">Redraft <\/span>—<\/span><span class="fuad-num fuad-trades-value-cell"><span class="fuad-hidden">Dynasty <\/span>5,000<\/span>/);

    // a phone: Show picks a side's two columns, the contract's first, under their headings
    const phone = phoneProposal(viewOf({values, proposal: picks, wide: false, state: {show: "contract"}}));
    assert.match(phone, /data-show="contract" aria-pressed="true">Contract/);
    assert.match(phone, /<span class="fuad-num">Years<\/span><span class="fuad-num">Salary<\/span>/);
    assert.match(phone, /<span class="fuad-trades-name">Chris Olave<\/span><\/span><span class="fuad-meta">DET<\/span><\/span><span class="fuad-num fuad-muted">1 yr<\/span><span class="fuad-num"><strong>\$5<\/strong><\/span>/);
    const byValue = phoneProposal(viewOf({values, proposal: picks, wide: false, state: {show: "value"}}));
    assert.match(byValue, /fuad-trades-side fuad-trades-by-value/);
    assert.match(byValue, /<span class="fuad-num">Redraft<\/span><span class="fuad-num">Dynasty<\/span>/);
    assert.match(byValue, /<span class="fuad-meta">DET<\/span><\/span><span class="fuad-num fuad-trades-value-cell"><span class="fuad-hidden">Redraft <\/span>0<\/span>/);
    // without values, the contract's columns and no Show
    const plain = phoneProposal(viewOf({proposal, wide: false}));
    assert.doesNotMatch(plain, /data-show/);
    assert.match(plain, /<span class="fuad-num">Years<\/span><span class="fuad-num">Salary<\/span>/);
    // a pick's line on the review step and an offer: its dynasty value
    const review = phoneProposal(viewOf({values, proposal: picks, wide: false, state: {step: "review", give: new Set(["FP_0001_2027_1"])}}));
    assert.match(review, /<span class="fuad-meta fuad-trades-values"><span>Dynasty 2,931<\/span><\/span>/);
    assert.doesNotMatch(deskProposal(viewOf({proposal})), /Redraft/);
});
