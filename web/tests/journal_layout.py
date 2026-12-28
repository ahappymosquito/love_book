"""验证手账翻页、排版、详情回页、月历与滚轮，以及双人档案的果园背景、选角和动效。"""

import json
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3314"
SIZES = [(592, 900), (407, 885), (430, 932), (375, 667), (360, 640), (768, 1024), (1440, 900)]
LONG_QUOTE = "傍晚散步的时候，风吹落了树上的最后几片叶子。回家的路上，我们约好明天再走一次。"
EVENTS = [
    {
        "id": i,
        "pair_id": 1,
        "creator_id": 1,
        "title": "周末的散步" * (8 if i == 2 else 1),
        "description": "走到路灯亮起来。" * {2: 18, 3: 200}.get(i, 1) if i < 5 else None,
        "created_at": f"2026-11-{28 + i // 3:02}T{i:02}:00:00Z",
        "event_kind": "offline_meeting" if i == 2 else "memory",
        "visibility_mode": "public",
        "meeting_session_id": 1 if i == 2 else None,
        "meeting_session": {"id": 1, "title": "秋天的第一次散步"} if i == 2 else None,
        "image_count": 1 if i in (2, 4, 6) else 0,
        "preview_image": {"id": 7} if i in (2, 4, 6) else None,
        "submission_state": {"unlocked": True},
    }
    for i in range(1, 7)
]


def mock(route):
    url = route.request.url
    path = urlsplit(url).path.removeprefix("/api")
    if url.startswith(BASE + "/") and (path == "/us" or path.startswith(("/timeline", "/_next/", "/pets/"))):
        return route.continue_()
    data = {
        "/auth/me": {
            "user": {"id": 1, "display_name": "甲"},
            "counterpart": {"id": 2, "display_name": "乙"},
            "pair_id": 1,
            "love_started_on": "2025-11-01",
        },
        "/events": [*EVENTS, {**EVENTS[0], "id": 7, "created_at": "2026-10-31T09:00:00Z"}],
        "/events/3": {**EVENTS[2], "contents": {"comments": [], "images": [], "submission_state": {"unlocked": True}}},
        "/meeting-sessions": [],
        "/together/cards": {"mine": {}, "partner": {}, "lulu_user_id": 1},
        "/auth/anniversary": {"message": "一起走过秋天。", "days_together": 365},
        "/quotes/sample": {"items": [LONG_QUOTE]},
        "/cycles/dashboard": {"logs": [], "stats": {}},
    }
    if path not in data:
        return route.abort()
    return route.fulfill(content_type="application/json", body=json.dumps(data[path]))


def inspect_sheet(page):
    return page.evaluate("""() => {
      const root = document.documentElement;
      const pager = document.querySelector('.journal-pager').getBoundingClientRect();
      const nav = document.querySelector('nav').getBoundingClientRect();
      const entries = [...document.querySelectorAll('.book-day a[href^="/timeline/"]')];
      const clipped = entries.filter(a => {
        const r = a.getBoundingClientRect();
        const slot = a.closest('.journal-sheet-slot').getBoundingClientRect();
        return r.y < slot.y || r.bottom > slot.bottom ||
          [r.y+8, r.y+r.height/2, r.bottom-8].some(y =>
            !a.contains(document.elementFromPoint(r.x+r.width/2, y)));
      });
      return {
        overflow: [root.scrollWidth-root.clientWidth, root.scrollHeight-root.clientHeight],
        covered: Math.round(pager.bottom) > Math.round(nav.top),
        clipped: clipped.map(a => a.pathname),
        entries: entries.map(a => Number(a.pathname.split('/').pop())),
      };
    }""")


def check_reading_space(page):
    """有正文时按整行利用书页。卡片撑高却仍只显示三行也应失败。"""
    sizes = page.locator(".book-day .scrapbook-entry").evaluate_all("""cards => cards.map(card => {
      const slot = card.closest('.journal-sheet-slot').getBoundingClientRect();
      const copy = card.querySelector('p');
      const text = copy.getBoundingClientRect();
      const footer = card.querySelector('.pill').getBoundingClientRect();
      const line = parseFloat(getComputedStyle(copy).lineHeight);
      const photo = card.querySelector('figure')?.getBoundingClientRect();
      const frame = copy.parentElement.getBoundingClientRect();
      return {
        free: slot.bottom - card.getBoundingClientRect().bottom,
        lines: Math.round(Math.min(text.height, frame.bottom - text.top, footer.top - text.top) / line),
        more: card.innerText.includes('阅读全文'),
        photoBottom: photo ? photo.bottom - Math.min(frame.bottom, footer.top) : null,
        photoWidth: photo?.width,
        contentHeight: frame.height,
        footerBottom: footer.bottom - slot.bottom,
        id: Number(card.pathname.split('/').pop()),
      };
    })""")
    for size in sizes:
        assert -1 <= size["free"] <= 24 and size["footerBottom"] <= 1, size
        if size["photoBottom"] is not None:
            assert size["photoBottom"] <= 1, size
        if size["id"] == 3:
            assert size["more"], size
        if size["id"] in (4, 6) and size["contentHeight"] > 230:
            assert size["photoWidth"] > 120, size
        if size["id"] == 5:
            assert size["lines"] >= 1 and not size["more"], size
        if size["id"] in (2, 3) and page.viewport_size["height"] >= 880:
            assert size["lines"] > 3, size


