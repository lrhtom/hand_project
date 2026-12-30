"""Run against the separate hand_studio_test schema only."""

import json
import os
import re
import secrets
import sys
import threading
import time
from pathlib import Path

import uvicorn
from playwright.sync_api import sync_playwright

REPORTS = Path(os.getenv("LOCALAPPDATA", Path.home())) / "HandStudio2027" / "quality"


def capture(page, directory, path, overflows):
    """Screenshots use only the isolated test account and never show passwords."""
    width = page.viewport_size["width"]
    device = "mobile" if width <= 800 else "desktop"
    name = f"{device}-{path}"
    page.evaluate("() => document.fonts.ready.then(() => true)")
    page.screenshot(
        path=directory / (name + ".png"),
        animations="disabled",
        mask=[page.locator("input[type=password]:visible")],
        mask_color="#dce7ee",
    )
    extra = page.evaluate("""() => Math.max(...[
        document.documentElement, document.querySelector('#app-content'),
        document.querySelector('.student-bar')
    ].filter(Boolean).map(e => e.scrollWidth - e.clientWidth))""")
    if extra > 1:
        overflows.append((name, extra))


def verify_video(page):
    """Use Chromium to decode the actual downloaded file and track the caption bar."""
    page.locator(".sentence-form textarea").fill("Hello thanks")
    with page.expect_download(timeout=180000) as event:
        page.locator(".export-video").click(timeout=35000)
    video = event.value
    assert video.failure() is None
    page.evaluate("""() => {
        const file=document.createElement('input');
        file.type='file';file.id='decode-test';document.body.appendChild(file);
    }""")
    source = page.locator("#decode-test")
    source.set_input_files(str(video.path()))
    result = source.evaluate("""async input => {
        const video=document.createElement('video');
        const wait = name => new Promise((resolve,reject) => {
            video.addEventListener(name,resolve,{once:true});
            video.onerror=()=>reject(new Error('decode failed'));
            setTimeout(()=>reject(new Error('decode timeout')),10000);
        });
        const ready=wait('loadeddata');
        video.src=URL.createObjectURL(input.files[0]);
        await ready;
        const canvas=document.createElement('canvas');
        canvas.width=video.videoWidth;canvas.height=video.videoHeight;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        const positions=[];
        const frames=new Set();
        for(let i=1;i<15;i++){
            const pending=wait('seeked');
            video.currentTime=video.duration*i/15;
            await pending;
            ctx.drawImage(video,0,0);
            const strip=ctx.getImageData(0,710,720,190).data;
            let count=0,x=0;
            for(let j=0;j<strip.length;j+=4){
                if(strip[j]<175 && strip[j+1]>210 && strip[j+2]>155){
                    x+=(j/4)%720;count++;
                }
            }
            if(count>400)positions.push(Math.round(x/count));
            frames.add(canvas.toDataURL('image/jpeg',0.3).length);
        }
        URL.revokeObjectURL(video.src);
        return [canvas.width,canvas.height,positions,frames.size];
    }""")
    print("Video", video.suggested_filename, result, flush=True)
    w, h, x, frames = result
    assert (w, h) == (720, 900) and frames > 3 and len(x) > 3 and x[-1] > x[0] + 35


