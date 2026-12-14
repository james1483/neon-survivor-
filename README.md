# NEON SURVIVOR

A complete arcade survival game website: React + TypeScript + Vite, with a custom HTML5 Canvas engine
and synthesised Web Audio sound and music. There are no image or audio files to download and no backend.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve the production build
```

## Deploy to Vercel (free *.vercel.app domain)

**Option A — GitHub + Vercel dashboard (no terminal needed after the push)**
1. Create an empty repository on GitHub and push this folder to it.
2. Go to https://vercel.com/new, sign in with GitHub and click **Import** next to the repository.
3. Vercel detects Vite automatically (settings are also in `vercel.json`). Click **Deploy**.
4. Your site will be live at `https://<project-name>.vercel.app`. Every future push redeploys automatically.

**Option B — Vercel CLI**
```bash
npm install -g vercel
vercel login          # opens the browser to authorise
vercel --prod         # answer the prompts with the defaults
```

## Project structure

```
src/
  game/engine.ts      Game loop, player, enemies, waves, collisions, power-ups, rendering
  game/config.ts      Balance: difficulty levels, enemy stats, power-ups, wave timing
  game/audio.ts       Synthesised sound effects and procedural music
  game/characters.ts  Pilots (stats, ship shapes, unlock prices) and ship skins
  game/ship.ts        Ship drawing shared by the game and the Hangar previews
  lib/storage.ts      Settings, leaderboard, personal best, coins & upgrades (localStorage)
  lib/progress.ts     Progression: pilots/skins owned, achievements, daily challenges,
                      lifetime stats and personal bests (localStorage key neon-survivor.progress.v1)
  lib/router.ts       Hash routes: #play, #leaderboard, #game-settings
  pages/              Home, Play (HUD + overlays), Leaderboard, Settings
  components/         Nav/footer, animated background, touch controls, icons, toggles
  index.css           The whole design system
```

Easy tweaks: change enemy speed/health/score in `src/game/config.ts`, wave length (`WAVE_DURATION`),
colours in the `:root` block of `src/index.css`, and homepage text in `src/pages/Home.tsx`.

## World leaderboard
Scores are stored in a Supabase project (table `world_scores`). The browser reads it with the public
publishable key in `src/lib/world.ts`; new scores can only be added through the checked `submit_score`
database function (name/score/time sanity checks + 15s rate limit per device). No one can edit or delete scores from the site.

## Progression
Coins (stored as `credits` in the wallet for backwards compatibility) are earned every run and kept on a loss.
They buy upgrades, pilots and skins in the Hangar (`#upgrades`, with `?tab=pilots` / `?tab=skins`).
Achievements and daily challenges (three per day, same for every player, reset at local midnight) pay bonus coins.
Prices and rewards live in `game/upgrades.ts`, `game/characters.ts` and `lib/progress.ts`.
