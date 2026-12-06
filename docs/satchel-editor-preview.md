# Satchel editor preview

Run `node scripts/satchel-editor-preview.mjs` and open `http://127.0.0.1:8796`. The editor uses a synthetic Miner's Delight draft and catalog. The overview, pool, preview and local history follow the approved v2 layout A. On small screens the picker opens above the pool. Reordering controls change display order. Tier suggestions for vanilla entries choose the lowest matching band, and published fixture items retain their version's rarity.

Drafts and up to 20 save entries stay in this browser profile. Open the same address after restarting to reopen them. If port 8796 is busy, stop the other preview before starting it again. The preview does not load or send player or Discord data. Its asset and fixture routes belong to the loopback script. The deployed Worker does not import it, and its files sit outside the public asset directory. Item textures are from the approved design fixture (Minecraft assets © Mojang AB / Microsoft).

The balancing display uses the fixture's base, enchantment and ability components, quantity, and the spec's rarity multipliers. This fixture has a single theme and uses the approved Berlin reset boundary. The local date checks cover the draft's one interval. Cross-version/theme overlap and the authoritative release check still belong to the plugin.

Publishing, server test pulls, and the separate item editor require follow-up work. Live editing needs versioned catalog and group reads, the verified Discord admin role, Origin/CSRF and Turnstile checks, the bounded Creepy proposal queue, and plugin validation, conflict detection, audit, warning approval, and immutable publish. The production flag and release gates stay closed until that chain is reviewed.

Run `node --test scripts/satchel-editor-test.mjs` for arithmetic and validation. Run `node scripts/satchel-editor-preview.mjs --check` with Python Playwright and Chromium installed for the editor and restart checks. The restart check uses port 8796 briefly. Set `SATCHEL_SCREENS_DIR` to capture the overview and pool for both widths.
