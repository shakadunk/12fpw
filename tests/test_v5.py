"""V5 preview page (/v5/). V2's archive and reading column with V3's motion, and one gesture at every
width: touch a photo and its week opens in place, the photo zooming out of the thumbnail; leave and it
flies home. No hover step and no preview layer on either a mouse or a finger.
Run after building:  python3 tests/test_v5.py"""
import subprocess, time, os, sys
from playwright.sync_api import sync_playwright

proj = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
shots = os.path.join(proj, "tests", "shots")
os.makedirs(shots, exist_ok=True)
srv = subprocess.Popen(["node", "scripts/serve.mjs"], cwd=proj, env={**os.environ, "PORT": "3279"}, stdout=subprocess.DEVNULL)
time.sleep(1)
B = "http://localhost:3279"
PAGE = os.environ.get("V5_PAGE", "/")   # the archive is the home page
res = []
def check(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + (("  " + str(extra)) if extra and not cond else ""))

slugs = sorted((d for d in os.listdir(os.path.join(proj, "issues")) if d[:4].isdigit()), key=lambda s: (int(s[:4]), int(s.split("-w")[1])), reverse=True)
N = len(slugs)
years = sorted({int(s[:4]) for s in slugs}, reverse=True)

OPEN = "() => document.getElementById('postView').classList.contains('open')"
FLY = "() => !!document.querySelector('.post-fly')"

