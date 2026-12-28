#!/usr/bin/env python3
"""Draw v2's home screen icons and an iPhone's launch pictures (site/v2/app/) from the wordmark, in
Night Game's colours and font.

    uv run --no-project --with playwright python tools/app-icons.py [WORDMARK] [--only icons|launch]

The wordmark stays inside the middle 80% circle, so Android can crop the same picture to any shape
(a maskable icon); an iPhone rounds the corners itself. A launch picture is the icon's design centred
on a whole screen, one for each iPhone screen in LAUNCH_SCREENS, as iOS shows one only at its
screen's exact size in pixels (site/v2/ui/web-app.js links them). The font comes from Google Fonts,
as v2's does.
"""
import html
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent.parent / "site" / "v2" / "app"
SIZES = {"icon-512.png": 512, "icon-192.png": 192, "apple-touch-icon.png": 180}
# iPhones' screens upright, in points, and pixels a point: as LAUNCH_PICTURES in site/v2/ui/web-app.js
LAUNCH_SCREENS = [
    (320, 568, 2),   # SE (1st generation)
    (375, 667, 2),   # 6s, 7, 8, SE (2nd and 3rd)
    (414, 736, 3),   # 6s, 7 and 8 Plus
    (375, 812, 3),   # X, XS, 11 Pro, 12 and 13 mini
    (414, 896, 2),   # XR, 11
    (414, 896, 3),   # XS Max, 11 Pro Max
    (390, 844, 3),   # 12, 13, 14, 16e
    (428, 926, 3),   # 12 and 13 Pro Max, 14 Plus
    (393, 852, 3),   # 14 Pro, 15, 15 Pro, 16
    (430, 932, 3),   # 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
    (402, 874, 3),   # 16 Pro, 17, 17 Pro
    (420, 912, 3),   # Air
    (440, 956, 3),   # 16 Pro Max, 17 Pro Max
]


# named by the screen's size in pixels, with no "@", as an iPhone showed a picture named so and not one with it
def launch_name(width, height, scale):
    return f"launch-{width * scale}x{height * scale}.png"

PAGE = """<!doctype html>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&display=block" rel="stylesheet">
<style>
  html, body { margin: 0; width: 100vw; height: 100vh; background: #0D1117; }
  body { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4vw; }
  .mark { font: 700 27vw/0.8 "Barlow Condensed", sans-serif; letter-spacing: 0.04em; color: #E9EDF2;
          margin-right: -0.04em; }
  .bar { width: 34vw; height: 3.4vw; border-radius: 1.7vw; background: #C8F43C; }
</style>
<div class="mark">%s</div><div class="bar"></div>
"""
# the icon's design on a screen: the wordmark two thirds the icon's size against the screen's width,
# as an icon is about a sixth of the screen
LAUNCH_PAGE = PAGE.replace("27vw/0.8", "18vw/0.8").replace("width: 34vw; height: 3.4vw; border-radius: 1.7vw",
                                                           "width: 23vw; height: 2.3vw; border-radius: 1.15vw")


def draw(browser, markup, path, width, height, scale=1):
    page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=scale)
    page.set_content(markup)
    page.evaluate("document.fonts.load('700 1em \"Barlow Condensed\"').then(() => document.fonts.ready).then(() => true)")
    # check() passes when no face is listed at all, as when the stylesheet didn't load
    if not page.evaluate("[...document.fonts].some((face) => face.family.includes('Barlow') && face.status === 'loaded')"):
        sys.exit("Barlow Condensed didn't load (offline?): stopped")
    page.screenshot(path=str(path))
    page.close()


def main():
    args = sys.argv[1:]
    only = None
    if "--only" in args:
        at = args.index("--only")
        only = args[at + 1] if at + 1 < len(args) else None
        del args[at:at + 2]
        if only not in ("icons", "launch"):
            sys.exit("--only takes icons or launch")
    wordmark = args[0] if args else "FUAD"
    OUT.mkdir(parents=True, exist_ok=True)
    written = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        if only != "launch":
            for name, size in SIZES.items():
                draw(browser, PAGE % html.escape(wordmark), OUT / name, size, size)
                written.append(name)
        if only != "icons":
            for width, height, scale in LAUNCH_SCREENS:
                name = launch_name(width, height, scale)
                draw(browser, LAUNCH_PAGE % html.escape(wordmark), OUT / name, width, height, scale)
                written.append(name)
        browser.close()
    print(f"wrote {', '.join(written)} to {OUT}")


if __name__ == "__main__":
    main()
