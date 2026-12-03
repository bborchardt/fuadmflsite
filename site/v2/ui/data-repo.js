// The league's own repository, where its daily job keeps its data (docs/design.md: How it fits together)

// the repository a GitHub Pages address is published from, or null for any other address
export function repoOf(pagesUrl) {
    const url = new URL(pagesUrl);
    const owner = (url.hostname.match(/^([\w-]+)\.github\.io$/) || [])[1];
    const repo = url.pathname.split("/")[1];
    return owner && repo ? {owner, repo} : null;
}
