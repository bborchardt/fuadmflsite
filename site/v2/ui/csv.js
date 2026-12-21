// Downloads' button and saving (the files: ui/csv-model.js)

import {esc} from "./html.js";

const DOWNLOAD_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>';

// a quiet icon button; its label says what it saves
export const downloadButton = (label) => `<button type="button" class="fuad-download" aria-label="${esc(label)}" title="${esc(label)}">${DOWNLOAD_ICON}</button>`;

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
