"""Replace the third-party status, skin and avatar providers in browser layout tests."""

import struct
import zlib
from urllib.parse import urlsplit

from browser_routes import static_routes


def skin_png():
    # 64x64 RGBA skin, opaque in every pixel so all body parts render.
    row = b"\x00" + bytes((40 + x * 3, 90, 160 - x * 2, 255)[i] for x in range(64) for i in range(4))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 64, 64, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(row * 64)) + chunk(b"IEND", b""))


SKIN = skin_png()


def provider_fixture(route, path, skins=None):
    """Provide deterministic third-party data without querying outside services."""
    if path == "/api/mc-status":
        route.fulfill(json={"online": False, "players": {"online": 0, "max": 0},
                            "checked_at": "2026-12-13T19:12:34Z"})
    elif path.startswith(("/mc-head/", "/mc-skin/")):
        if skins is not None and path.startswith("/mc-skin/"):
            skins.append(path)
        route.fulfill(content_type="image/png", body=SKIN)
    else:
        return False
    return True


def local_mc_routes(context, base, *hosts, skins=None):
    """Keep the actual pages, bundles and leaderboard data on the test Worker."""
    if urlsplit(base).hostname not in ("127.0.0.1", "localhost"):
        raise ValueError("Block Edition tests require a local Worker")

    def intercept(route):
        url = urlsplit(route.request.url)
        if url.netloc not in hosts:
            return route.abort()
        # Real status can send two external queries on each navigation. The
        # home screen's individual state checks override this at page level.
        if provider_fixture(route, url.path, skins):
            return
        headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        headers.update({"host": url.netloc, "x-nnf-test-host": url.netloc})
        path = url.path + ("?" + url.query if url.query else "")
        route.fulfill(response=route.fetch(url=base + path, headers=headers, max_redirects=0))

    static_routes(context, intercept)
