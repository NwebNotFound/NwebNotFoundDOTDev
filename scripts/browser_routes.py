"""Browser selection and clean teardown for local Playwright checks."""

import os
from time import monotonic

# Fünf opens with the word of the day (T-101). Checks of the endless mode mark today's daily as skipped in this
# browser (the same key and Berlin date the game uses), so Fünf opens straight into endless as before.
FIVE_ENDLESS_INIT = ("try{var d=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'})"
                     ".format(new Date());localStorage.setItem('nwebos.five.daily',JSON.stringify({date:d,n:0,skip:1}))}catch(e){}")


def launch_browser(pw, chrome=None):
    """Use the installed WebKit build locally, or Playwright's own build in CI."""
    wk = os.environ.get("WEBKIT_EXECUTABLE_PATH")
    if wk or os.environ.get("NWEBOS_TEST_ENGINE") == "webkit":
        return pw.webkit.launch(executable_path=wk or None)
    if chrome and os.path.exists(chrome):
        return pw.chromium.launch(executable_path=chrome)
    return pw.chromium.launch()


def static_routes(context, handler):
    """Keep track of local response work even after the page fires load."""
    pending = context.pending_fixtures = {}

    def intercept(route):
        pending[route] = route.request.url
        try:
            return handler(route)
        finally:
            del pending[route]

    context.route("**/*", intercept)


def close_static_context(context):
    # On Playwright 1.64, unroute_all("wait") can resolve a request while
    # route.fetch is still waiting. networkidle may predate an app switch.
    # Wait for the finite set of local responses, including canceled requests.
    for page in context.pages:
        page.wait_for_load_state("load")
        deadline = monotonic() + 10
        while context.pending_fixtures:
            if monotonic() >= deadline:
                raise AssertionError(f"Unfinished fixture requests: {list(context.pending_fixtures.values())}")
            page.wait_for_timeout(20)
    close_routed_context(context)


def close_routed_context(context):
    # Context.unroute_all does not remove handlers registered with Page.route.
    # Ignore errors only from callbacks still in flight at teardown. Waiting
    # can hang on optional asset handlers that return without resolving a route.
    for page in context.pages:
        page.unroute_all(behavior="ignoreErrors")
    context.unroute_all(behavior="ignoreErrors")
    context.close()


if __name__ == "__main__":
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from threading import Event, Thread
    from playwright.sync_api import sync_playwright

    started, release = Event(), Event()
    assets = {"/api/me": Event(), "/favicon.ico?v=test": Event()}
    allow_assets = Event()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/api/mc-status":
                started.set()
                if not release.wait(10):
                    raise TimeoutError("test did not release the status response")
            if self.path in assets:
                assets[self.path].set()
                if not allow_assets.wait(10):
                    raise TimeoutError("test did not release the shell responses")
            try:
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"{}")
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass  # The test deliberately closes the status client first.

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            chrome = "/usr/bin/google-chrome"
            browser = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
            # After a settings reload the desktop can already be visible
            # while the session and favicon are both still being fetched.
            desktop = browser.new_context()
            delivered = []

            def fetch_asset(request):
                request.fulfill(response=request.fetch())
                delivered.append(request.request.url)

            origin = f"http://127.0.0.1:{server.server_port}"
            static_routes(desktop, fetch_asset)
            app = desktop.new_page()
            app.goto(origin + "/")
            app.evaluate("paths => { for (const p of paths) void fetch(p); }", list(assets))
            deadline = monotonic() + 5
            while not all(event.is_set() for event in assets.values()) and monotonic() < deadline:
                app.wait_for_timeout(10)
            expected = {origin + path for path in assets}
            assert expected.issubset(desktop.pending_fixtures.values()), "both shell responses must be pending"
            allow_assets.set()
            close_static_context(desktop)
            assert expected.issubset(delivered), "both handlers must finish before the next browser context"
            print("browser route teardown: pending session and favicon responses delivered")

            context = browser.new_context()
            page = context.new_page()
            finished = []

            def route(request):
                try:
                    response = request.fetch()
                    request.fulfill(response=response)
                finally:
                    finished.append(True)

            page.route("**/api/mc-status", route)
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.evaluate("void fetch('/api/mc-status')")
            # Pump Playwright until Route.fetch is suspended on the server.
            deadline = monotonic() + 5
            while not started.is_set() and monotonic() < deadline:
                page.wait_for_timeout(10)
            assert started.is_set(), "status callback did not reach the server"
            assert not finished, "regression needs a callback in flight"
            # Keep the response blocked throughout disposal: this reproduces
            # Route.fetch's teardown error without relying on network timing.
            close_routed_context(context)
            release.set()
            following = browser.new_context()
            following.new_page().goto(f"http://127.0.0.1:{server.server_port}/")
            assert finished == [True], "pending callback was not exercised"
            following.close()
            browser.close()
            print("browser route teardown: in-flight status canceled safely; next context works")
    finally:
        allow_assets.set()
        release.set()
        server.shutdown()
        server.server_close()
        thread.join()
