# Lexio — learn · play · remember

Lexio is a vocabulary learning platform for IELTS / TOEIC learners. It combines a
5,000+ word dictionary, illustrated flashcards, the **Golden review schedule**
(spaced repetition), daily streaks, mini games and standard pronunciation.

## Features

- **5,478 words, phrases and idioms** with Vietnamese meanings, English
  definitions, example sentences and Oxford audio where available.
- **Illustrated flashcards** — images from the seed dataset, Openverse search,
  direct URLs or Cloudinary uploads.
- **Retype step** — after learning each word you type it again to lock in the
  spelling and meaning.
- **Golden review schedule** — 15–20 minutes → 1 day → 3–4 days → 1 week →
  1 month, with a 5-step memory-strength view.
- **Daily streak + activity calendar** stored on your device.
- **Six mini games** — matching pairs, word scramble, sentence builder,
  listen & choose, fill in the blank and a 60-second speed quiz.
- **Dictionary** with search, CEFR level, topic, word type and sorting filters.
- **Manual word entry** with auto-translation, Openverse image search and
  Cloudinary upload.
- **Pronunciation** via Oxford audio, browser speech synthesis, Google TTS proxy
  and optional ElevenLabs.
- **App language** in Vietnamese, English and Chinese.
- Responsive cream/violet UI with a custom Lexio logo and icon.

## Tech stack

- Next.js 16 (App Router) + React 19
- Tailwind CSS 4
- MongoDB + Mongoose
- Cloudinary (optional image uploads)
- lucide-react icons

## Getting started

```bash
npm install
cp .env.example .env.local   # Windows: copy .env.example .env.local
npm run dev
```

Open <http://localhost:3000>.

The app works immediately **without MongoDB** by reading
`src/data/words.json` (read-only seed data). Manual words are then stored in
`.data/custom-words.json`. Add MongoDB to unlock the full database-backed
dictionary.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | recommended | MongoDB connection string. Without it Lexio uses the bundled JSON seed. |
| `CLOUDINARY_CLOUD_NAME` | optional | Cloudinary cloud name for image uploads. |
| `CLOUDINARY_API_KEY` | optional | Cloudinary API key. |
| `CLOUDINARY_API_SECRET` | optional | Cloudinary API secret. |
| `ELEVENLABS_API_KEY` | optional | Premium text-to-speech. Falls back to Google TTS / browser voice. |
| `ELEVENLABS_VOICE_ID` | optional | ElevenLabs voice id. |
| `SEED_SECRET` | optional | If set, `POST /api/seed?secret=...` requires it. |

## MongoDB setup

1. Create a free MongoDB Atlas cluster (or use a local MongoDB server).
2. Put the connection string in `.env.local`:

   ```env
   MONGODB_URI=mongodb+srv://user:password@cluster.mongodb.net/lexio
   ```

3. Seed the dataset:

   ```bash
   npm run seed
   ```

   You can also seed from the running app:
   `POST /api/seed` (or use the **Đồng bộ kho từ** button in Settings).

The app auto-seeds an empty database on the first read, so `npm run seed` is
optional but faster and shows progress.

## Dataset

`src/data/words.json` contains **5,478** entries:

| Level | Count |
| --- | --- |
| A1 | 500 |
| A2 | ~857 |
| B1 | ~960 |
| B2 | ~1,814 |
| C1 | ~1,314 |
| C2 | 33 |

- Every entry has an example sentence.
- ~1,420 entries have Vietnamese example translations.
- ~4,487 entries have Oxford US/UK audio URLs.
- Entries include words, phrases, idioms and phrasal verbs across 26 topics.

The JSON is imported only on the server (`src/lib/server-words.ts`) and served
through `/api/words`, so the 4 MB file never ships to the browser.

## Golden review schedule

| Round | When | Meaning |
| --- | --- | --- |
| 1 | 15–20 minutes | Consolidate short-term memory |
| 2 | 1 day | Recall before the first big drop |
| 3 | 3–4 days | Strengthen storage |
| 4 | 1 week | Weekly consolidation |
| 5 | 1 month | Move into long-term memory |

Correct answers advance a word to the next round. Wrong answers send it back to
round 1. Progress, streaks and settings live in `localStorage`; vocabulary lives
in MongoDB.

## Project structure

```
src/
  app/
    page.tsx                 Dashboard
    learn/page.tsx           Flashcard + retype session
    review/page.tsx          Golden-schedule quiz
    games/page.tsx           Game hub
    vocabulary/page.tsx      Searchable dictionary
    progress/page.tsx        Streak, calendar, level/step stats
    add/page.tsx             Manual word entry
    settings/page.tsx        Language, voice, goal, data source
    api/
      words/                 List/create words, get/update/delete by id
      stats/                 Aggregate counts for dashboards
      seed/                  Seed MongoDB
      translate/             Google Translate proxy
      images/                Openverse image search
      upload/                Cloudinary upload
      tts/                   ElevenLabs / Google TTS
  components/
    AppShell.tsx             Sidebar + mobile navigation
    providers.tsx            Settings + progress contexts
    ui.tsx                   Design system
    games.tsx                Six game implementations
    Logo.tsx                 Lexio logo
  data/
    words.json               Seed dataset
    topics.ts                Topics + CEFR metadata
  lib/
    schedule.ts              Golden schedule logic
    server-words.ts          MongoDB / JSON fallback queries
    api.ts                   Client API helpers
    i18n.ts                  vi / en / zh dictionaries
    audio.ts                 Pronunciation helpers
scripts/
  seed.mjs                   CLI seeder
```

## API

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/words` | Query words (`q`, `level`, `topic`, `type`, `source`, `page`, `limit`, `sort`, `ids`, `random`, `count`). |
| `POST` | `/api/words` | Create a manual word. |
| `GET` | `/api/words/:id` | Get one word. |
| `PATCH` | `/api/words/:id` | Update a word. |
| `DELETE` | `/api/words/:id` | Delete a word. |
| `GET` | `/api/stats` | Aggregate word counts by level/topic/type/source. |
| `GET` | `/api/seed` | Data-source status and word count. |
| `POST` | `/api/seed` | Seed MongoDB. |
| `GET` | `/api/translate?text=...&target=vi` | Translation proxy. |
| `GET` | `/api/images?q=...` | Openverse image search. |
| `POST` | `/api/upload` | Cloudinary image upload. |
| `GET` | `/api/tts?text=...&accent=us` | Text-to-speech audio. |

## Scripts

```bash
npm run dev      # development server
npm run build    # production build
npm run start    # production server
npm run lint     # ESLint
npm run seed     # seed MongoDB from src/data/words.json
```

## Notes

- Progress is device-local. Clearing browser storage resets streaks and review
  schedules.
- When Cloudinary is not configured, image uploads return a helpful error —
  paste an image URL or use Openverse search instead.
- Oxford audio URLs are used directly when available; otherwise Lexio falls back
  to browser speech synthesis and the TTS proxy.
