"""Close routed test contexts only after their callbacks have finished."""


def close_routed_context(context):
    # Context.unroute_all does not remove handlers registered with Page.route.
    # Drain them while Route.fetch's APIRequestContext is still alive. Waiting
    # also keeps real callback errors visible instead of swallowing them.
    for page in context.pages:
        page.unroute_all(behavior="wait")
    context.unroute_all(behavior="wait")
    context.close()


if __name__ == "__main__":
    import os
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from threading import Event, Thread
    from playwright.sync_api import sync_playwright

    started, release = Event(), Event()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/api/mc-status":
                started.set()
                if not release.wait(10):
                    raise TimeoutError("test did not release the status response")
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            chrome = "/usr/bin/google-chrome"
            browser = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
            context = browser.new_context()
            page = context.new_page()
            finished = []

            def route(request):
                response = request.fetch()
                request.fulfill(response=response)
                finished.append(True)

            page.route("**/api/mc-status", route)
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.evaluate("void fetch('/api/mc-status')")
            # Pump Playwright until Route.fetch is suspended on the server.
            while not started.is_set():
                page.wait_for_timeout(10)
            assert not finished, "regression needs a callback in flight"
            # Release from another thread only after teardown has started.
            def respond():
                Event().wait(0.2)
                release.set()
            responder = Thread(target=respond)
            responder.start()
            close_routed_context(context)
            assert finished == [True], "context closed before page route drained"
            following = browser.new_context()
            following.new_page().goto(f"http://127.0.0.1:{server.server_port}/")
            following.close()
            browser.close()
            responder.join()
            print("browser route teardown: delayed status callback drained; next context works")
    finally:
        release.set()
        server.shutdown()
        server.server_close()
        thread.join()