with sync_playwright() as pw:
    br = pw.chromium.launch()

    # ---------------- the grid, V2's measurements ----------------
    pg = br.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
    pg.goto(B + PAGE, wait_until="load")
    pg.wait_for_timeout(1800)

    g = pg.evaluate("""() => {
      const weeks = [...document.querySelectorAll('.fg-week')];
      const row = document.querySelector('.fg-row');
      const cell = document.querySelector('.fg-cell');
      const img = cell.querySelector('img');
      const cb = cell.getBoundingClientRect(), ib = img.getBoundingClientRect();
      return {weeks: weeks.length, cells: document.querySelectorAll('.fg-cell img').length,
              perWeek: [...new Set(weeks.map(w => w.querySelectorAll('.fg-cell').length))],
              cols: getComputedStyle(row).gridTemplateColumns.split(' ').length,
              gap: getComputedStyle(row).gap,
              square: Math.abs(cb.width - cb.height) < 1.5,
              fit: getComputedStyle(img).objectFit,
              insideCell: ib.left >= cb.left - 0.5 && ib.right <= cb.right + 0.5,
              headStatic: getComputedStyle(document.querySelector('.site-head')).position,
              archTop: Math.round(document.getElementById('archive').getBoundingClientRect().top),
              overflow: document.documentElement.scrollWidth > innerWidth + 1,
              noPreview: !document.querySelector('.hover-preview, .preview-scrim, .top-overlay')}; }""")
    check("61 weeks", g["weeks"] == N, g["weeks"])
    check("732 photos", g["cells"] == N * 12, g["cells"])
    check("12 to a week", g["perWeek"] == [12], g["perWeek"])
    check("12 across on a desktop, one whole week to a row (V2)", g["cols"] == 12, g["cols"])
    check("V2's 3px gap between them", g["gap"].startswith("3px"), g["gap"])
    check("square cells", g["square"], g)
    check("photos shown whole, never cropped", g["fit"] == "contain", g["fit"])
    check("and sitting inside their square", g["insideCell"], g)
    check("the header is in the flow, so it scrolls away", g["headStatic"] == "static", g["headStatic"])
    check("the grid starts near the top (header + intro line), no blank landing to scroll past", g["archTop"] < 300, g["archTop"])   # V3/V4 landing was ~65vh
    check("no hover preview layer exists at all", g["noPreview"])

    # The title is centred on the screen, not in whatever gap the toggle and the years leave between them
    ttl = pg.evaluate("""() => { const b = document.querySelector('.site-head .site-name').getBoundingClientRect();
      return Math.abs((b.left + b.width / 2) - innerWidth / 2); }""")
    check("the title is centred on the screen", ttl <= 1.5, ttl)

    # The year stands in its own column and stays put while its weeks go by; the week number travels
    # with its own line of photos.
    # Resolve --mute and --text in whatever theme is running, rather than assuming one
    yr = pg.evaluate("""() => { const s = document.querySelector('.fg-sticky'), l = document.querySelector('.fg-label');
      const probe = document.createElement('span'); document.body.appendChild(probe);
      probe.style.color = 'var(--mute)'; const mute = getComputedStyle(probe).color;
      probe.style.color = 'var(--text)'; const text = getComputedStyle(probe).color;
      probe.remove();
      return {pos: getComputedStyle(s).position,
              year: getComputedStyle(s).color, week: getComputedStyle(l.querySelector('b')).color,
              mute: mute, text: text,
              inlineYearHidden: getComputedStyle(l.querySelector('.fg-yr')).display === 'none',
              yearLeftOfWeek: s.getBoundingClientRect().left < l.getBoundingClientRect().left,
              sections: document.querySelectorAll('.fg-year').length}; }""")
    check("the year sits to the left of the week number", yr["yearLeftOfWeek"], yr)
    check("one section per year", yr["sections"] == len(years), yr)
    check("the year is grey and sticky", yr["pos"] == "sticky" and yr["year"] == yr["mute"], yr)
    check("the week number keeps the text colour, not the grey", yr["week"] == yr["text"] and yr["week"] != yr["mute"], yr)
    check("and the year is not repeated on every line", yr["inlineYearHidden"], yr)

    # The space either side of the week number should read as the same gap. Measured on the painted
    # glyphs, not the boxes, and at both a one-digit and a two-digit week: left-aligning the number
    # would pile a one-digit week's slack onto the photo side, right-aligning it onto the year side.
    GAPS = """(wk) => {
      const lbl = document.querySelector('.fg-label[data-k="' + wk + '"]');
      const week = lbl.closest('.fg-week');
      const sticky = week.closest('.fg-year').querySelector('.fg-sticky');
      const ink = (el) => { const r = document.createRange(); r.selectNodeContents(el);
                            const b = r.getBoundingClientRect(); r.detach(); return b; };
      const y = ink(sticky), n = ink(lbl.querySelector('b'));
      const photos = week.querySelector('.fg-row').getBoundingClientRect();
      return {afterYear: n.left - y.right, beforePhotos: photos.left - n.right}; }"""
    for wk in ("2024-9", "2023-52"):
        gp = pg.evaluate(GAPS, wk)
        check("week %s sits evenly between the year and the photos" % wk.split("-")[1],
              abs(gp["afterYear"] - gp["beforePhotos"]) <= 1, gp)

    bounds = pg.evaluate("""() => [...document.querySelectorAll('.fg-year')].map(s => {
      const b = s.getBoundingClientRect(); return Math.round(b.top + scrollY); })""")
    pg.evaluate("window.scrollTo(0, %d)" % (bounds[1] - 400)); pg.wait_for_timeout(400)
    mid = pg.evaluate("() => Math.round(document.querySelector('.fg-sticky').getBoundingClientRect().top)")
    check("it stays put while that year's weeks scroll past", abs(mid - 12) <= 2, mid)
    pg.evaluate("window.scrollTo(0, %d)" % (bounds[1] + 40)); pg.wait_for_timeout(400)
    over = pg.evaluate("""() => [...document.querySelectorAll('.fg-sticky')].map(s =>
      Math.round(s.getBoundingClientRect().top))""")
    check("until the next year pushes it up into its place", over[0] < 0 and abs(over[1] - 12) <= 2, over)
    pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(400)
    check("no sideways scrolling at 1440", not g["overflow"])
    pg.screenshot(path=os.path.join(shots, "v5-desktop-landing.png"))

    # Hovering is feedback, never navigation: nothing opens, nothing covers the grid
    pg.locator(".fg-cell img").first.hover()
    pg.wait_for_timeout(900)
    check("resting on a photo opens nothing", not pg.evaluate(OPEN) and not pg.evaluate(FLY))
    check("and nothing is covering the grid", pg.evaluate(
        "() => !document.querySelector('[class*=preview]') && getComputedStyle(document.getElementById('archive')).visibility === 'visible'"))

    # ---------------- one gesture: a photo opens its week, at that photo ----------------
    th = pg.locator('.fg-cell img[data-k="2024-5"][data-n="7"]')
    th.scroll_into_view_if_needed(); pg.wait_for_timeout(400)
    start = pg.evaluate("""() => { const b = document.querySelector('.fg-cell img[data-k="2024-5"][data-n="7"]').getBoundingClientRect();
      return {w: b.width, cx: b.left + b.width / 2, cy: b.top + b.height / 2}; }""")
    gs = pg.evaluate("""() => { const t = document.querySelector('.fg-cell img[data-k="2024-5"][data-n="7"]');
      return {src: t.currentSrc, w: t.naturalWidth, h: t.naturalHeight}; }""")
    check("the grid draws its own small copies, not the 700px thumbnails",
          gs["src"].endswith("-g.jpg") and max(gs["w"], gs["h"]) <= 240, gs)
    asked = []
    def note(r):
        u = r.url
        if "/2024/week-5/" in u and "-g" not in u.rsplit("/", 1)[1]: asked.append(u.rsplit("/", 1)[1].split("-")[0].split(".")[0])
    pg.on("request", note)
    # measured in the very frame it is launched, before it has travelled: where it starts, not how fast
    air = pg.evaluate("""() => { document.querySelector('.fg-cell img[data-k="2024-5"][data-n="7"]').click();
      const f = document.querySelector('.post-fly');
      if (!f) return null;
      const b = f.getBoundingClientRect();
      return {w: b.width, cx: b.left + b.width / 2, cy: b.top + b.height / 2}; }""")
    check("clicking a photo starts a flight", air is not None)
    if air:
        check("which begins on the thumbnail it came from",
              abs(air["cx"] - start["cx"]) < 90 and abs(air["cy"] - start["cy"]) < 90, (air, start))
    # The photo must be seen lifting off the archive. Taking the grid out of view while the copy is in
    # the air leaves it crossing a blank page, which is what it used to do.
    check("and the grid is still there underneath it, not blanked out",
          pg.evaluate("() => getComputedStyle(document.getElementById('archive')).visibility") == "visible")
    pg.wait_for_timeout(200)
    sw = pg.evaluate("() => { const f = document.querySelector('.post-fly'); return f ? f.getAttribute('src') : null; }")
    check("mid-flight the small copy has given way to the full-size photo", sw is not None and "-g." not in sw, sw)
    pr = pg.evaluate("() => [...document.querySelectorAll('#postStack img')].map(i => i.fetchPriority + '/' + i.loading)")
    dist = [abs(int(x) - 7) for x in asked]
    check("the whole week is asked for at once, at high priority, none left for later",
          len(set(asked)) == 12 and set(pr) == {"high/eager"}, {"asked": asked, "priority": pr})
    check("nearest first, so the photo you clicked starts ahead of the rest", asked[:1] == ["07"] and dist == sorted(dist), asked)
    pg.wait_for_timeout(1200)
    po = pg.evaluate("""() => { const st = document.getElementById('postStack');
      const b = st.children[6].getBoundingClientRect();
      const ws = [...st.querySelectorAll('img')].map(i => Math.round(i.getBoundingClientRect().width));
      const a = st.querySelector('a');
      return {open: document.getElementById('postView').classList.contains('open'), hash: location.hash,
              head: document.getElementById('postHead').innerText.replace(/\\s+/g, ' ').trim(),
              off: Math.round((b.top + b.height / 2) - innerHeight / 2),
              scrim: document.getElementById('postScrim').classList.contains('fx'),
              text: document.getElementById('postText').innerText.length,
              widths: [...new Set(ws)], col: Math.round(st.clientWidth),
              ratioOk: [...st.querySelectorAll('img')].every(i => !i.naturalWidth ||
                 Math.abs(i.getBoundingClientRect().width / i.getBoundingClientRect().height - i.naturalWidth / i.naturalHeight) < 0.02),
              href: a && a.getAttribute('href'), target: a && a.getAttribute('target'),
              gridHidden: document.getElementById('archive').style.visibility,
              fly: !!document.querySelector('.post-fly')}; }""")
    check("the week opens", po["open"] and po["head"] == "WEEK 5 2024", po)
    check("at the photo that was clicked", abs(po["off"]) < 60, po["off"])
    check("the address carries the photo", po["hash"] == "#2024-w5-i7", po["hash"])
    check("the page behind is blurred and darkened", po["scrim"])
    check("the week's own writing is shown", po["text"] > 0, po["text"])
    check("every photo is the width of V2's column", len(po["widths"]) == 1 and po["widths"][0] == po["col"], po)
    check("V2's column is about 640px of content", 600 <= po["col"] <= 680, po["col"])
    check("and each keeps its own proportions", po["ratioOk"])
    check("photos carry the reverse-image link", "lens.google.com" in (po["href"] or "") and po["target"] == "_blank", po["href"])
    # Kept drawn under the week: hiding it let Safari drop its pixels, and the flight home then froze
    # redrawing them. Only a pinch or Smart Zoom hides it, since Safari's overlay can slip during one.
    check("the grid stays drawn under the week, ready for the flight home", po["gridHidden"] != "hidden", po["gridHidden"])
    VIS = "() => getComputedStyle(document.getElementById('archive')).visibility"
    pg.evaluate("() => window.dispatchEvent(new Event('gesturestart'))")
    check("a pinch-zoom in the week takes the grid out of view at once", pg.evaluate(VIS) == "hidden")
    pg.evaluate("() => window.dispatchEvent(new Event('gestureend'))")
    pg.wait_for_timeout(100)
    check("and keeps it out until the zoom has settled", pg.evaluate(VIS) == "hidden")
    pg.wait_for_timeout(400)
    check("then puts it back once the page is at 100% again", pg.evaluate(VIS) == "visible")
    check("the flying copy is tidied away", not po["fly"])
    # The week ends where its photos end: a margin after the last one, not half a screen of nothing
    tail = pg.evaluate("""() => { const v = document.getElementById('postView'), st = document.getElementById('postStack');
      const last = st.children[st.children.length - 1];
      const was = v.scrollTop; v.scrollTop = v.scrollHeight;
      const gap = v.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
      v.scrollTop = was;
      return {gap: Math.round(gap), vh: Math.round(v.getBoundingClientRect().height)}; }""")
    check("no dead space after the last photo", tail["gap"] < tail["vh"] * 0.25, tail)
    pg.screenshot(path=os.path.join(shots, "v5-desktop-post.png"))

    # ---------------- leaving: it flies home to its own thumbnail ----------------
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(200)
    check("leaving starts the flight back", pg.evaluate(FLY))
    # The archive has to be back before the photo starts for home, or the flight crosses a blank page
    # and the grid only reappears once it has landed.
    check("and the grid is already back for it to land on",
          pg.evaluate("() => getComputedStyle(document.getElementById('archive')).visibility") == "visible")
    pg.wait_for_timeout(1500)
    home = pg.evaluate("""() => { const t = document.querySelector('.fg-cell img[data-k="2024-5"][data-n="7"]');
      const b = t.getBoundingClientRect();
      return {open: document.getElementById('postView').classList.contains('open'),
              thumbShown: getComputedStyle(t).visibility === 'visible',
              onScreen: b.top >= -1 && b.bottom <= innerHeight + 1,
              fly: !!document.querySelector('.post-fly'),
              grid: getComputedStyle(document.getElementById('archive')).visibility,
              hash: location.hash}; }""")
    check("the week closes", not home["open"], home)
    check("the photo lands back on its own thumbnail", home["thumbShown"] and home["onScreen"], home)
    check("the grid is back", home["grid"] == "visible", home["grid"])
    check("nothing is left flying", not home["fly"])
    check("and the address is back at the archive", home["hash"] in ("", "#"), home["hash"])

    # ---------------- the week number opens the writing ----------------
    lbl = pg.locator('.fg-label[data-k="2024-5"]')
    lbl.scroll_into_view_if_needed(); pg.wait_for_timeout(300)
    lbl.click()
    pg.wait_for_timeout(900)
    wk = pg.evaluate("""() => ({hash: location.hash, top: Math.round(document.getElementById('postView').scrollTop),
      textTop: Math.round(document.getElementById('postText').getBoundingClientRect().top),
      shown: !document.getElementById('postText').hidden})""")
    check("the week number opens the week at the top", wk["hash"] == "#2024-w5" and wk["top"] == 0, wk)
    check("with the writing on screen", wk["shown"] and 0 < wk["textTop"] < 900, wk)

    # ---------------- < and > for the weeks either side ----------------
    ST = """() => { const h = document.getElementById('postHead').getBoundingClientRect(),
      p = document.getElementById('postPrev'), n = document.getElementById('postNext'),
      col = document.querySelector('.post-view .col'), cs = getComputedStyle(col),
      inner = {l: col.getBoundingClientRect().left + parseFloat(cs.paddingLeft), r: col.getBoundingClientRect().right - parseFloat(cs.paddingRight)},
      pr = p.getBoundingClientRect(), nr = n.getBoundingClientRect();
      return {hash: location.hash, head: document.getElementById('postHead').innerText.replace(/\\s+/g, ' ').trim(),
              prev: getComputedStyle(p).visibility, next: getComputedStyle(n).visibility, top: Math.round(document.getElementById('postView').scrollTop),
              len: history.length, line: Math.abs((pr.top + pr.height / 2) - (h.top + h.height / 2)) < 4 && Math.abs((nr.top + nr.height / 2) - (h.top + h.height / 2)) < 4,
              ends: Math.abs(pr.left + 10 - inner.l) < 3 && Math.abs(nr.right - 10 - inner.r) < 3}; }"""
    s0 = pg.evaluate(ST)
    check("the week's title has < and > in line with it, at the two ends of the text column", s0["line"] and s0["ends"], s0)
    pg.click("#postPrev"); pg.wait_for_timeout(500)
    s1 = pg.evaluate(ST)
    check("< opens the week before, from its top", s1["hash"] == "#2024-w4" and s1["head"].upper() == "WEEK 4 2024" and s1["top"] == 0, s1)
    check("in place, without adding to the history", s1["len"] == s0["len"], (s0["len"], s1["len"]))
    pg.click("#postNext"); pg.wait_for_timeout(300); pg.click("#postNext"); pg.wait_for_timeout(500)
    check("> opens the week after", pg.evaluate(ST)["hash"] == "#2024-w6")
    pg.keyboard.press("ArrowLeft"); pg.wait_for_timeout(400)
    check("the arrow keys do the same", pg.evaluate(ST)["hash"] == "#2024-w5")
    pg.wait_for_timeout(300)
    wp = pg.evaluate("""() => new Promise(res => { document.getElementById('postNext').click();
      setTimeout(() => { const w = document.querySelector('.week-wipe'), c = document.querySelector('.post-view .col');
        res({w: w ? new DOMMatrix(getComputedStyle(w).transform).m41 : null, c: new DOMMatrix(getComputedStyle(c).transform).m41,
             ids: document.querySelectorAll('#postHead').length, curve: w && getComputedStyle(w).transitionTimingFunction}); }, 200); })""")
    check("> wipes the week off to the left as the next one comes in from the right",
          wp["w"] is not None and wp["w"] < -50 and wp["c"] > 0 and wp["ids"] == 1, wp)
    check("on the zoom's own curve", wp["curve"] == "cubic-bezier(0.4, 0, 0.2, 1)", wp)
    pg.wait_for_timeout(500)
    check("and clears away once it has gone", pg.evaluate("() => !document.querySelector('.week-wipe') && document.querySelector('.post-view .col').style.transform === ''"))
    pg.click("#postPrev"); pg.wait_for_timeout(700)
    pg.evaluate("() => { history.replaceState(null, '', '#2024-w1'); dispatchEvent(new HashChangeEvent('hashchange')); }"); pg.wait_for_timeout(500)
    pg.click("#postPrev"); pg.wait_for_timeout(500)
    check("< crosses from the first week of a year into the last of the year before", pg.evaluate(ST)["hash"] == "#2023-w52")
    pg.evaluate("() => { history.replaceState(null, '', '#2024-w9'); dispatchEvent(new HashChangeEvent('hashchange')); }"); pg.wait_for_timeout(500)
    check("the newest week has no >", pg.evaluate(ST)["next"] == "hidden" and pg.evaluate(ST)["prev"] == "visible")
    pg.evaluate("() => { history.replaceState(null, '', '#2023-w1'); dispatchEvent(new HashChangeEvent('hashchange')); }"); pg.wait_for_timeout(500)
    check("the oldest week has no <", pg.evaluate(ST)["prev"] == "hidden" and pg.evaluate(ST)["next"] == "visible")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(1400)

    # ---------------- one scrollbar at a time (desktop) ----------------
    sb = br.new_page(viewport={"width": 1440, "height": 900})
    sb.goto(B + PAGE, wait_until="load"); sb.wait_for_timeout(800)
    SB = """() => ({overflow: getComputedStyle(document.documentElement).overflowY, y: pageYOffset,
      x: Math.round(document.querySelector('.fg-cell img[data-k="2024-5"][data-n="4"]').parentNode.getBoundingClientRect().left)})"""
    t = sb.locator('.fg-cell img[data-k="2024-5"][data-n="4"]'); t.scroll_into_view_if_needed(); sb.wait_for_timeout(300)
    s0 = sb.evaluate(SB); t.click(); sb.wait_for_timeout(1400); s1 = sb.evaluate(SB)
    check("desktop: with a week open the page underneath stops scrolling, so only the week has a scrollbar",
          s0["overflow"] == "auto" and s1["overflow"] == "hidden", (s0, s1))
    check("desktop: without the grid moving under it", s1["x"] == s0["x"] and s1["y"] == s0["y"], (s0, s1))
    sb.mouse.move(720, 450); sb.mouse.wheel(0, 600); sb.wait_for_timeout(300)
    check("desktop: scrolling the week does not move the page beneath", sb.evaluate(SB)["y"] == s0["y"])
    sb.click("#postBack"); sb.wait_for_timeout(1300)
    check("desktop: and closing gives the page its scrolling back", sb.evaluate(SB)["overflow"] == "auto")
    sb.close()

    # ---------------- the week's own bar: ← ARCHIVE and the theme toggle ----------------
    for w, h, mob in ((1440, 900, False), (390, 760, True)):
        wb = br.new_page(viewport={"width": w, "height": h}, is_mobile=mob, has_touch=mob)
        wb.goto(B + PAGE, wait_until="load"); wb.wait_for_timeout(800)
        tag = "desktop" if not mob else "phone"
        wb.locator('.fg-label[data-k="2024-5"]').click(); wb.wait_for_timeout(1200)
        WB = """() => { const b = document.getElementById('weekBar'), r = b.getBoundingClientRect(), ps = getComputedStyle(b, '::before'),
          a = document.getElementById('postBack').getBoundingClientRect(), t = b.querySelector('.theme-toggle').getBoundingClientRect();
          return {show: b.classList.contains('show') && r.top >= -1, frost: +ps.opacity, blur: ps.backdropFilter || ps.webkitBackdropFilter,
                  archiveLeft: a.left < innerWidth / 4, toggleRight: t.right > innerWidth * 3 / 4, y: document.getElementById('postView').scrollTop,
                  step: parseFloat(getComputedStyle(document.getElementById('postNext')).fontSize)}; }"""
        b0 = wb.evaluate(WB)
        check(tag + ": the week has its own bar, ← ARCHIVE on the left and the theme toggle on the right",
              b0["show"] and b0["archiveLeft"] and b0["toggleRight"], b0)
        check(tag + ": clear at the top of the week, so it does not blur the title", b0["frost"] < 0.05, b0)
        check(tag + ": the < and > are a size up from the title", b0["step"] >= 18, b0["step"])
        wb.evaluate("() => document.getElementById('postView').scrollBy(0, 1200)"); wb.wait_for_timeout(300)
        check(tag + ": scrolling down, it lingers a moment", wb.evaluate(WB)["show"])
        wb.wait_for_timeout(2000)
        check(tag + ": then slides away", not wb.evaluate("() => document.getElementById('weekBar').classList.contains('show')"))
        wb.evaluate("() => document.getElementById('postView').scrollBy(0, -150)"); wb.wait_for_timeout(600)
        b1 = wb.evaluate(WB)
        check(tag + ": and comes back on the way up, frosted like the archive's bar", b1["show"] and b1["frost"] > 0.95 and "blur" in (b1["blur"] or ""), b1)
        wb.click("#weekBar .theme-toggle"); wb.wait_for_timeout(700)
        check(tag + ": its toggle changes the theme, and the archive's toggles follow",
              len(set(wb.evaluate("() => [...document.querySelectorAll('.theme-toggle')].map(t => t.getAttribute('aria-label'))"))) == 1)
        wb.close()

    # ---------------- the bar stays put from the archive into a week and back ----------------
    HAND = """(act) => new Promise(res => { const out = [], t0 = performance.now();
      const vis = (el) => { const cs = getComputedStyle(el), r = el.getBoundingClientRect(); return cs.visibility === 'visible' && +cs.opacity > 0.02 && r.bottom > 0; };
      const ic = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; };
      const f = () => { const sv = vis(document.getElementById('slimbar')), wv = vis(document.getElementById('weekBar'));
        out.push({t: Math.round(performance.now() - t0), slim: sv, week: wv, icon: sv ? ic('#slimbar .theme-toggle') : wv ? ic('#weekBar .theme-toggle') : null,
                  frost: +getComputedStyle(sv ? document.getElementById('slimbar') : document.getElementById('weekBar'), '::before').opacity});
        if (performance.now() - t0 < 700) requestAnimationFrame(f); else res(out); };
      requestAnimationFrame(f); eval(act); })"""
    for w, h, mob in ((1440, 900, False), (390, 760, True)):
        tag = "desktop" if not mob else "phone"
        hp = br.new_page(viewport={"width": w, "height": h}, is_mobile=mob, has_touch=mob)
        hp.goto(B + PAGE, wait_until="load"); hp.wait_for_timeout(800)
        # Scroll down, then up a little (so the archive's bar shows), landing with a photo mid-screen, not a week's writing.
        T = hp.evaluate("() => { const i = [...document.querySelectorAll('.fg-cell img')].find(i => i.getBoundingClientRect().top + scrollY > 3200); return Math.round(i.getBoundingClientRect().top + scrollY - innerHeight / 2); }")
        hp.evaluate(f"() => scrollTo(0, {T + 100})"); hp.wait_for_timeout(300); hp.evaluate(f"() => scrollTo(0, {T})"); hp.wait_for_timeout(400)
        hp.evaluate("() => { window.__pick = [...document.querySelectorAll('.fg-cell img')].find(i => { const r = i.getBoundingClientRect(); return r.top > 200 && r.bottom < innerHeight - 50; }); }")
        icon0 = hp.evaluate("() => { const r = document.querySelector('#slimbar .theme-toggle').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }")
        tr = hp.evaluate(HAND, "window.__pick.click()")
        check(tag + ": opening a week while the archive's bar shows, a bar is on screen in every frame",
              all(r["slim"] or r["week"] for r in tr) and tr[-1]["week"], [(r["t"], r["slim"], r["week"]) for r in tr[:4]])
        check(tag + ": with the theme icon held in exactly the same place, frosted throughout",
              all(r["icon"] == icon0 and r["frost"] > 0.95 for r in tr if r["icon"]), (icon0, tr[:3]))
        hp.wait_for_timeout(400)
        tr = hp.evaluate(HAND, "document.getElementById('postBack').click()")
        check(tag + ": and back again on leaving, without a gap", all(r["slim"] or r["week"] for r in tr) and tr[-1]["slim"] and not tr[-1]["week"],
              [(r["t"], r["slim"], r["week"]) for r in tr[:4]])
        hp.close()

    # ---------------- the keyboard in the grid ----------------
    kb = br.new_page(viewport={"width": 1440, "height": 900})
    kb.goto(B + PAGE, wait_until="load"); kb.wait_for_timeout(800)
    AT = """() => { const a = document.activeElement; return a.dataset && a.dataset.k ? a.dataset.k + (a.dataset.n ? '#' + a.dataset.n : ' label') : (a.id || a.tagName); }"""
    for _ in range(4): kb.keyboard.press("Tab")   # YEAR, theme, Join the list, then the first week
    check("keyboard: Tab goes week to week, not through every photo", kb.evaluate(AT) == "2024-9 label", kb.evaluate(AT))
    walk = []
    for key in ("ArrowRight", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"):
        kb.keyboard.press(key); walk.append(kb.evaluate(AT))
    check("keyboard: the arrows step onto the photos and move between them, up and down following the rows on screen",
          walk == ["2024-9#1", "2024-9#2", "2024-8#2", "2024-8#1", "2024-9#1"], walk)
    kb.keyboard.press("ArrowRight"); kb.keyboard.press("Enter"); kb.wait_for_timeout(1400)
    check("keyboard: Enter opens the photo you are on", kb.evaluate("() => location.hash") == "#2024-w9-i2")
    kb.keyboard.press("Escape"); kb.wait_for_timeout(1300)
    check("keyboard: closing puts you back on that photo, not at the top of the page", kb.evaluate(AT) == "2024-9#2", kb.evaluate(AT))
    check("keyboard: with a visible ring on it", kb.evaluate("() => document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle === 'solid'"))
    kb.close()
    kp = br.new_page(viewport={"width": 390, "height": 844})
    kp.goto(B + PAGE, wait_until="load"); kp.wait_for_timeout(800)
    for _ in range(4): kp.keyboard.press("Tab")
    for key in ("ArrowRight", "ArrowDown"): kp.keyboard.press(key)
    check("keyboard, 3 across: down goes to the photo below in the same week", kp.evaluate(AT) == "2024-9#4", kp.evaluate(AT))
    kp.close()

    # ---------------- a two-finger swipe on a trackpad (desktop) ----------------
    pg.locator('.fg-cell img[data-k="2024-5"][data-n="4"]').click(); pg.wait_for_timeout(1500)
    pg.mouse.move(720, 450)
    PS = """() => { const v = document.getElementById('postView');
      return {open: v.classList.contains('open'), t: v.style.transform, scrim: +getComputedStyle(document.getElementById('postScrim')).opacity,
              top: Math.round(v.scrollTop), hash: location.hash}; }"""
    for _ in range(5): pg.mouse.wheel(-20, 0)
    tp = pg.evaluate(PS)
    check("desktop: two fingers swiped right move the week with them", tp["t"] == "translateX(100px)" and tp["open"], tp)
    check("desktop: while the blurred grid starts to show through", tp["scrim"] < 0.99, tp)
    pg.wait_for_timeout(700)
    tp = pg.evaluate(PS)
    check("desktop: a short swipe settles back into the week", tp["t"] == "" and tp["open"] and tp["scrim"] == 1, tp)
    top0 = tp["top"]
    for _ in range(4): pg.mouse.wheel(0, 120)
    pg.wait_for_timeout(300)
    tp = pg.evaluate(PS)
    check("desktop: scrolling up and down is left alone", tp["top"] > top0 and tp["t"] == "", tp)
    pg.evaluate("""() => { window.__fly = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
      if (n.classList && n.classList.contains('post-fly')) window.__fly.push(Math.round(n.getBoundingClientRect().left)); })))
      .observe(document.body, {childList: true, subtree: true}); }""")
    for _ in range(14): pg.mouse.wheel(-40, 0)
    for _ in range(6): pg.mouse.wheel(-30, 0)   # the rest of the same gesture, and its momentum
    pg.wait_for_timeout(1200)
    tp = pg.evaluate(PS)
    fl = pg.evaluate("() => window.__fly")
    check("desktop: a long swipe sends the photo home, from where the swipe left it", not tp["open"] and len(fl) == 1 and fl[0] > 400, {"state": tp, "flight starts at x": fl})
    check("desktop: and the rest of the gesture does not carry on into the browser's own back", tp["hash"] == "" and pg.url.endswith(PAGE), pg.url)

    # ---------------- a shared link, and the Back button ----------------
    pg.goto(B + PAGE + "#2024-w3-i8", wait_until="load")
    pg.wait_for_timeout(1500)
    check("a shared link opens straight into that week", pg.evaluate(OPEN))
    dl = pg.evaluate("""() => { const b = document.getElementById('postStack').children[7].getBoundingClientRect();
      return Math.round((b.top + b.height / 2) - innerHeight / 2); }""")
    check("on the photo the link names", abs(dl) < 60, dl)
    pg.click("#postBack")
    pg.wait_for_timeout(1600)
    check("ARCHIVE returns to the grid", not pg.evaluate(OPEN))

    t4 = pg.locator('.fg-cell img[data-k="2023-40"][data-n="4"]')
    t4.scroll_into_view_if_needed(); pg.wait_for_timeout(300)
    t4.click(); pg.wait_for_timeout(1500)
    pg.go_back()
    pg.wait_for_timeout(1600)
    bk = pg.evaluate("""() => { const t = document.querySelector('.fg-cell img[data-k="2023-40"][data-n="4"]');
      return {open: document.getElementById('postView').classList.contains('open'),
              thumbShown: getComputedStyle(t).visibility === 'visible'}; }""")
    check("the browser Back button also closes and flies home", not bk["open"] and bk["thumbShown"], bk)

    # ---------------- header: YEAR menu at the left, the theme icon at the right ----------------
    hd = pg.evaluate("""() => { const h = document.querySelector('.site-head').getBoundingClientRect();
      const y = document.querySelector('.site-head .year-btn').getBoundingClientRect();
      const t = document.querySelector('.site-head .theme-toggle').getBoundingClientRect();
      const menu = document.querySelector('.site-head .years');
      return {yearLeft: y.left - h.left, toggleRight: h.right - t.right, label: document.querySelector('.site-head .year-btn').textContent,
              closed: menu.hidden, items: [...menu.querySelectorAll('button')].map(b => b.textContent)}; }""")
    check("YEAR sits in the left corner, the theme toggle in the right", hd["yearLeft"] <= 41 and hd["toggleRight"] <= 41, hd)
    check("the menu starts closed and lists ALL, then each year oldest first",
          hd["label"] == "YEAR" and hd["closed"] and hd["items"] == ["ALL"] + [str(y) for y in sorted(years)], hd)
    pg.locator('.site-head .year-btn').click(); pg.wait_for_timeout(150)
    check("YEAR opens it", pg.evaluate("() => !document.querySelector('.site-head .years').hidden"))
    pg.mouse.wheel(0, 30); pg.wait_for_timeout(150)
    check("a nudge of the page leaves it open", pg.evaluate("() => !document.querySelector('.site-head .years').hidden"))
    pg.click(".site-head .site-name"); pg.wait_for_timeout(150)
    check("a click anywhere else closes it", pg.evaluate("() => document.querySelector('.site-head .years').hidden"))
    pg.locator('.site-head .year-btn').click(); pg.wait_for_timeout(150)
    pg.locator('.site-head .years button[data-filter="2024"]').click()
    pg.wait_for_timeout(300)
    check("choosing a year closes the menu and names the year in both copies",
          pg.evaluate("() => [...document.querySelectorAll('.year-btn')].map(b => b.textContent)") == ["2024", "2024"]
          and pg.evaluate("() => document.querySelector('.site-head .years').hidden"))
    # Whole sections are hidden, so offsetParent rather than the week's own display tells you what is left
    yf = pg.evaluate("""() => {
      const shown = [...document.querySelectorAll('.fg-week')].filter(w => w.offsetParent !== null);
      return {shown: shown.length, years: [...new Set(shown.map(w => w.dataset.year))],
              stickies: [...document.querySelectorAll('.fg-sticky')].filter(s => s.offsetParent !== null).length,
              marked: [...document.querySelectorAll('.years button[data-filter="2024"]')].every(b => b.classList.contains('active'))}; }""")
    check("the year filter shows only that year", yf["years"] == ["2024"], yf)
    check("and the hidden year takes its sticky label with it", yf["stickies"] <= 1, yf)
    check("and both copies of the years are marked", yf["marked"], yf)
    pg.locator('.site-head .year-btn').click(); pg.wait_for_timeout(150)
    pg.locator('.site-head .years button[data-filter="all"]').click()
    pg.wait_for_timeout(300)
    check("ALL brings them back, and the label back to YEAR", pg.evaluate("() => document.querySelector('.year-btn').textContent") == "YEAR")
    check("ALL brings them back", pg.evaluate("() => [...document.querySelectorAll('.fg-week')].filter(w => getComputedStyle(w).display !== 'none').length") == N)

    was = pg.evaluate("() => document.documentElement.dataset.theme")
    pg.evaluate("""() => { window.__vt = 0; const vt = document.startViewTransition.bind(document);
      document.startViewTransition = (cb) => { window.__vt++; return vt(cb); }; }""")
    pg.evaluate("""() => { window.__rays = []; const t0 = performance.now(), ray = document.querySelector('.site-head .ic-ray');
      const f = () => { window.__rays.push(+parseFloat(getComputedStyle(ray).strokeDashoffset)); if (performance.now() - t0 < 900) requestAnimationFrame(f); };
      requestAnimationFrame(f); }""")
    pg.locator(".site-head .theme-toggle").click()
    pg.wait_for_timeout(950)
    fade = pg.evaluate("() => ({vt: window.__vt, rays: window.__rays})")
    between = [r for r in fade["rays"] if 0.1 < r < 2.3]
    mid = between[0] if between else -1
    check("the page crossfades to the other theme as one picture, drawn by the browser rather than repainted", fade["vt"] == 1, fade)
    check("the icon changes over, not in one jump (rays growing out or drawing in)", len(between) >= 2, fade["rays"][::3])
    # browsers without view transitions fade the colours instead, switched on for the change only
    pg.evaluate("() => { window.__noViewTransition = true; document.querySelector('.site-head .theme-toggle').click(); }")
    pg.wait_for_timeout(100)
    fb = pg.evaluate("() => ({on: document.documentElement.classList.contains('theme-fading'), t: getComputedStyle(document.body).transition})")
    check("without view transitions it falls back to fading the colours", fb["on"] and "background-color 0.55s" in fb["t"], fb)
    pg.wait_for_timeout(800)
    check("and that fade switches itself off afterwards", pg.evaluate("() => !document.documentElement.classList.contains('theme-fading')"))
    pg.evaluate("() => { document.querySelector('.site-head .theme-toggle').click(); window.__noViewTransition = false; }")
    pg.wait_for_timeout(800)
    other = "dark" if was == "light" else "light"
    th2 = pg.evaluate("""() => ({theme: document.documentElement.dataset.theme,
      both: [...document.querySelectorAll('.theme-toggle')].map(t => +getComputedStyle(t.querySelector('.ic-ray')).strokeDashoffset.replace('px', '') > 2.3 ? 'ic-moon' : 'ic-sun'),
      saved: localStorage.getItem('theme')})""")
    check("the theme toggle switches and is remembered", th2["theme"] == other and th2["saved"] == other, (was, th2))
    check("and both copies say the same thing", len(set(th2["both"])) == 1, th2["both"])
    check("the toggle now shows the one you came from: the sun for light, the moon (a plain circle) for dark",
          th2["both"][0] == {"light": "ic-sun", "dark": "ic-moon"}[was], (was, th2["both"]))
    pg.locator(".site-head .theme-toggle").click(); pg.wait_for_timeout(200)
    check("switching back to the device's own mode stops saving a choice",
          pg.evaluate("() => localStorage.getItem('theme')") is None)

    check("no page errors anywhere in that", not errors, errors[:3])
    pg.close()

    # ---------------- the scroll-up bar (V2) ----------------
    sp = br.new_page(viewport={"width": 1440, "height": 900})
    sp.goto(B + PAGE, wait_until="load")
    sp.wait_for_timeout(1500)
    sp.mouse.move(720, 700)   # park the pointer off the bar, or resting on it holds it open
    SHOW = "() => document.getElementById('slimbar').classList.contains('show')"
    check("no bar at the top of the page", not sp.evaluate(SHOW))
    sp.evaluate("window.scrollTo(0, 2000)"); sp.wait_for_timeout(250)
    check("the first scroll down shows it once, as a hint", sp.evaluate(SHOW))
    sp.wait_for_timeout(2400)
    check("then it goes away", not sp.evaluate(SHOW))
    sp.evaluate("window.scrollTo(0, 4000)"); sp.wait_for_timeout(400)
    check("and stays away while you head down", not sp.evaluate(SHOW))
    sp.evaluate("window.scrollTo(0, 3000)"); sp.wait_for_timeout(400)
    check("heading back up brings it in", sp.evaluate(SHOW))
    # V2's frosted band, not a flat panel: the tint and blur live on ::before, feathered along the bottom
    bar = sp.evaluate("""() => { const s = document.getElementById('slimbar');
      const be = getComputedStyle(s, '::before');
      return {top: Math.round(s.getBoundingClientRect().top),
              tint: be.backgroundColor, blur: be.backdropFilter || be.webkitBackdropFilter,
              feather: be.maskImage || be.webkitMaskImage,
              flat: getComputedStyle(s).borderBottomWidth,
              years: s.querySelectorAll('.years button').length, hasTop: !!s.querySelector('#slimTop')}; }""")
    check("sitting at the top", bar["top"] <= 1, bar)
    check("frosted, not a flat panel", "blur" in (bar["blur"] or "") and bar["tint"] != "rgba(0, 0, 0, 0)", bar)
    check("and feathered out along the bottom instead of ruled off",
          "gradient" in (bar["feather"] or "") and bar["flat"] == "0px", bar)
    db = sp.evaluate("""() => { const bar = document.getElementById('slimbar'), b = bar.getBoundingClientRect();
      const t = bar.querySelector('.slim-top').getBoundingClientRect(), ps = getComputedStyle(bar, '::before');
      return {above: t.top - b.top, below: b.bottom - t.bottom, fade: -parseFloat(ps.bottom),
              mask: ps.webkitMaskImage || ps.maskImage}; }""")
    check("desktop: as solid under its words as above them", abs(db["above"] - db["below"]) <= 1, db)
    check("desktop: then feathers out over a long eased run below the bar", db["fade"] >= 30 and db["mask"].count("rgba") >= 3, db)
    check("carrying every year plus ALL", bar["years"] == len(years) + 1, bar["years"])
    sp.click("#slimTop")
    sp.wait_for_timeout(2200)
    check("TOP glides back to the start", sp.evaluate("() => pageYOffset") == 0)
    check("and the bar steps aside once you are there", not sp.evaluate(SHOW))
    sp.close()

    # ---------------- phone: the same page, fewer columns ----------------
    ph = br.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    perrs = []
    ph.on("pageerror", lambda e: perrs.append(str(e)))
    ph.goto(B + PAGE, wait_until="load")
    ph.wait_for_timeout(1600)
    m = ph.evaluate("""() => { const row = document.querySelector('.fg-row');
      const cell = document.querySelector('.fg-cell'), img = cell.querySelector('img');
      const cb = cell.getBoundingClientRect();
      return {cols: getComputedStyle(row).gridTemplateColumns.split(' ').length,
              gap: getComputedStyle(row).gap, square: Math.abs(cb.width - cb.height) < 1.5,
              fit: getComputedStyle(img).objectFit,
              label: document.querySelector('.fg-label').innerText.replace(/\\s+/g, ' ').trim(),
              name: document.querySelector('.site-name').innerText.trim(),
              overflow: document.documentElement.scrollWidth > innerWidth + 1}; }""")
    check("phone: 3 across (V2)", m["cols"] == 3, m["cols"])
    p3 = br.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=3, has_touch=True, is_mobile=True)
    p3.goto(B + PAGE, wait_until="load"); p3.wait_for_timeout(800)
    pgs = p3.evaluate("() => document.querySelector('.fg-cell img').currentSrc")
    check("phone: at an iPhone's 3x the grid draws the 480px copies", pgs.endswith("-g2.jpg"), pgs)
    p3.close()
    check("phone: V2's 2px gap", m["gap"].startswith("2px"), m["gap"])
    check("phone: square cells, photos still shown whole", m["square"] and m["fit"] == "contain", m)
    check("phone: each week reads Week, number, year", m["label"].upper() == "WEEK 9 2024", m["label"])
    check("phone: the title shortens", m["name"] == "12FPW", m["name"])
    hc = ph.evaluate("() => ['.site-head .year-btn', '.site-head .site-name', '.site-head .theme-toggle'].map(s => getComputedStyle(document.querySelector(s)).color)")
    check("phone: YEAR and the theme toggle are the title's colour", len(set(hc)) == 1, hc)
    check("phone: no sideways scrolling at 390", not m["overflow"])
    cl = ph.evaluate("""() => { const w = document.querySelectorAll('.fg-week')[1], prev = document.querySelectorAll('.fg-week')[0];
      const l = w.querySelector('.fg-label'), b = l.querySelector('b'), r = document.createRange();
      r.setStart(b, 0); r.setEndAfter(l.querySelector('.fg-yr')); const ink = r.getBoundingClientRect();
      const lb = l.getBoundingClientRect(), above = prev.querySelector('.fg-row').getBoundingClientRect().bottom;
      const next = (w.querySelector('.fg-text') || w.querySelector('.fg-row')).getBoundingClientRect().top;
      const cell = prev.querySelector('.fg-cell:last-child').getBoundingClientRect(), photoBottom = cell.bottom - cell.height * 0.05;
      const wt = w.getBoundingClientRect().top, line = getComputedStyle(w, '::before'), cap = ink.top + (ink.height - 11 * 0.72) / 2;
      const first = getComputedStyle(prev, '::before').display;
      return {off: Math.abs((ink.left + ink.width / 2) - innerWidth / 2), lineShown: line.display !== 'none', lineColour: line.backgroundColor, lineOpacity: line.opacity,
              lineWidth: parseFloat(line.width), photosWidth: prev.querySelector('.fg-row').getBoundingClientRect().width,
              toLine: wt - photoBottom, fromLine: cap - (wt + parseFloat(line.height)), firstWeekLine: first}; }""")
    check("phone: the week and year are centred across the screen", cl["off"] <= 2, cl)
    check("phone: a faint grey hairline between weeks (the year's grey, half strength), none above the first week",
          cl["lineShown"] and cl["firstWeekLine"] == "none" and float(cl["lineOpacity"]) < 0.7, cl)
    check("phone: the line spans the photos, not the page edge to edge", cl["photosWidth"] * 0.94 < cl["lineWidth"] < cl["photosWidth"], cl)
    check("phone: as much space from the photos to the line as from the line to the next week's label", abs(cl["toLine"] - cl["fromLine"]) <= 1.5, cl)
    ph.screenshot(path=os.path.join(shots, "v5-phone-landing.png"))
    ph.mouse.wheel(0, 1500); ph.wait_for_timeout(500)
    ph.evaluate("() => scrollBy(0, -200)"); ph.wait_for_timeout(600)
    pb = ph.evaluate("""() => { const bar = document.getElementById('slimbar'), b = bar.getBoundingClientRect();
      const t = bar.querySelector('.slim-top').getBoundingClientRect(), ps = getComputedStyle(bar, '::before');
      return {shown: bar.classList.contains('show'), above: t.top - b.top, below: b.bottom - t.bottom,
              fade: -parseFloat(ps.bottom), mask: ps.webkitMaskImage || ps.maskImage}; }""")
    check("phone: the frosted bar is as solid under its words as above them", pb["shown"] and abs(pb["above"] - pb["below"]) <= 1, pb)
    check("phone: then feathers out over a long eased run below the bar", pb["fade"] >= 30 and pb["mask"].count("rgba") >= 3, pb)
    ph.screenshot(path=os.path.join(shots, "v5-phone-bar.png"))
    # the toolbar collapsing mid-scroll changes only the height: it must not pull the page back
    ph.evaluate("() => scrollTo(0, 2000)"); ph.wait_for_timeout(300)
    ph.set_viewport_size({"width": 390, "height": 900})
    ph.evaluate("() => scrollTo(0, 2600)")
    ph.wait_for_timeout(500)
    ty = ph.evaluate("() => pageYOffset")
    check("phone: the toolbar hiding mid-scroll does not yank the page back", abs(ty - 2600) <= 1, ty)
    ph.set_viewport_size({"width": 390, "height": 844}); ph.wait_for_timeout(300)
    ph.evaluate("() => scrollTo(0, 0)"); ph.wait_for_timeout(600)

    # ---------------- phone: the weekly blurb sits open in the grid ----------------
    bl = ph.evaluate("""() => { const t = document.querySelector('.fg-text[data-k="2024-5"]');
      const label = document.querySelector('.fg-label[data-k="2024-5"]').getBoundingClientRect();
      const row = document.querySelector('.fg-row[data-k]') || t.nextElementSibling;
      return {present: !!t, shown: t && getComputedStyle(t).display !== 'none',
              hasText: !!(t && t.innerText.trim()),
              afterLabel: t.getBoundingClientRect().top >= label.bottom - 1,
              beforeRow: t.getBoundingClientRect().bottom <= row.getBoundingClientRect().top + 1,
              role: t.getAttribute('role'), tabindex: t.getAttribute('tabindex')}; }""")
    check("phone: the week's writing is right there in the grid", bl["present"] and bl["shown"] and bl["hasText"], bl)
    check("phone: sitting between the week number and the photos", bl["afterLabel"] and bl["beforeRow"], bl)
    check("phone: reachable as a button, by keyboard too", bl["role"] == "button" and bl["tabindex"] == "0", bl)

    ph.locator('.fg-text[data-k="2024-5"]').tap()
    ph.wait_for_timeout(900)
    bo = ph.evaluate("""() => ({open: document.getElementById('postView').classList.contains('open'),
      hash: location.hash, top: Math.round(document.getElementById('postView').scrollTop),
      text: document.getElementById('postText').innerText.trim().length > 0})""")
    check("phone: tapping the blurb opens the full week too, from the top", bo["open"] and bo["hash"] == "#2024-w5" and bo["top"] == 0, bo)
    check("phone: with its own writing right there", bo["text"])
    ph.locator("#postBack").tap()
    ph.wait_for_timeout(1600)

    # a link inside the blurb is still just a link — tapping it must not swallow the tap into the post
    link = ph.locator('.fg-text[data-k="2023-21"] a').first
    link.scroll_into_view_if_needed(); ph.wait_for_timeout(300)
    popped = None
    try:
        with ph.context.expect_page(timeout=3000) as pop:
            link.tap()
        popped = pop.value
    except Exception:
        pass
    ph.wait_for_timeout(300)
    lp = ph.evaluate("() => document.getElementById('postView').classList.contains('open')")
    check("phone: except a link in the blurb, which opens for itself", bool(popped) and not lp, {"popup": bool(popped), "postOpen": lp})
    if popped: popped.close()
    ph.screenshot(path=os.path.join(shots, "v5-phone-blurb.png"))

    # ---------------- phone: swiping back from the left edge runs the flight home ----------------
    # Safari's own swipe-back slid a screenshot over the page, hiding the flight or starting it late.
    # The page cancels the touch that starts at the edge (iOS 13.4+) and runs the swipe itself.
    cdp = ph.context.new_cdp_session(ph)
    def touch(kind, x=None, y=None):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if kind == "touchEnd" else [{"x": x, "y": y}]})
    def drag(x0, y0, x1, y1, steps=12):
        touch("touchStart", x0, y0)
        for i in range(1, steps + 1):
            touch("touchMove", x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); ph.wait_for_timeout(16)
        touch("touchEnd")
    PV = """() => { const v = document.getElementById('postView');
      return {hash: location.hash, open: v.classList.contains('open'), fly: !!document.querySelector('.post-fly'),
              shift: v.style.transform, top: Math.round(v.scrollTop)}; }"""
    ph.evaluate("() => scrollTo(0, 0)"); ph.wait_for_timeout(300)
    ph.evaluate("() => document.addEventListener('touchstart', e => { window.__edgeHeld = e.defaultPrevented }, {passive: true})")
    ph.locator('.fg-cell img[data-k="2024-9"][data-n="5"]').tap(); ph.wait_for_timeout(1300)
    touch("touchStart", 6, 420)
    held = ph.evaluate("() => window.__edgeHeld")
    ph.wait_for_timeout(300)   # a slow, hesitant drag: not far and not a flick
    touch("touchMove", 90, 424); ph.wait_for_timeout(30)
    mid = ph.evaluate(PV)
    check("phone: a touch at the left edge of a week is kept from Safari's own swipe-back", held is True, held)
    check("phone: and the week follows the finger", mid["shift"] == "translateX(84px)", mid)
    sc = ph.evaluate("() => +getComputedStyle(document.getElementById('postScrim')).opacity")
    check("phone: while the blurred grid starts to show through behind it", 0.4 < sc < 0.95, sc)
    touch("touchEnd"); ph.wait_for_timeout(400)
    sb = ph.evaluate(PV)
    check("phone: a short swipe lets the week settle back", sb["open"] and sb["hash"] == "#2024-w9-i5" and sb["shift"] == "", sb)
    check("phone: covering the grid again", ph.evaluate("() => getComputedStyle(document.getElementById('postScrim')).opacity") == "1")
    drag(6, 650, 8, 350); ph.wait_for_timeout(150)
    vs = ph.evaluate(PV)
    check("phone: an up-and-down drag from the edge still scrolls the week", vs["top"] - sb["top"] >= 250 and vs["open"], {"before": sb["top"], "after": vs})
    drag(6, 420, 250, 430); ph.wait_for_timeout(120)
    gone = ph.evaluate(PV)
    # and a quick flick goes too, even a short one, as it does in Safari
    check("phone: a full swipe leaves the week, with the photo flying home", gone["hash"] == "" and gone["fly"], gone)
    check("phone: from where the finger let the week go", gone["shift"].startswith("translateX(2"), gone)
    ph.wait_for_timeout(1100)
    home = ph.evaluate(PV)
    check("phone: and lands, the week gone and nothing left behind", not home["open"] and not home["fly"] and home["shift"] == "", home)
    # photos still downloading are paused while you drag the week away, so none lands mid-gesture
    cdp.send("Network.enable")
    cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 300, "downloadThroughput": 150_000, "uploadThroughput": 50_000})
    ph.locator('.fg-cell img[data-k="2023-41"][data-n="2"]').tap(); ph.wait_for_timeout(700)
    HELD = "() => ({held: document.querySelectorAll('#postStack img[data-held]').length, loading: [...document.querySelectorAll('#postStack img')].filter(i => i.getAttribute('src') && !i.complete).length})"
    before = ph.evaluate(HELD)
    touch("touchStart", 6, 420); touch("touchMove", 30, 421); touch("touchMove", 60, 422); ph.wait_for_timeout(50)
    during = ph.evaluate(HELD)
    check("phone: dragging a week away pauses its photos still on their way in", before["loading"] > 3 and during["held"] >= 3, {"before": before, "during": during})
    ph.wait_for_timeout(300)   # hold still before letting go, so it is a short slow drag, never a flick
    touch("touchEnd"); ph.wait_for_timeout(400)
    after = ph.evaluate(HELD)
    check("phone: and settling back into the week resumes them", after["held"] == 0 and after["loading"] >= during["held"], after)
    drag(6, 420, 250, 430); ph.wait_for_timeout(60)
    left = ph.evaluate(HELD)
    check("phone: leaving drops the rest instead of drawing them under the flight", left["held"] >= 3, left)
    cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1})
    ph.wait_for_timeout(1300)
    ph.locator('.fg-cell img[data-k="2024-9"][data-n="5"]').tap(); ph.wait_for_timeout(1300)
    bb = ph.evaluate("() => { const r = document.getElementById('postBack').getBoundingClientRect(); return {l: r.left, y: (r.top + r.bottom) / 2}; }")
    touch("touchStart", 12, bb["y"]); touch("touchEnd"); ph.wait_for_timeout(1300)
    check("phone: tapping ← ARCHIVE, which sits in that edge strip, still works", not ph.evaluate(PV)["open"], bb)

    # ---------------- desktop: the dense one-line week has no room for the blurb ----------------
    dp = br.new_page(viewport={"width": 1440, "height": 900})
    dp.goto(B + PAGE, wait_until="load")
    dp.wait_for_timeout(400)
    dt = dp.evaluate("""() => { const t = document.querySelector('.fg-text[data-k="2024-5"]');
      return {present: !!t, hidden: t && getComputedStyle(t).display === 'none'}; }""")
    check("desktop: the blurb exists but stays out of the one-line week row", dt["present"] and dt["hidden"], dt)
    dp.close()

    # the very same gesture, and the very same flight
    pt = ph.locator('.fg-cell img[data-k="2024-5"][data-n="7"]')
    pt.scroll_into_view_if_needed(); ph.wait_for_timeout(400)
    pt.tap()
    ph.wait_for_timeout(140)
    check("phone: one tap starts the flight", ph.evaluate(FLY))
    ph.wait_for_timeout(1400)
    mp = ph.evaluate("""() => { const st = document.getElementById('postStack');
      const b = st.children[6].getBoundingClientRect();
      const ws = [...st.querySelectorAll('img')].map(i => Math.round(i.getBoundingClientRect().width));
      return {open: document.getElementById('postView').classList.contains('open'), hash: location.hash,
              off: Math.round((b.top + b.height / 2) - innerHeight / 2),
              widths: [...new Set(ws)], col: Math.round(st.clientWidth),
              scrim: document.getElementById('postScrim').classList.contains('fx')}; }""")
    check("phone: it opens at the photo that was tapped", mp["open"] and abs(mp["off"]) < 60, mp)
    check("phone: the same address as the desktop", mp["hash"] == "#2024-w5-i7", mp["hash"])
    check("phone: photos fill the column, all one width", len(mp["widths"]) == 1 and mp["widths"][0] == mp["col"], mp)
    check("phone: the same blur behind", mp["scrim"])
    ph.screenshot(path=os.path.join(shots, "v5-phone-post.png"))
    ph.locator("#postBack").tap()
    ph.wait_for_timeout(1600)
    phome = ph.evaluate("""() => { const t = document.querySelector('.fg-cell img[data-k="2024-5"][data-n="7"]');
      const b = t.getBoundingClientRect();
      return {open: document.getElementById('postView').classList.contains('open'),
              thumbShown: getComputedStyle(t).visibility === 'visible',
              onScreen: b.top >= -1 && b.bottom <= innerHeight + 1}; }""")
    check("phone: ARCHIVE flies it home to its thumbnail", not phome["open"] and phome["thumbShown"] and phome["onScreen"], phome)
    check("phone: no page errors", not perrs, perrs[:3])
    ph.close()

    # ---------------- zooming keeps your place ----------------
    # Browser zoom shrinks the CSS viewport and reflows; it does not scale the coordinate system. So the
    # honest way to simulate it is to resize the window, which drives the very resize path v5.js listens
    # on. (body.style.zoom would scale getBoundingClientRect but not scrollBy, a mismatch the real
    # gesture never produces.) 2x here crosses the 900px breakpoint into the 3-across layout, where a
    # week is four rows tall instead of one: the week you are on must survive even that.
    BASE_W, BASE_H = 1440, 800
    gp = br.new_page(viewport={"width": BASE_W, "height": BASE_H})
    gp.goto(B + PAGE, wait_until="load"); gp.wait_for_timeout(1500)
    gp.add_style_tag(content="*{overflow-anchor:none!important}")
    gp.evaluate("document.querySelectorAll('.fg-week')[9].scrollIntoView({block: 'center'})")
    gp.wait_for_timeout(600)
    # the same line v5.js anchors on (gridProbeY): nothing is pinned over the grid at any width
    ROW = """() => { const y = 12;
      const rows = [...document.querySelectorAll('.fg-week')];
      for (let i = 0; i < rows.length; i++) { const r = rows[i].getBoundingClientRect();
        if (r.height && r.bottom >= y) return {row: i, f: Math.round((y - r.top) / r.height * 100) / 100,
                                               wide: innerWidth >= 900,
                                               h: document.documentElement.scrollWidth > innerWidth + 1}; } }"""
    base = gp.evaluate(ROW); seen = []
    for z in (1.25, 1.5, 2, 1):
        gp.set_viewport_size({"width": round(BASE_W / z), "height": round(BASE_H / z)})
        gp.wait_for_timeout(600)
        seen.append((z, gp.evaluate(ROW)))
    check("zooming keeps the same week in view",
          all(r["row"] == base["row"] for z, r in seen), (base, seen))
    check("and lands on much the same part of it, while the layout holds",
          all(abs(r["f"] - base["f"]) < 0.15 for z, r in seen if r["wide"]), (base, seen))
    check("and never sideways-scrolls", not any(r["h"] for z, r in seen), seen)
    check("back at 100% it is exactly where it started",
          seen[-1][1]["row"] == base["row"] and abs(seen[-1][1]["f"] - base["f"]) < 0.08, (base, seen[-1]))
    gp.close()
    # Over an open week the theme fades the colours rather than crossfading a picture: Safari's picture of the
    # week kept the old text colour, which caught up a beat after the page (Shaka's recording, 2026-11-30).
    wt = br.new_page(viewport={"width": 1440, "height": 900})
    wt.goto(B + PAGE + "#2023-w2", wait_until="load"); wt.wait_for_timeout(1200)
    wt.evaluate("""() => { window.__vt = 0; const vt = document.startViewTransition.bind(document);
      document.startViewTransition = (cb) => { window.__vt++; return vt(cb); }; }""")
    wt.evaluate("""() => { window.__txt = []; const p = document.querySelector('#postText p'), h = document.getElementById('postHead'), t0 = performance.now();
      const f = () => { window.__txt.push([getComputedStyle(p).color, getComputedStyle(h).color, getComputedStyle(document.getElementById('postView')).backgroundColor]);
        if (performance.now() - t0 < 700) requestAnimationFrame(f); }; requestAnimationFrame(f);
      document.querySelector('#weekBar .theme-toggle').click(); }""")
    wt.wait_for_timeout(900)
    wf = wt.evaluate("() => ({vt: window.__vt, txt: window.__txt, fading: /fading/.test(document.documentElement.className)})")
    steps = lambda i: len({row[i] for row in wf["txt"]})
    check("over an open week the theme fades the week's colours instead of crossfading a picture", wf["vt"] == 0, wf["vt"])
    check("and the writing, the title and the page change together, gradually", steps(0) >= 4 and steps(1) >= 4 and steps(2) >= 4, [steps(0), steps(1), steps(2)])
    check("and the fade switches itself off afterwards", not wf["fading"])
    wt.close()
    br.close()

srv.terminate()
print(f"\n{sum(res)}/{len(res)} passed")
sys.exit(0 if all(res) else 1)
