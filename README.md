This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.js`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Japanese Shorts

The mobile feed includes a starter catalogue and automatically loads recent Shorts from public YouTube feeds for selected creators and playlists. Optionally set `YOUTUBE_API_KEY` in `.env.local` or the deployment environment to page through the full creator-curated playlists. Enable YouTube Data API v3 for the key's Google Cloud project and allow server requests.

To add more sources, set `YOUTUBE_SHORTS_PLAYLIST_IDS` to a comma-separated list of public playlist IDs. Use playlists curated to contain Japanese Shorts.

## Gaming achievement sync

Apply the Supabase migrations in filename order before using achievement sync. Progress, unlock timestamps, rarity, gamerscore, provider mappings, and local-companion unlock events are stored in Supabase.

Configure the providers you use in `.env.local`:

```dotenv
STEAM_API_KEY=
STEAM_USER_ID=
XBL_API_KEY=
XBL_XUID=
STEAMGRIDDB_API_KEY=

# Used by the local Windows achievement companion ingestion endpoint.
LOCAL_GAMES_USER_ID=
LOCAL_ACHIEVEMENT_SYNC_SECRET=
```

Steam and Xbox achievement progress is refreshed automatically when a game is opened in the dashboard and cached for 30 minutes. Local non-Steam shortcuts use compatible Steam achievement definitions when available. The Windows companion detects local progress and persists it to the dashboard's Supabase tables; it never modifies the game, its saves, or a platform profile. The ingestion endpoint remains available for future companion clients that use `LOCAL_ACHIEVEMENT_SYNC_SECRET`.

For local games that write `SteamData/user_stats.ini` beside the executable, RUNE-style progress under `%PUBLIC%/Documents/Steam/RUNE/<appid>/achievements.ini`, modern GSE progress under `%APPDATA%/GSE Saves/<appid>/achievements.json`, legacy Goldberg progress under `%APPDATA%/Goldberg SteamEmu Saves/<appid>/achievements.json`, or supported Goldberg Uplay progress, scan once with `npm run sync:local-achievements` or run the read-only watcher with `npm run watch:local-achievements`. GOG Galaxy installations are discovered through Galaxy's local product database and their per-user `gameplay.db` achievement cache. The watcher also monitors Galaxy's SQLite WAL/SHM files, waits for stable database reads, and discovers gameplay databases created after startup. Silent Hill 2 is tracked directly from `%LOCALAPPDATA%/SilentHill2/Saved/SaveGames/UcaSave.sav`, including its counter achievements. When compatible metadata is present, the watcher imports achievement names, descriptions, and icon URLs from the local schema, Steam API, Uplay output, or GOG gameplay database. The hidden Windows launcher is `scripts/run-local-achievement-watcher.vbs`.

Discovery recursively inspects each registered installation under the local games root for `steam_emu.ini`, `steam_settings/steam_appid.txt`, and TENOKE metadata, then falls back to a cached Steam title lookup only when no local App ID exists. Recognized provider signatures are watched before their first progress file is created, allowing the first unlock to reach the overlay. Run `npm run audit:local-achievements` for a read-only source report.

For in-game notifications, run `npm run overlay:achievements` or double-click `scripts/run-achievement-overlay.vbs`. The Electron companion starts the watcher itself and shows click-through, always-on-top notifications without the browser or dashboard. It also watches Steam's non-Steam shortcut database, so renamed and newly added shortcuts automatically update the dashboard while preserving an existing game identity by executable path. It restarts its background workers after an unexpected exit and writes diagnostics to `%LOCALAPPDATA%/JapaneseDashboard/AchievementOverlay/overlay.log`. Use its tray icon to show a test notification or quit. Do not run the standalone watcher at the same time. Preview the overlay without syncing games with `npm run overlay:achievements:demo`. Install or remove the companion from Windows login with `npm run overlay:install-startup` and `npm run overlay:remove-startup`. Borderless/windowed fullscreen is recommended because exclusive fullscreen games can cover normal desktop overlays.