def check(account=None):
    os.environ["HAND_TEST_DATABASE"] = "1"
    from unittest.mock import patch

    from hand_entry import app

    port = 18729 if account else 18727
    directory = REPORTS / ("loop" if account else "full")
    directory.mkdir(parents=True, exist_ok=True)
    overflows = []

    import httpx

    async def simulate(client, url, headers, json):
        assert headers["Authorization"] == "Bearer mock-key-test"
        msg = {"content": "Mock reply"}
        if json["messages"][-1]["role"] != "tool":
            msg = {
                "tool_calls": [
                    {
                        "id": "test",
                        "type": "function",
                        "function": {
                            "name": "practice_scene",
                            "arguments": '{"scene":"help"}',
                        },
                    }
                ]
            }
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": msg}]},
        )

    mock = patch.object(httpx.AsyncClient, "post", simulate)
    mock.start()
    base = f"http://127.0.0.1:{port}"
    host = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    )
    worker = threading.Thread(target=host.run, daemon=True)
    worker.start()
    for _ in range(100):
        if host.started:
            break
        time.sleep(0.1)
    assert host.started
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True, args=["--enable-unsafe-swiftshader"]
            )
            page = browser.new_page(viewport={"width": 1280, "height": 812})
            page.set_default_timeout(15000)
            errors = []
            outbound = []

            def reject_external(route):
                outbound.append(route.request.url.split("?")[0])
                route.abort()

            page.route(
                re.compile(rf"^https?://(?!127\.0\.0\.1:{port}/)"), reject_external
            )
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on(
                "response",
                lambda response: (
                    errors.append((response.status, response.url))
                    if response.status >= 400
                    and not (
                        response.url.endswith("/auth/refresh")
                        and response.status == 401
                    )
                    else None
                ),
            )
            name, password = account or (
                "web_" + secrets.token_hex(4),
                secrets.token_hex(4),
            )
            assert page.request.get(base + "/api/ready").ok
            page.goto(base)
            page.locator(".guest button").first.click()
            page.get_by_text("Show answer", exact=True).click()
            page.locator(".guest strong").filter(has_text="Hello").wait_for()
            capture(page, directory, "home", overflows)
            page.goto(base + "/sign")
            assert (
                page.locator("input[autocomplete=new-password]").get_attribute(
                    "minlength"
                )
                == "8"
            )
            if account:
                page.goto(base + "/login")
            for path in ["/"] if account else ["/login", "/"]:
                page.locator("input[autocomplete=username]").fill(name)
                page.locator("input[type=password]").fill(password)
                page.locator("button[type=submit]").click()
                page.wait_for_url(base + path)
            page.locator("#app-sidebar").get_by_text("Today’s review").click()
            page.locator(".insights summary").first.wait_for()
            show = page.get_by_text("Show answer", exact=True)
            if not account or show.is_visible():
                show.click()
                page.locator(".ratings button").nth(2).click()
                page.locator(".review [aria-live=polite]").wait_for()
            page.locator("details summary").filter(
                has_text="Review history"
                if page.locator("html").get_attribute("lang") == "en"
                else "复习记录"
            ).wait_for()
            page.locator(".insights summary").first.click()
            assert page.locator(".week li").count() == 7
            page.locator(".insights summary").last.click()
            page.locator(".words input").first.check()
            page.locator(".insights h3").last.wait_for()
            page.locator(".student-bar").get_by_text("中文").click()
            page.reload()
            page.locator("details summary").filter(
                has_text="Review history"
                if page.locator("html").get_attribute("lang") == "en"
                else "复习记录"
            ).wait_for()
            assert page.locator("html").get_attribute("lang") == "zh-CN"
            capture(page, directory, "review", overflows)
            for path in [
                "learn",
                "quiz",
                "daily_5",
                "marathon",
                "quiz_endless",
                "trans",
                "al_trans",
                "gesture_quiz",
                "ai_sparring",
                "duel",
                "ranking",
                "community",
                "shop",
                "profile",
                "about",
                "privacy",
                "missing",
            ]:
                page.goto(base + "/" + path, wait_until="domcontentloaded")
                page.locator("#app-content > *").first.wait_for()
                page.locator(".student-bar a[href='/profile']").wait_for()
                if not account:
                    page.wait_for_timeout(300)
                assert page.url.endswith("/" + path)
                if path == "learn":
                    page.locator(".lesson-card button").first.wait_for()
                capture(page, directory, path, overflows)
                page.set_viewport_size({"width": 375, "height": 800})
                page.locator(".student-bar button").first.wait_for()
                if not account:
                    page.wait_for_timeout(200)
                capture(page, directory, path, overflows)
                if path == "learn":
                    username = page.locator(".student-bar a[href='/profile']")
                    assert username.get_attribute("title") == name
                    page.locator(".lesson-card button").first.click()
                    page.locator(".viewer-sign").first.wait_for()
                    page.locator(".student-bar button").first.click()
                    page.locator("#app-sidebar").get_by_text("社区", exact=True).click()
                    page.wait_for_url(base + "/community")
                    page.go_back()
                    page.wait_for_url(base + "/learn")
                page.set_viewport_size({"width": 1280, "height": 812})
                if path == "trans" and os.getenv("HAND_CHECK_VIDEO") == "1":
                    verify_video(page)
                if path == "gesture_quiz":
                    page.evaluate("""() => {
                      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{
                        value:async()=>{throw new DOMException('denied','NotAllowedError')}
                      })
                    }""")
                    page.locator(".camera-controls button").first.click()
                    page.locator(".camera-controls .alert-error").wait_for()
                if path == "profile":
                    assert (
                        page.locator("input[autocomplete=new-password]").get_attribute(
                            "minlength"
                        )
                        == "8"
                    )
                if path == "ai_sparring":
                    assert (
                        page.locator(".config-grid select").first.input_value()
                        == "offline"
                    )
                    page.locator(".scenarios button").nth(1).click()
                    page.locator(".transcript-box textarea").fill("please help")
                    page.locator(".transcript-actions button").last.click()
                    page.locator(".chat-list").get_by_text(
                        "Yes. I can help.", exact=False
                    ).wait_for()
                    assert not outbound
                    page.locator(".config-grid select").first.select_option("openai")
                    page.locator(".config-grid input[type=password]").fill(
                        "mock-key-test"
                    )
                    page.locator(".transcript-box textarea").fill("hello")
                    page.once("dialog", lambda dialog: dialog.accept())
                    page.locator(".transcript-actions button").last.click()
                    page.locator(".chat-list").get_by_text(
                        "Mock reply", exact=False
                    ).wait_for(timeout=35000)
                    assert page.locator(".run-status small").count() == 1
                print(path, page.title(), flush=True)
            page.set_viewport_size({"width": 375, "height": 800})
            page.goto(base + "/")
            # The shell mounts before the router finishes rotating the session cookie.
            # Wait for the signed-in home before navigating away.
            page.locator(".student-bar a[href='/profile']").wait_for()
            page.locator("#app-content .stats").wait_for()
            capture(page, directory, "home", overflows)
            page.goto(base + "/review")
            page.locator("details summary").filter(
                has_text="Review history"
                if page.locator("html").get_attribute("lang") == "en"
                else "复习记录"
            ).wait_for()
            capture(page, directory, "review", overflows)
            print("Overflows", overflows, flush=True)
            print("Mobile width", page.locator("html").evaluate("e => e.scrollWidth"))
            assert page.locator("html").evaluate("e => e.scrollWidth <= 375")
            assert not outbound, outbound
            browser.close()
            assert not errors, errors[:8]
            assert not overflows, overflows
    finally:
        print("Browser issues", errors[:8] if "errors" in locals() else [])
        mock.stop()
        host.should_exit = True
        worker.join(timeout=5)


if __name__ == "__main__":
    check(json.load(sys.stdin) if "--reuse" in sys.argv else None)
