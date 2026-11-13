<div align="center">

<img src="public/lexios-logo.webp" alt="Lexio — platypus mascot with graduation cap, glasses and a phone" width="420" />

### learn · play · remember

**Vocabulary learning built around the forgetting curve** — 8,012 words across 89 topic
cards, illustrated flashcards, the five-round Golden review schedule, streak milestones and
nine mini games. Vietnamese, English and Chinese UI.

<img src="https://img.shields.io/badge/Next.js-16.4-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16.4" />
<img src="https://img.shields.io/badge/React-19.3-087EA4?style=flat-square&logo=react&logoColor=white" alt="React 19.3" />
<img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5" />
<img src="https://img.shields.io/badge/Tailwind_CSS-4-38BDF8?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
<img src="https://img.shields.io/badge/ESLint-9-4B32C3?style=flat-square&logo=eslint&logoColor=white" alt="ESLint 9" />

</div>

---

## At a glance

| | |
| :--- | ---: |
| Dictionary | **8,012** entries · **89** topic cards · CEFR A1–C2 |
| Review model | **5** Golden rounds, wrong answers restart at round 1 |
| Mini games | **9** |
| Streak tiers | ice + **5** fire tiers |
| App languages | vi · en · zh |
| Oxford audio | **4,487** entries with US/UK pronunciation |

## Features

### Learn

- **Illustrated flashcards** — a photo per word when the dataset has one, otherwise the
  flat topic glyph, so a card never shows a broken image.
- **Retype step** — after each card you type the word again to lock in spelling and meaning.
- **Topic picker** — 89 topic cards, each mapped to an icon in `public/assets/icons` and reused
  by badges, filters, thumbnails and image fallbacks alike.
- **Manual word entry** — auto-translation, image search, or paste an image URL.

### Review

- **Golden review schedule** — five rounds that match how memory decays, from a 20-minute
  checkpoint to a one-month long-term pass (details below).
- **“Cần ôn ngay” panel** — due words first, hardest words before easier ones (weights
  error rate and repeat mistakes).
- **Memory-strength view** — every word shows which of the five steps it currently sits on.

### Play

Nine games, each played against a pool you pick — random words, words you have learned, or
words that are due:

| Game | Practice |
| --- | --- |
| Thử thách chính tả · Spelling | hear the word, type it correctly |
| Ghép cặp · Matching pairs | match words to meanings against the clock |
| Trắc nghiệm nghĩa · Meaning quiz | pick the right meaning out of four |
| Chọn từ theo ngữ cảnh · Context | choose the word that fits the sentence |
| Xếp chữ · Scramble | rebuild the word from shuffled letters |
| Ghép câu · Sentence builder | order words into a correct sentence |
| Nghe & chọn · Listen & choose | identify the word you hear |
| Điền từ · Fill in the blank | supply the missing word in an example |
| Đấu tốc độ · Speed quiz | as many answers as possible in 60 seconds |

### Accounts

- **Guest mode** — the dictionary, learn sessions, review rounds and games all work without
  an account. Guest progress lives in memory for the session only: no streak, no calendar,
  nothing written to the database. Adding a word is the exception — it belongs to a private
  collection, so `/add` sends guests to `/signin?next=/add` first. The word-collection picker
  in Settings is account-only as well; guests always read the shared dictionary.
- **Email + password or Google** — passwords are hashed with bcrypt before they ever touch
  the database; Google sign-in goes through OAuth 2.0 with a signed state cookie.
- **JWT sessions** — a 15-minute access token in an httpOnly cookie plus a rotating opaque
  refresh token stored as a SHA-256 hash; the client refreshes silently when the access
  token expires, so a session survives a page reload without re-authenticating.
- **Per-user data** — every word you add lands in the shared `user_words` collection as a
  row tagged with your account id, never in the system dictionary (`words`), and
  learn/review/games all read from both.
- **Streaks, activity calendar, settings and progress** are stored per account instead of
  the browser.