def check_gestures(page):
    """先横移几像素再竖滑，最后用一次明确的横滑作对照。"""
    session = page.context.new_cdp_session(page)
    for points, expected in [
        ([(250, 390), (235, 392), (190, 440), (155, 560), (152, 610)], 1),
        ([(250, 395), (220, 395), (180, 400), (145, 405), (123, 409)], 2),
    ]:
        for index, (x, y) in enumerate(points):
            session.send("Input.dispatchTouchEvent", {
                "type": "touchMove" if index else "touchStart",
                "touchPoints": [{"x": x, "y": y}],
            })
            page.wait_for_timeout(40)
        session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        page.wait_for_timeout(300)
        assert f"第 {expected} /" in page.locator(".journal-pager").inner_text()
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(300)
    session.detach()


def check_touch_track(page):
    """Check the actual painted positions with the finger still down, then release or cancel."""
    page.emulate_media(reduced_motion="no-preference")
    # Framer Motion reads the reduced-motion preference when the component mounts.
    page.reload(wait_until="domcontentloaded", timeout=10000)
    page.locator(".journal-pager").wait_for()
    page.wait_for_timeout(650)
    session = page.context.new_cdp_session(page)
    stage = page.locator(".journal-book-stage")
    assert stage.evaluate("el => getComputedStyle(el).touchAction") == "pinch-zoom"
    assert page.evaluate("getComputedStyle(document.documentElement).overscrollBehaviorY") == "none"
    leaf = page.locator(".journal-leaf-single:not([aria-hidden=true])")
    origin = leaf.bounding_box()
    y = round(origin["y"] + origin["height"] * .55)

    def touch(kind, x=None, dy=0):
        session.send("Input.dispatchTouchEvent", {
            "type": "touch" + kind,
            "touchPoints": [] if x is None else [{"x": x, "y": y + dy}],
        })
        page.wait_for_timeout(70 if x is not None else 500)

    def drag(distance, expected_neighbor, grip=.55):
        nonlocal y
        y = round(origin["y"] + origin["height"] * grip)
        start = 310 if distance < 0 else 76
        touch("Start", start)
        touch("Move", start + distance // 2)
        touch("Move", start + distance)
        neighbor = page.locator(".journal-leaf-single[aria-hidden=true]")
        assert neighbor.locator(f'a[href="/timeline/{expected_neighbor}"]').count() >= 1
        turning, flat = (leaf, neighbor) if distance < 0 else (neighbor, leaf)
        assert abs(flat.bounding_box()["x"] - origin["x"]) < 2
        assert abs(flat.bounding_box()["width"] - origin["width"]) < 2
        assert abs(turning.bounding_box()["x"] - origin["x"]) < 2
        assert flat.evaluate("el => getComputedStyle(el).clipPath === 'none'")
        edge = turning.evaluate("""el => {
            const canvas = el.parentElement.querySelector('canvas');
            if (canvas.hidden || !canvas.width || !canvas.height) throw Error('Missing curl');
            const pixels = canvas.getContext('2d').getImageData(0, canvas.height / 2, canvas.width, 1).data;
            const alpha = pixels.filter((_, i) => i % 4 === 3);
            if (!alpha.some(a => a > 0) || !alpha.some(a => a === 0)) throw Error('Missing paper or shadow');
            const clip = getComputedStyle(el).clipPath;
            if (!clip.startsWith('polygon(')) throw Error(clip);
            return clip.slice(8, -1).split(',').slice(1, -1).map(s => parseFloat(s));
        }""")
        assert len(edge) > 5 and (edge[0] + edge[-1]) / 2 - edge[len(edge) // 2] > .5, edge
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        return edge

    def settled(event_id):
        state = inspect_sheet(page)
        assert state["entries"] == [event_id] and state["overflow"] == [0, 0], state
        assert abs(leaf.bounding_box()["x"] - origin["x"]) < 1
        assert page.evaluate("window.scrollY") == 0
        assert page.locator(".journal-curl:visible").count() == 0

    try:
        touch("Start", 200)
        touch("Move", 201, 90)
        assert abs(leaf.bounding_box()["y"] - origin["y"]) < 1
        touch("End")
        settled(1)
        drag(-18, 2)
        touch("End")
        settled(1)
        upper = drag(-130, 2, .15)
        touch("Cancel")
        settled(1)
        lower = drag(-130, 2, .85)
        assert upper[0] < upper[-1] and lower[0] > lower[-1]
        touch("Cancel")
        settled(1)
        drag(-160, 2)
        touch("End")
        settled(2)
        drag(135, 1)
        touch("End")
        settled(1)
        drag(136, 7)
        touch("End")
        settled(7)
        touch("Start", 76)
        touch("Move", 216)
        assert 0 < leaf.bounding_box()["x"] - origin["x"] < 40
        touch("End")
        settled(7)
        drag(-140, 1)
        touch("End")
        settled(1)
        # The swipe cooldown starts when the page settles.
        page.wait_for_timeout(280)
        for key, event_id in [("ArrowRight", 2), ("ArrowLeft", 1)]:
            page.keyboard.press(key)
            page.locator(".journal-curl:visible").first.wait_for(timeout=1000)
            page.wait_for_timeout(650)
            settled(event_id)
        print(page.viewport_size, "curved edges, paper back, cancel, rebound and month boundaries OK", flush=True)
    finally:
        session.detach()
        page.emulate_media(reduced_motion="reduce")
        page.reload(wait_until="domcontentloaded", timeout=10000)
        page.locator(".journal-pager").wait_for()
        page.wait_for_timeout(300)


def check_wheel(page):
    """PC 下滚翻到第 2、3 件，上滚翻回月历，触控板惯性不能连续跳页。"""
    page.mouse.move(200, 360)
    for delta in (120, 75, 30):
        page.mouse.wheel(0, delta)
    page.wait_for_timeout(350)
    assert inspect_sheet(page)["entries"] == [2, 3]
    assert page.locator(".book-calendar").count() == 0
    page.mouse.wheel(0, -120)
    page.wait_for_timeout(350)
    assert inspect_sheet(page)["entries"] == [1]
    assert page.locator(".book-calendar").is_visible()
    assert page.evaluate("window.scrollY") == 0
    page.locator(".page-toolbar [aria-haspopup=dialog]").click()
    page.locator(".book-month-popover").wait_for()
    page.mouse.wheel(0, 120)
    page.wait_for_timeout(300)
    assert inspect_sheet(page)["entries"] == [1]
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    page.mouse.wheel(0, -120)
    page.wait_for_timeout(350)
    assert inspect_sheet(page)["entries"] == [7]
    page.mouse.wheel(0, 120)
    page.wait_for_timeout(350)
    assert inspect_sheet(page)["entries"] == [1]


def check_return(page, entries):
    """点击同一条小事，分别测试浏览器后退和顶栏返回。"""
    for browser_back in (True, False):
        page.locator('.book-day a[href="/timeline/3"]').click()
        page.wait_for_url("**/timeline/3", timeout=6000)
        back = page.get_by_role("link", name="返回", exact=True)
        back.wait_for()
        if browser_back:
            page.go_back(wait_until="domcontentloaded", timeout=8000)
        else:
            back.click()
        page.locator(".journal-pager").wait_for()
        page.wait_for_timeout(350)
        state = inspect_sheet(page)
        assert state["entries"] == entries, (browser_back, state)
    print(page.viewport_size, "browser back and detail header return OK", flush=True)


def check(page):
    page.set_default_timeout(4000)
    page.route("**/*", mock)
    page.add_init_script("localStorage.setItem('pair-events-token','mock')")
    page.goto(BASE + "/timeline", wait_until="domcontentloaded", timeout=20000)
    pager = page.locator(".journal-pager")
    pager.wait_for()
    page.wait_for_timeout(300)
    assert inspect_sheet(page)["entries"] == [6]
    page.goto(BASE + "/timeline?month=2026-11", wait_until="domcontentloaded", timeout=20000)
    pager.wait_for()
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(300)
    viewport = page.viewport_size
    width = viewport["width"]
    if width >= 1024:
        check_wheel(page)
    elif width < 500:
        page.mouse.move(200, 360)
        page.mouse.wheel(20, 160)
        page.wait_for_timeout(300)
        assert inspect_sheet(page)["entries"] == [1]
    page.locator(".timeline-quote-button").click()
    page.locator(".timeline-quote-button .sr-only").filter(has_text=LONG_QUOTE).wait_for(state="attached")
    page.wait_for_timeout(300)
    expected = [[1], [2, 3], [4, 5], [6]] if width >= 1024 else [[i] for i in range(1, 7)]
    if width in (407, 430):
        check_gestures(page)
        check_touch_track(page)
    for index, entries in enumerate(expected):
        if index:
            pager.get_by_text("下一页").click()
            page.wait_for_timeout(300)  # 翻页冷却和离场动画
        state = inspect_sheet(page)
        assert state["overflow"] == [0, 0] and not state["covered"] and not state["clipped"], state
        assert state["entries"] == entries, state
        check_reading_space(page)
        if 3 in entries and width in (407, 430, 1440):
            check_return(page, entries)
        if index:
            assert page.locator(".book-calendar").count() == 0
        assert page.locator("article.journal-leaf").evaluate_all(
            'leaves => leaves.every(leaf => leaf.querySelectorAll(".book-day .scrapbook-entry").length <= 1)'
        )
    # 顶栏返回后地址为 /timeline，重新载入应打开最新记录；月历测试需明确指定月份。
    page.reload(wait_until="domcontentloaded", timeout=10000)
    pager.wait_for()
    if width in (407, 430, 1440):
        assert inspect_sheet(page)["entries"] == [6]
        page.goto(BASE + "/timeline?month=2026-11", wait_until="domcontentloaded", timeout=10000)
        pager.wait_for()
    page.wait_for_timeout(300)
    trigger = page.get_by_role("button", name="月历", exact=True)
    if trigger.is_visible():
        trigger.click()
    page.get_by_role("button", name="11 月 30 日", exact=False).click()
    page.wait_for_timeout(300)
    last = inspect_sheet(page)
    assert last["entries"] == [6] and not last["clipped"], last
    if width >= 1024:
        page.set_viewport_size({"width": 430, "height": 932})
        page.wait_for_timeout(350)
        assert inspect_sheet(page)["entries"] == [6]
        assert "第 6 / 6 页" in pager.inner_text()
    print(viewport, len(expected), "turn positions OK", flush=True)
    if width in (407, 430, 1440):
        page.set_viewport_size(viewport)
        check_profiles(page)


def check_profiles(page):
    page.goto(BASE + "/us", wait_until="domcontentloaded", timeout=10000)
    page.locator("#companion-name").filter(has_text="甲").wait_for()
    orchard = page.locator('img[src*="/orchard."]')
    orchard.evaluate("img => img.decode()")
    assert orchard.evaluate("""img => {
        const scene = document.querySelector('[role=radiogroup]').getBoundingClientRect();
        const box = img.getBoundingClientRect();
        const profile = document.querySelector('#companion-profile').getBoundingClientRect();
        return img.naturalWidth > 0 && img.currentSrc.endsWith('.webp')
            && getComputedStyle(img).objectFit === 'cover'
            && box.left <= scene.left && box.right >= scene.right && box.bottom >= scene.bottom - 1
            && (innerWidth >= 900 ? box.right >= profile.right : Math.abs(box.bottom - profile.top) < 1);
    }""")
    page.wait_for_function("Array.from(document.querySelectorAll('[data-pet] img')).every(i => i.complete && i.naturalWidth)")
    edit = page.get_by_role("button", name="编辑资料", exact=True)
    group = page.get_by_role("radiogroup")
    assert group.evaluate("el => !el.getAnimations({subtree:true}).length")
    for pet, asset, name in [("lulu", "lulu-front.", "甲"), ("lumei", "huapet-pair.", "乙")]:
        button = page.locator(f'[data-pet="{pet}"]')
        button.click()
        page.locator("#companion-name").filter(has_text=name).wait_for()
        assert button.get_attribute("aria-checked") == "true"
        assert edit.is_visible() == (pet == "lulu")
        source = button.locator("img").evaluate("img => img.currentSrc")
        assert asset in source and "/_next/image?" in source
        assert page.locator("#companion-profile img:visible").evaluate("img => img.currentSrc") == source
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    page.emulate_media(reduced_motion="no-preference")
    page.locator('[data-pet="lumei"]').press("ArrowLeft")
    page.locator('#companion-name').filter(has_text="甲").wait_for()
    assert page.locator('[data-pet="lulu"]:focus[aria-checked=true]').count() == 1
    assert group.evaluate("el => el.getAnimations({subtree:true}).some(a => a.effect.getTiming().iterations === Infinity)")
    page.emulate_media(reduced_motion="reduce")
    print(page.viewport_size, "optimized portraits, role selection and reduced motion OK", flush=True)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, timeout=8000)
        for width, height in SIZES:
            print("checking", width, height, flush=True)
            page = browser.new_page(
                viewport={"width": width, "height": height},
                device_scale_factor=3 if width < 500 else 1,
                is_mobile=width < 500,
                has_touch=width < 500,
                reduced_motion="reduce",
            )
            try:
                check(page)
            finally:
                page.close()
        browser.close()
