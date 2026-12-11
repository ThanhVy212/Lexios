<div align="center">

<img src="public/lexios-logo.webp" alt="Lexio — platypus mascot with graduation cap, glasses and a phone" width="420" />

### learn · play · remember

**Lexio is a vocabulary trainer built around the forgetting curve** — 8,000+ entries, 77 topic
cards, illustrated flashcards, the five-round Golden review, 54 achievements, nine mini games
and an offline mode. Vietnamese, English and Chinese UI.

<img src="https://img.shields.io/badge/Next.js-16.4-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16.4" />
<img src="https://img.shields.io/badge/React-19.3-087EA4?style=flat-square&logo=react&logoColor=white" alt="React 19.3" />
<img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5" />
<img src="https://img.shields.io/badge/Tailwind_CSS-4-38BDF8?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
<img src="https://img.shields.io/badge/Vitest-5-6E9F18?style=flat-square&logo=vitest&logoColor=white" alt="Vitest 5" />

</div>

---

## At a glance

| | |
| :--- | ---: |
| Dictionary | **8,012** entries · **77** topic cards · CEFR A1–C2 |
| Review model | **5** Golden rounds; a wrong answer restarts at round 1 |
| Mini games | **9** |
| Achievements | **54** achievements · **6** groups · **5** rarities |
| App languages | vi · en · zh |
| Pronunciation | **4,487** entries with Oxford US/UK audio |
| Offline | precached app shell · IndexedDB cache · queued progress |

## Features

### Learn

- **Illustrated flashcards** — a photo per word when the dataset has one, otherwise the
  word's flat topic glyph, so a card never shows a broken image.
- **Data saver** — an explicit Settings switch that skips remote word photos and shows the
  topic glyph instead. It is never inferred from the connection type, and it is off by default,
  so photos load normally on Wi-Fi. Offline deck downloads also skip photos while it is on.
- **Retype step** — after each card you type the word again to lock in spelling and meaning.
  Spaces, hyphens and apostrophes are placed in the grid for you; only the letters and digits
  need typing, and comparison ignores those separators.
- **Flexible sessions** — learn from the whole dictionary, your own words, a deck, the words you
  have already learned, mastered or that are due, or a one-tap **Học hôm nay** mix of new words
  and due reviews.
- **Topic picker** — 77 topic cards, each mapped to an icon in `public/assets/icons` and
  reused by badges, filters, thumbnails and image fallbacks alike.
- **Manual word entry** — auto-translation, image search, image upload, or paste an image URL.

### Review

- **Golden review schedule** — five rounds that match how memory decays, from a 20-minute
  checkpoint to a one-month long-term pass (details below).
- **“Cần ôn ngay” panel** — due words first, hardest words before easier ones (weights error
  rate and repeated mistakes).
- **Milestone filter** — narrow a large backlog to one Golden step without another request.
- **Memory-strength view** — every word shows which of the five steps it currently sits on.
- **Clean counts** — schedule rows whose word was deleted are pruned, so the due counter
  always matches the words the review screen can actually load.

### Play

Nine games, each played against a pool you pick — random words, words you have learned,
words that are due, or a deck:

| Game | Practice |
| --- | --- |
| Thử thách chính tả · Spelling | hear the word and type it correctly |
| Ghép cặp · Matching pairs | match words to meanings against the clock |
| Trắc nghiệm nghĩa · Meaning quiz | pick the right meaning out of four |
| Chọn từ theo ngữ cảnh · Context | choose the word that fits the sentence |
| Xếp chữ · Scramble | rebuild the word from shuffled letters |
| Ghép câu · Sentence builder | order words into a correct sentence |
| Nghe & chọn · Listen & choose | identify the word you hear |
| Điền từ · Fill in the blank | supply the missing word in an example |
| Đấu tốc độ · Speed quiz | answer as many as possible in 60 seconds |

Every round ends on a result screen with accuracy, missed words and a one-tap replay.
Rounds feed the game achievements and the per-mode statistics shown on the achievements page.

### Decks