- **Word collections** — Settings asks two questions: which pool the dictionary shows and
  which pool learning sessions and games read. Three pools come from the word data
  (everything, the shared dictionary, your own words); three follow the schedule instead of
  the data — *learned* (started at least once), *mastered* (finished round 5) and *due*
  (review waiting right now). The server resolves a progress pool into its word-id list
  before querying, so search, paging, sorting and random sessions all narrow to the same
  set. Whenever the dictionary is filtered by anything other than *everything*, its header
  shows a chip back to the picker, and an empty pool explains itself instead of blaming the
  search.

### Track

- **Today’s goal** ring and bars, capped at 100% — extra activity never stretches the bar.
- **Streak + activity calendar**, with milestone badges that take on a new look as the
  streak grows.
- **Level and step statistics** across everything you have learned.

### Read, hear, switch language

- **Dictionary** with search plus CEFR, topic, word-type and sort filters.
- **Pronunciation** from Oxford audio, falling back to browser speech synthesis.
- **Full i18n** — every screen, game and explanation exists in Vietnamese, English and Chinese;
  meanings can be viewed in any of the three.

## Golden review schedule

Five rounds, each with its own growth artwork: a cracking seed, a sapling, a rooted tree,
a blossoming tree, and finally an old tree with ripe fruit and a long-term-memory badge.

| Round | Icon | When | Purpose |
| :---: | :---: | --- | --- |
| **1** | <img src="public/assets/icons/round1.svg" width="44" alt="Round 1 — seed" /> | 15–20 minutes | Stop the drop right after learning |
| **2** | <img src="public/assets/icons/round2.svg" width="44" alt="Round 2 — sapling" /> | 1 day | Recall before the first big forgetting |
| **3** | <img src="public/assets/icons/round3.svg" width="44" alt="Round 3 — rooted tree" /> | 3–4 days | Strengthen storage |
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
streak that has broken. Fire plates sit on a dark ember field with gold framing, the frozen
one is frosted blue, so the state reads before you look at the number. The taller tiers grow
the plate to fit the bigger flame (up to 217×102 and 425×223).

Each `small`/`full` plate already carries the flame and the word STREAK, so nothing is layered
on top of it. The tier numeral drawn into the artwork is hidden by `npm run badges`
(`scripts/build-streak-badges.mjs`), which measures where that numeral's ink sat and writes it
to `src/data/streak-count.json`; `StreakBadge` then draws the account's real streak in exactly
that spot, in the plate's own ink colour. The count is lettered with the artwork's own figures:
`streak-count.svg` is the digit sheet, the same script extracts the ten outlines into
`src/data/streak-digits.json`, and `streakNumber()` lays them out as an inline SVG, so the badge
never falls back to a UI font. Only the square `icon` stands on its own — next to
counters such as the streak tile on the progress screen — so the badges never show two flames.

The longest streak a reader has ever reached is part of the activity calendar rather than a
separate counter: `longestStreak()` (in `src/lib/streak.ts`) walks the stored days, where a day
counts once it has new words or reviews, and returns the longest unbroken run. That record
survives reloads with the account and clears with the progress itself; the Settings page shows
it on the user card as "Longest streak" next to the square glyph.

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
| Framework | Next.js 16.4 — App Router, server components, file-based metadata |
| UI runtime | React 19.3 (client components for interactive sessions) |
| Language | TypeScript 5, `strict` |
| Styling | Tailwind CSS 4 with design tokens (`bg-cream`, `text-ink`, `card-surface`, `text-2xs`) in `globals.css` |
| Icons & artwork | `lucide-react` for chrome, hand-authored SVG/WebP packs in `public/assets` |
| Fonts | `Nunito` for UI text and `Baloo 2` for display headings, declared as `--font-sans` / `--font-display` tokens |
| Tooling | Turbopack for `next dev`, webpack for `next build`, ESLint 9 with `eslint-config-next` |
| Data | MongoDB via Mongoose — one document per user, progress and logs shared across the app |
| Auth | `jose` (HS256 JWT) + opaque refresh tokens, `bcryptjs` password hashing, Google OAuth 2.0 |

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill in the values below
npm run dev
```

Required for accounts:

| Variable | Purpose |
| :--- | :--- |
| `MONGODB_URI` | Users, sessions, progress and the shared dictionary |
| `AUTH_JWT_SECRET` | Signing key for access tokens — any long random string |
| `APP_URL` | Public origin, e.g. `http://localhost:3000`; used to build OAuth redirects |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in (redirect URI: `{APP_URL}/api/auth/google/callback`) |
| `AUTH_ACCESS_TTL_MINUTES` / `AUTH_REFRESH_TTL_DAYS` | Optional overrides — default 15 minutes / 30 days |

