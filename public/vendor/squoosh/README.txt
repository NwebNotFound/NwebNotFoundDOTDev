Image encoders for the Gallery administration (T-99). Loaded only by the owner's upload queue, inside a Web Worker
(public/design/gallery-encode-worker.js); no public page loads them, nothing runs on the server.

Copied unchanged from npm (single-thread builds; the multi-thread ones need cross-origin isolation the site does not
set). Installed in a scratch folder with `npm install @jsquash/avif@2.1.1 @jsquash/webp@1.5.0 @jsquash/oxipng@2.3.0`:

  file                      from                                                   licence
  avif_enc.js / .wasm       @jsquash/avif 2.1.1  codec/enc/ (libavif 1.0.1 + libaom) BSD-2 (LICENSE-libavif-libaom-BSD-2.txt), glue Apache-2.0
  webp_enc.js / .wasm       @jsquash/webp 1.5.0  codec/enc/ (libwebp)                BSD-3 (LICENSE-libwebp-BSD-3.txt), glue Apache-2.0
  squoosh_oxipng.js / _bg.wasm  @jsquash/oxipng 2.3.0 codec/pkg/ (oxipng)          MIT (LICENSE-oxipng-MIT.txt), glue Apache-2.0
  jSquash / Squoosh glue    https://github.com/jamsinclair/jSquash                    Apache-2.0 (LICENSE-jsquash-Apache-2.0.txt)
  Emscripten runtime        in avif_enc.* and webp_enc.*                             MIT / NCSA (LICENSE-emscripten-MIT-NCSA.txt)

More notices:
  LICENSE-libavif-1.0.1-upstream.txt  libavif's full LICENSE at v1.0.1, with the third-party sections of its source tree
  PATENTS-libaom-AOM-1.0.txt          Alliance for Open Media Patent License 1.0 (libaom)
  PATENTS-libwebp.txt                 the WebM project's additional patent grant (libwebp)
  LICENSE-oxipng-crates.txt           the Rust crates linked into squoosh_oxipng_bg.wasm and their licences

SHA-256
  d9f2a95164362af48558d176e619becfd49dd97b50b86c679b47100860522b3d  avif_enc.wasm
  c6805e62cae5c1b9870fcc0448437da9e4edfc58c3da264af52361281082c63c  avif_enc.js
  b6085bb6702f144e9dc6016d58d230b34a84976bf0d080b7390b4b4b137d6ab7  webp_enc.wasm
  5fd62301662e37785aec38e38807926f72933d4c8b919018a43faf1b1ca760f6  webp_enc.js
  5ea3e53c0b4fc1b4e8d1511d35b89329d9376bec75a9c4d3c054774487e5f9a3  squoosh_oxipng_bg.wasm
  ac29a688c0311c09a809e33d06c9702e84c9242169f81a04589d69a8ad6a782b  squoosh_oxipng.js

The hashes are of the files as stored; .gitattributes marks this folder -text, so checkouts with core.autocrlf keep
the bytes (and the hashes) unchanged.

Each JS file finds its .wasm next to itself (import.meta.url). WebP here cannot write animations, so animated GIFs stay
GIFs. To update: install the new versions in a scratch folder, copy the same files, update this table and the hashes.
