"""Let WebKit's media process issue real range requests to the local test Worker."""

from contextlib import contextmanager
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit


@contextmanager
def media_origin(base, host):
    """Use a loopback socket since native media can bypass Playwright's route handler."""
    target = urlsplit(base)
    if target.scheme != "http" or target.hostname != "127.0.0.1" or not target.port:
        raise ValueError("Studio tests require a local Worker")

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def forward(self):
            if (self.headers.get("Host") != address or not self.path.startswith("/")
                    or self.path.startswith("//") or self.headers.get("Origin", origin) != origin):
                return self.send_error(403)
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 <= length <= 6 * 1024 * 1024 or self.headers.get("Transfer-Encoding"):
                return self.send_error(413)
            headers = {k: v for k, v in self.headers.items()
                       if k.lower() in ("range", "content-type", "cookie", "if-match", "user-agent", "accept")}
            headers.update({"Host": "mc.nwebnotfound.dev", "x-nnf-test-host": host, "Accept-Encoding": "identity"})
            if self.headers.get("Origin"):
                headers["Origin"] = "https://" + host
            worker = HTTPConnection("127.0.0.1", target.port, timeout=25)
            try:
                worker.request(self.command, self.path, body=self.rfile.read(length) if length else None, headers=headers)
                res = worker.getresponse()
                if 300 <= res.status < 400:
                    return self.send_error(401)
                data = res.read()
                self.send_response(res.status)
                for key, value in res.getheaders():
                    if key.lower() not in ("connection", "content-encoding", "content-length", "transfer-encoding", "set-cookie"):
                        self.send_header(key, value)
                self.send_header("Content-Length", res.getheader("Content-Length", "0") if self.command == "HEAD" else str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                # Native playback cancels some ranges on seek, pause and withdrawal.
                pass
            finally:
                worker.close()

        do_GET = do_POST = do_PUT = do_HEAD = do_DELETE = forward

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        address = f"127.0.0.1:{server.server_port}"
        origin = "http://" + address
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield origin
        finally:
            server.shutdown()
            thread.join()