The access link will be updated later.

## Dataset

The curated JSON lives outside `src/` so it never ships in the client bundle; it is parsed
only on the server and served to the UI through the app's own endpoints.

| CEFR | Entries |
| :--- | ---: |
| A1 | 501 |
| A2 | 886 |
| B1 | 1,100 |
| B2 | 2,347 |
| C1 | 2,479 |
| C2 | 699 |
| **Total** | **8,012** |

Coverage:

- 5,478 entries carry an example sentence, a picture and a meaning in Vietnamese.
- 1,420 of those examples also have a Vietnamese translation.
- 4,487 entries have Oxford US/UK audio URLs.
- 2,534 sparser entries (word, meaning, level, topic, part of speech) keep the dictionary
  broad without pretending to have assets they do not.
- Word types: 6,683 words, 644 phrasal verbs, 360 idioms, 325 phrases.

## Notes

- Word data, plus progress, streaks and settings, are stored per account in MongoDB; the
  browser keeps only UI preferences such as the sidebar state and the meaning cache.
- Guest sessions are deliberately ephemeral: reloading the page restarts progress at zero,
  which is why the header and the settings page both offer a sign-in shortcut.
- Personal words live in the single `user_words` collection, one row per word keyed by
  the pair `{ userId, id }`, and are merged into every dictionary query for that user.
  Only two word collections exist: `words` (the system dictionary) and `user_words`.
  Rows created by the old per-account `user_words_<userId>` scheme are moved over by
  `npm run migrate:user-words` (add `-- --drop` to delete the leftovers).
- The daily goal is capped at 100% — `110/30` still reads as a finished day, not 367%.
- Cards without a usable photo fall back to the topic glyph instead of a broken image.
- Screens that wait on the API show skeleton placeholders, not spinners: `src/components/skeletons.tsx`
  redraws each layout's boxes (word cards, topic cards, game covers, level tiles, the add-word
  form) so content lands without shifting anything. They all share the single `.skeleton` sweep
  from `globals.css`, announce themselves once per region via `role="status"`, and hold still
  under `prefers-reduced-motion`.
- Badge animations switch off entirely under `prefers-reduced-motion`: the glyph pulse has a CSS
  override, and `npm run badges` writes the matching rule into each plate's own stylesheet so the
  halo, heat and sparkles inside the artwork stop too.
- Added to the iOS home screen, Lexio launches without browser chrome: `src/app/manifest.ts`
  declares `display: "standalone"` and the root layout sends `apple-mobile-web-app-capable`,
  so there is no Safari URL bar or toolbar. The mobile tab bar pads itself with
  `env(safe-area-inset-bottom)` (`viewport-fit=cover`), so it clears the home indicator.
  iOS caches a home-screen icon, so remove and re-add the shortcut after changing these tags.
- Launch screens live in `public/assets/splash` — one PNG per iPhone and iPad resolution in
  both orientations (20 sizes × 2), carrying the mascot on the same cream/glow background as
  the app's first paint, so the boot never flashes a blank white frame and a rotated device
  still finds a matching one. `npm run splash` re-renders them from
  `public/assets/brand/lexio-mark.webp` and rewrites the media-query map in
  `src/data/splash-screens.json`, which `appleWebApp.startupImage` reads.
