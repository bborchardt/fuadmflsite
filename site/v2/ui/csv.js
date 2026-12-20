// Downloads: a list as a CSV file a spreadsheet opens (Rosters › Players and Draft, All moves,
// Accounting). Figures are plain numbers (no $, commas or "yrs") so a spreadsheet sorts and sums
// them; what isn't known is an empty cell.

import {esc} from "./html.js";

export const DOWNLOAD_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>';

// a quiet icon button; its label says what it saves
export const downloadButton = (label, className = "") => `<button type="button" class="fuad-download${className ? ` ${className}` : ""}" aria-label="${esc(label)}" title="${esc(label)}">${DOWNLOAD_ICON}</button>`;

export const known = (value) => typeof value === "number" && Number.isFinite(value);
export const plain = (value, digits = 0) => (known(value) ? value.toFixed(digits) : "");
// a name someone typed (a team's, an entry's), trimmed (MFL keeps a team's trailing space), which a
// spreadsheet would run as a formula if it starts with one of these, kept as text by a leading quote;
// figures aren't, so "+1.5" stays a number
export const asText = (value) => {
    const string = value === null || value === undefined ? "" : String(value).trim();
    return /^[=+\-@\t\r]/.test(string) ? `'${string}` : string;
};

// a cell with a comma, quote or line break quoted, its quotes doubled
const cell = (value) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

// the file's text from its lines (the headings first): a byte order mark, which has Excel read it
// as UTF-8 (a name's accent or curly apostrophe), and Windows line endings, as Excel writes them
export function csvText(lines) {
    return `\ufeff${lines.map((line) => line.map((value) => cell(String(value))).join(",")).join("\r\n")}\r\n`;
}

const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// "fuad-draft-2026.csv": the league's wordmark (settings), then each part; an empty part is left out
export const fileName = (wordmark, ...parts) => `${[slug(wordmark) || "league", ...parts.map(slug).filter(Boolean)].join("-")}.csv`;

// a file the page made, saved as a download: on an iPhone, Safari asks first and keeps it in Files
export function saveFile(name, text) {
    const url = URL.createObjectURL(new Blob([text], {type: "text/csv;charset=utf-8"}));
    const link = Object.assign(document.createElement("a"), {href: url, download: name});
    document.body.appendChild(link);
    link.click();
    link.remove();
    // after the browser has started the download, which reads the blob
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}
