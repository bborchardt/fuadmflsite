// Safari keeps a grid's rows at their old heights when the width changes (a phone turned and back), so
// a row whose text wraps differently the other way up is left too short or too tall: the grids
// `selector` names under `root` are laid out afresh then, the page kept where it was scrolled to.
export function relayoutWhenTurned(root, selector) {
    let width = window.innerWidth;
    let shown = root.isConnected;
    window.addEventListener("resize", function relayout() {
        // a view drawn again in a new element (a screen that writes, on the home page) leaves this one for good; one
        // not yet in the page will be
        if (!root.isConnected) {
            if (shown) {
                window.removeEventListener("resize", relayout);
            }
            return;
        }
        shown = true;
        if (window.innerWidth === width) {
            return;
        }
        width = window.innerWidth;
        const scrolled = window.scrollY;
        root.querySelectorAll(selector).forEach((grid) => {
            grid.style.display = "none";
            grid.getBoundingClientRect();
            grid.style.display = "";
        });
        if (window.scrollY !== scrolled) {
            window.scrollTo(window.scrollX, scrolled);
        }
    });
}
