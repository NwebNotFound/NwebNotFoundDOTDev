#!/usr/bin/env bash
# Prüft, ob die D1-Datenbank alle Tabellen/Spalten hat, die der Worker-Code braucht (Stand bis
# migrations/0015). Jede Zeile ist ein SELECT … LIMIT 0: eine fehlende Tabelle oder Spalte ergibt
# "no such table/column" und damit einen Fehler, ohne Daten zu lesen oder zu ändern.
#
# Warum kein `wrangler d1 migrations apply`: die Migrationen wurden bisher von Hand mit
# `d1 execute --file` eingespielt, die Tabelle d1_migrations kennt sie also nicht. `migrations apply`
# würde alle erneut ausführen – inklusive des veralteten 0001 und des Tabellen-Umbaus 0006 (DROP +
# Neuanlage von mc_shop_orders_pending), und an den ALTER TABLE … ADD COLUMN (0008, 0014, 0015)
# scheitern. Neue Migrationen bitte weiterhin von Hand einspielen und hier eine Prüfzeile ergänzen.
#
# Aufruf: scripts/schema-check.sh --remote   (oder --local [--persist-to DIR] für Tests)
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${D1_DB:-DB}"
CHECK="SELECT 1 FROM mc_meta LIMIT 0;
SELECT category FROM feedback LIMIT 0;
SELECT course FROM mc_parkour LIMIT 0;
SELECT type, listing_id FROM mc_shop_orders_pending LIMIT 0;
SELECT order_id FROM mc_order_hidden LIMIT 0;
SELECT course_name, course_icon FROM mc_parkour_courses LIMIT 0;
SELECT ts FROM mc_price_ticks LIMIT 0;
SELECT day FROM mc_economy_daily LIMIT 0;
SELECT rank FROM mc_player_ranks LIMIT 0;
SELECT wins FROM mc_pvp_stats LIMIT 0;
SELECT ip_hash FROM mc_bids_pending LIMIT 0;
SELECT ip_hash FROM mc_shop_orders_pending LIMIT 0;
SELECT ip_hash, world_type, settings FROM mc_vip_commands LIMIT 0;
SELECT expires_at FROM sessions LIMIT 0;
SELECT discord_id, lang, theme, sound, boot, reduced_motion FROM user_prefs LIMIT 0;
SELECT post_id, cover_key, alt, width, height, jpeg FROM blog_covers LIMIT 0;
SELECT id, key, post_id, item_id, alt, width, height, jpeg, created_at FROM content_images LIMIT 0;
SELECT id, kind, item_id, lang, title, body, saved_at FROM text_versions LIMIT 0;
SELECT slug, title_de, title_en, desc_de, desc_en, sort, hidden, created_at FROM gallery_collections LIMIT 0;
SELECT key, mime, width, height, bytes, created_at FROM gallery_images LIMIT 0;
SELECT id, collection, slug, title_de, title_en, desc_de, desc_en, created_on, artist, provenance_de, provenance_en, tags, links, kind, width, height, status, publish_at, sort, featured, wallpaper_ok, download_ok, thumb_key, display_key, original_key, medium_key, fallback_key, encoding, created_at, updated_at, deleted_at, source_bytes, announce FROM gallery_artworks LIMIT 0;
SELECT discord_id, game, variant, played, won, best, streak, best_streak, dist FROM game_stats LIMIT 0;
SELECT discord_id, badge, earned_at FROM user_badges LIMIT 0;
SELECT key, lang, json, version FROM site_blocks LIMIT 0;
SELECT id, sort, status, progress, href, icon, title_de, title_en, text_de, text_en, version, published FROM projects LIMIT 0;
SELECT id, day, area, title_de, title_en, text_de, text_en, status, sort, version FROM changelog LIMIT 0;
SELECT hidden, reported, parent_id FROM entries LIMIT 0;
SELECT entry_id, discord_id, created_at FROM entry_hearts LIMIT 0;
SELECT about FROM entries LIMIT 0;
SELECT post_id, discord_id, created_at FROM post_hearts LIMIT 0;
SELECT discord_id, ns, json, rev, updated_at FROM user_sync LIMIT 0;
SELECT discord_id, day, lang, guesses, solved, done, updated_at FROM five_daily LIMIT 0;
SELECT discord_id, current, best, last_day, lang, remind, reminded_day, stop FROM five_streak LIMIT 0;
SELECT discord_id, handle, public, name, avatar, json, updated_at FROM public_profiles LIMIT 0;
SELECT at, discord_id, section, item, action, before_json FROM admin_log LIMIT 0;
SELECT id, slug, title_de, title_en, status, sort, version FROM writing_series LIMIT 0;
SELECT id, series_id, kind, chapter, slug, title_de, title_en, body_de, body_en, tags, status, published_at, version FROM writing_items LIMIT 0;
SELECT source, edited, pr_url, change_type FROM changelog LIMIT 0;
SELECT id, kind, state, meta, files, bytes, version, updated_at, published_at FROM studio_items LIMIT 0;
SELECT id, generation, frozen FROM pixelwand_board LIMIT 0;
SELECT actor, discord_id, created_at, total, blocked_until FROM pixelwand_members LIMIT 0;
SELECT id, x, y, color, user_id, request_id, placed_at, restore_through, correction_generation FROM pixel_log LIMIT 0;
SELECT x, y, color, user_id, placed_at, placement_id FROM pixels LIMIT 0;
SELECT attempt_id, network_key, placed_at FROM pixelwand_admission LIMIT 0;
SELECT session_id FROM pixelwand_verified_sessions LIMIT 0;
SELECT digest, claim, expires_at FROM pixelwand_turnstile_tokens LIMIT 0;
SELECT placement_id, actor, sent_at, reviewed FROM pixelwand_reports LIMIT 0;
SELECT action, at, placement_id, generation FROM pixelwand_actions LIMIT 0;
SELECT at, cursor, pixels FROM pixelwand_backups LIMIT 0;"
if out=$(npx wrangler d1 execute "$DB" "$@" --command "$CHECK" 2>&1); then
  echo "Schema-Check ok"
else
  echo "$out" | grep -iE "no such (table|column)|error" | head -5 >&2 || true
  echo "FEHLER: Der D1-Datenbank fehlen Tabellen/Spalten (siehe oben). Fehlende Migration aus migrations/ einspielen:" >&2
  echo "  npx wrangler d1 execute $DB $* --file migrations/<NNNN_name>.sql" >&2
  exit 1
fi