- Create personal decks with a name, description, colour and tags.
- Fill a deck from the shared dictionary or from your own words; add, remove and delete in
  place, or delete a personal word everywhere at once.
- Study a deck immediately with learning sessions and any mini game.
- Export a deck to **Excel** or **Anki `.txt`**, and import rows from **Excel** or a plain
  text/CSV file.
- **Download a deck for offline use** — words, photos and pronunciation clips are stored on
  the device (see [Offline](#offline)).

### Achievements

- **54 achievements** in six groups — streak, review, word, habit, game and special — spread
  across five rarities (common, rare, epic, legendary, mythic).
- Progress is evaluated on the server from study logs, word progress and game stats; nothing
  unlocks by itself. The learner **claims** a completed plate, which writes the unlock record.
- Each plate ships in locked and unlocked artwork; claimed plates can be featured in the
  profile showcase. Mythic plates are earned by completing other plates rather than by a raw
  counter.
- A toast and a celebration overlay announce new unlocks from anywhere in the app.

### Offline

- A hand-written service worker (`public/sw.js`) precaches the app shell, badges, round
  icons, sounds and manifest, then serves navigations **network-first** with a cached copy or
  `offline.html` as fallback. Static assets and pronunciation clips are **cache-first**;
  images are **network-first** with a cached offline fallback, so a blocked or failed remote
  photo never stays pinned in the cache after the network recovers.
- Data reads fall back to **IndexedDB** — words, word stats, decks, deck details, progress and
  the signed-in session — so the app survives an offline cold start.
- The API client also keeps an in-tab **memory cache** and paints it immediately when you
  return to a screen, then refreshes the entry in the background. Word listings, stats and
  decks therefore no longer wait on the network on every navigation; random draws and writes
  always go straight to the API.
- Progress answers written offline are **queued** and replayed when the connection returns.
  Every write carries a client `mutationId`, so a replayed answer is applied once (server-side
  idempotency).
- The inline banner shows connection state, the pending-answer count and a manual **Sync now**
  action; a full offline page covers the document route.
- Deck downloads warm the shared media cache and reuse the exact TTS URLs the player requests.
- Admin routes and account API calls are never written to the shared cache.
- The service worker is registered **only in production builds** — a dev server rewrites
  chunks on every edit, and a cache-first worker would serve a stale HMR runtime. Test with
  `npm run build && npm start`.
- One online visit is required before offline use: that first load installs the worker and
  fills the cache. Deck downloads also need a connection.

### Accounts

- **Guest mode** — the dictionary, learn sessions, review rounds and games all work without an
  account. Guest progress is intentionally ephemeral: no streak, no calendar, nothing written
  to the database. Adding a word belongs to a private collection, so `/add` sends guests to
  `/signin?next=/add` first.
- **Email + password or Google** — passwords are hashed with bcrypt before they touch the
  database; Google sign-in uses OAuth 2.0 with a signed state cookie.
- **JWT sessions** — a 15-minute access token in an httpOnly cookie plus a rotating opaque
  refresh token stored as a SHA-256 hash. The client refreshes silently, so a session survives
  a reload without re-authenticating.
- **Per-user data** — personal words, decks, progress, study logs, achievements, reports,
  settings and usage counters all belong to the account.
- **Word collections** — Settings asks which pool the dictionary shows and which pool learning
  and games read: everything, the shared dictionary, your own words, or the schedule-based
  pools *learned*, *mastered* and *due*. The server resolves a schedule pool into its word-id
  list before querying, so search, paging, sorting and random sessions all narrow to the same
  set.

### Track

- **Today's goal** ring and bars, capped at 100% — extra activity never stretches the bar.
- **Streak + activity calendar**, with milestone badges that change look as the streak grows.
- **Level and step statistics** across everything you have learned.
- **Most-missed words** — the words you answer wrong most often, listed with a one-tap practice
  round that starts a learn session from exactly those words.
- **Achievement progress** for every goal, with a claim action once complete.

### Read, hear, switch language

- **Dictionary** with search plus CEFR, progress (learned / mastered / due / mine), topic, word-type
  and sort filters, a chip back to the collection picker whenever a filter is narrower than
  *everything*, and a recent-search dropdown kept on the device.
- **Personal notes** — a mnemonic per word, saved on the device and shown on the learn card, the
  dictionary detail sheet and review feedback.
- **Resumable sessions** — leaving a learn session mid-card offers to continue from that exact
  card (or start fresh) next time.
- **Pronunciation** from Oxford audio, optional ElevenLabs voices, and browser speech
  synthesis as the final fallback.
- **Full i18n** — every screen, game and explanation exists in Vietnamese, English and
  Chinese; meanings can be viewed in any of the three.

### Admin

`/admin` lives outside the learner shell and answers 404 to non-admin visitors.

- Word management: create, edit, delete and restore, bulk import/export Excel, filters, and a
  revision history with undo.
- Reports queue: learners can flag a word for wrong meaning, broken audio, typo, bad example,
  wrong topic, level, part of speech, image or other; admins triage pending, resolved and
  dismissed reports.
- Analytics: overview totals, drop-off by level/topic and the most difficult words.
- Achievement administration: inspect accounts and apply overrides for support cases.

## Golden review schedule

Five rounds, each with its own growth artwork: a cracking seed, a sapling, a rooted tree, a
blossoming tree, and finally an old tree with ripe fruit and a long-term-memory badge.

| Round | Icon | When | Purpose |
| :---: | :---: | --- | --- |
| **1** | <img src="public/assets/icons/round1.svg" width="44" alt="Round 1 — seed" /> | 20 minutes | Stop the drop right after learning |
| **2** | <img src="public/assets/icons/round2.svg" width="44" alt="Round 2 — sapling" /> | 1 day | Recall before the first big forgetting |
| **3** | <img src="public/assets/icons/round3.svg" width="44" alt="Round 3 — rooted tree" /> | 3.5 days | Strengthen storage |
| **4** | <img src="public/assets/icons/round4.svg" width="44" alt="Round 4 — blossoming tree" /> | 1 week | Weekly consolidation |
| **5** | <img src="public/assets/icons/round5.svg" width="44" alt="Round 5 — old tree" /> | 1 month | Move into long-term memory |

A correct answer moves the word one round forward; round 5 marks it **mastered** and removes
it from the queue. A wrong answer sends it straight back to round 1 — the schedule is
deliberately unforgiving about half-remembered words.

Rounds are tracked per word, so different words sit on different steps at the same time. As
soon as anything is due, the dashboard's main action switches from learning to review.

## Streak milestones

The streak badge ships in three renditions — `icon` (100×100 square glyph), `small` (200×80
navbar pill) and `full` (400×200 sidebar card) — in five fire tiers, plus an ice plate for a
streak that has broken.

Fire plates sit on a dark ember field with gold framing, the frozen one is frosted blue, so the
state reads before you look at the number. Each `small`/`full` plate already carries the flame
and the word STREAK; `npm run badges` measures where the artwork's numeral sat and writes it to
`src/data/streak-count.json`, while `StreakBadge` draws the account's real streak in that spot
using digit outlines extracted from `streak-count.svg` into `src/data/streak-digits.json`.
Only the square `icon` stands on its own, next to counters, so a badge never shows two flames.

`longestStreak()` (in `src/lib/streak.ts`) walks the stored activity days — a day counts once
it has new words or reviews — and returns the longest unbroken run. Settings shows it on the
user card as "Longest streak".

<div align="center">

<img src="public/assets/streak-badge/ice-streak-badge-icon.svg" width="42" alt="Broken streak — ice" />
<img src="public/assets/streak-badge/fire-streak-badge-icon-1.svg" width="42" alt="1–2 days" />
<img src="public/assets/streak-badge/fire-streak-badge-icon-2.svg" width="42" alt="3–6 days" />
<img src="public/assets/streak-badge/fire-streak-badge-icon-3.svg" width="42" alt="7–13 days" />
<img src="public/assets/streak-badge/fire-streak-badge-icon-4.svg" width="42" alt="14–29 days" />
<img src="public/assets/streak-badge/fire-streak-badge-icon-5.svg" width="42" alt="30+ days" />

</div>

| Streak | 0 | 1–2 | 3–6 | 7–13 | 14–29 | 30+ |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Badge | ice | fire 1 | fire 2 | fire 3 | fire 4 | fire 5 |

## Tech stack

| Layer | Choice |
| :--- | :--- |
| Framework | Next.js 16.4 — App Router, server components, route handlers, file-based metadata |
| UI runtime | React 19.3 (client components for interactive sessions) |
| Language | TypeScript 5, `strict` |
| Styling | Tailwind CSS 4 with design tokens (`bg-cream`, `text-ink`, `card-surface`, `text-2xs`) in `globals.css` |
| Icons & artwork | `lucide-react` for chrome; hand-authored SVG/WebP packs in `public/assets` |
| Fonts | `Nunito` for UI text and `Baloo 2` for display headings (`--font-sans` / `--font-display`) |
| Data | MongoDB via Mongoose — users, sessions, dictionary, personal words, decks, progress, achievements, reports |
| Auth | `jose` (HS256 JWT), rotating opaque refresh tokens, `bcryptjs`, Google OAuth 2.0 |
| Media | Optional Cloudinary uploads with per-account quotas; image search across Openverse and Wikimedia Commons |
| Audio | Oxford audio, optional ElevenLabs, browser speech synthesis fallback |
| Offline | Hand-written service worker + IndexedDB cache and mutation queue |
| Rate limiting | Upstash Redis (sliding window) with per-process in-memory fallback |
| Tooling | Turbopack for `next dev`, webpack for `next build`, ESLint 9, Vitest 5 |
| CI | GitHub Actions: type check, lint, tests, repository security scan and production audit |

## Getting started

Requires **Node.js 20.9+** (CI runs Node 24) and npm.

```bash
npm install
cp .env.example .env.local   # then fill in the values below
npm run dev
```

Open <http://localhost:3000>. Guest sessions need no account, but the dictionary is served from
MongoDB, so `MONGODB_URI` plus a seed run are required for any words to appear. Accounts
additionally need `AUTH_JWT_SECRET`; uploads, premium voices and shared rate limits need their
own services.

### Environment

`.env.example` documents every switch. The essentials:

| Variable | Purpose |
| :--- | :--- |
| `MONGODB_URI` | Users, sessions, the shared dictionary and all per-user data |
| `AUTH_JWT_SECRET` | Access-token signing key — at least 32 random characters |
| `APP_URL` | Public origin, e.g. `http://localhost:3000`; used for OAuth redirects |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in (redirect URI: `{APP_URL}/api/auth/callback/google`) |
| `AUTH_ACCESS_TTL_MINUTES` / `AUTH_REFRESH_TTL_DAYS` | Optional overrides — default 15 minutes / 30 days |
| `SEED_SECRET` | Protects `POST /api/seed`; admins signed in through the app may seed without it |
| `CLOUDINARY_*` + `UPLOAD_*` | Image uploads and per-account storage caps |
| `ELEVENLABS_*` | Premium pronunciation voices; optional |
| `OXFORD_APP_ID` / `OXFORD_APP_KEY` | English definitions from Oxford; optional |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Deployment-wide rate limiting; falls back to memory |
| `TTS_DAILY_CHAR_BUDGET` / `TRANSLATE_DAILY_CHAR_BUDGET` | Cost guards for paid third-party calls |
| `TRUST_PROXY_HEADERS` / `TRUSTED_PROXY_HOPS` | Only set behind a proxy you control; forwarding headers are spoofable |

### Seed the dictionary

```bash
npm run seed
```

Reads `MONGODB_URI` from `.env.local` and upserts `scripts/data/words.json` into the shared
`words` collection.

### Production

```bash
npm run build
npm start
```

Serve over HTTPS: auth cookies are httpOnly, same-site and marked secure on HTTPS requests, and
the service worker only registers in production builds. A reverse proxy should forward `Host`
and the client address, and you should set `APP_URL` and the proxy trust switches accordingly.

## Scripts

| Script | What it does |
| :--- | :--- |
| `npm run dev` | Start the development server (Turbopack, HMR, service worker disabled) |
| `npm run build` / `npm start` | Production build (webpack) and server |
| `npm run lint` | ESLint 9 with `eslint-config-next` |
| `npm test` / `npm run test:watch` | Vitest unit and route tests |
| `npm run seed` | Upsert the vocabulary dataset into MongoDB |
| `npm run migrate:user-words` | Move rows from the old per-account collections into `user_words` (add `-- --drop` to delete leftovers) |
| `npm run migrate:achievements` | Migrate legacy achievement rows to the claim model |
| `npm run splash` | Re-render iOS launch screens and rewrite `src/data/splash-screens.json` |
| `npm run badges` | Rebuild streak badge count/digit metrics from the artwork |
| `npm run security:check` | Repository hygiene and secret-pattern scan |
| `npm run security:check:full` | The above plus the production dependency audit |

## Project structure

```text
src/
  app/
    (app)/        learner screens — home, learn, review, decks, games, vocabulary, progress,
                  achievements, settings, add, download
    (auth)/       sign-in and sign-up
    admin/        word management, reports, analytics, achievements
    api/          auth, words, decks, progress, achievements, reports, stats, images,
                  translate, tts, upload, seed
  components/     app shell, providers, games, offline banner, achievement UI, modals,
                  skeletons, shared UI kit
  data/         topics, streak metrics, splash map
  lib/          auth, API client, schedule, offline store, progress mutations, rate limiting,
                  validation, i18n, tests
scripts/        seed, migrations, splash/badge builders, security check, dataset JSON
public/         artwork, audio, icons, manifests, offline.html, sw.js
docs/           security baseline and launch gate notes
```

## Quality checks

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
npm run security:check:full
```

The GitHub Actions workflow runs the type check, lint, tests and the full security scan on
every pull request, on pushes to `main`, and on a weekly schedule. Vitest covers auth and route
guards, scheduling, offline mutations, quota guards and input validation. Security details and
the remediation history live in [`SECURITY.md`](SECURITY.md) and [`docs/`](docs/).


## Notes

- Word data, progress, streaks, decks, achievements and settings are stored per account in
  MongoDB. The browser keeps UI preferences, the meaning cache, the IndexedDB offline cache and
  downloaded media.
- Guest sessions are deliberately ephemeral: reloading restarts progress at zero, which is why
  the header and Settings both offer a sign-in shortcut.
- Personal words live in the single `user_words` collection, one row per word keyed by
  `{ userId, id }`, and are merged into every dictionary query for that user. Only two word
  collections exist: `words` (the system dictionary) and `user_words`.
- The daily goal is capped at 100% — `110/30` reads as a finished day, not 367%.
- Cards without a usable photo — or whose photo fails to load — fall back to the word's topic
  glyph instead of a broken image.
- Screens that wait on the API show skeleton placeholders rather than spinners
  (`src/components/skeletons.tsx`); they share one sweep from `globals.css`, announce
  themselves once per region via `role="status"` and hold still under `prefers-reduced-motion`.
- Achievement artwork animations also stop under `prefers-reduced-motion`.
- Cached account data is scoped per user in IndexedDB and cleared when the account changes.
  Downloaded deck media lives in the shared `lexio-media` Cache Storage bucket, which is not
  version-suffixed, so an app update never orphans decks already downloaded.
- Installable on iOS and Android: `src/app/manifest.ts` declares `display: "standalone"` and the
  root layout sends `apple-mobile-web-app-capable`, so a home-screen launch has no browser
  chrome. Launch screens in `public/assets/splash` cover every iPhone/iPad size in both
  orientations; `/download` walks through adding the app to the home screen.
- `npm run badges` writes the reduced-motion rule into each streak plate's own stylesheet, and
  `npm run splash` regenerates the launch images after a logo change.
