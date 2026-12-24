# DDIA Study App

A supplemental study web app for *Designing Data-Intensive Applications* by Martin Kleppmann (O'Reilly).

- **12 chapter quizzes** — each chapter gets a summary (overview + per-section takeaways) and 12 questions (7 single-choice multiple choice + 5 multi-select). Every question explains the answer and names the book section it came from, so you can flip straight to it.
- **One chapter at a time**: a chapter is done when a single attempt scores 100%, and that opens the next one. After a lower score, missed questions name the section to reread but not the right answer. To show answers after every attempt, set `HIDE_ANSWERS` to `false` at the top of `app.js`.
- **The village**: each chapter has a house with four windows, one for every three right answers at your best score. The chapel lights when all 12 houses are fully lit. Click the snow to throw a snowball; it never changes your progress.
- **Capstone interviews** — 4 system-design case studies (social-media timeline feed, distributed rate limiter, exactly-once payment ledger, multi-region key-value store). Each case asks 5 questions aloud via text-to-speech; you answer by voice, and your answers are graded 1–5 against a rubric (5 exceptional, 4 pass, 3 maybe, 2 needs work, 1 fail). Opens when all 12 chapters are done.
- **Progress saved locally** — quiz answers, best scores, and capstone attempts persist in the browser (localStorage) across close/reopen.

## Run it

```sh
python3 run.py        # serves http://127.0.0.1:8123/
```

No build step, no dependencies — static HTML/CSS/JS + JSON content files.

## Voice interviews

Speaking the questions needs nothing. Transcribing your answers and grading them uses one OpenAI API key, entered in the app's Settings tab:

- The key is stored **only** in your browser's local storage and is sent **only** to `api.openai.com` (Whisper for transcription, a chat model for grading). Nothing else ever sees it. The Settings screen never redisplays the saved key.
- No key? You can type answers instead of recording, and grade yourself against the rubric checklist.

## Tests

```sh
npm test              # everything
npm run test:unit     # the rules and the content files, about a second
npm run test:e2e      # the app in a real browser, about half a minute
```

The tests use Node 22's built-in runner. The unit tests need nothing else. The browser tests also need [Playwright](https://playwright.dev) and its Chromium, where `require('playwright')` can find them. The app itself needs none of this. No test reaches the internet: calls to `api.openai.com` are answered by the test. Set `DDIA_APP_DIR` to test another copy of the app.

## Layout

- `index.html`, `styles.css`, `app.js` — the app shell
- `village.js` — the scenery, nightfall and snowballs
- `fonts/` — Newsreader, self-hosted, with its license
- `content/ch01.json` … `content/ch12.json` — chapter summaries + quizzes
- `content/capstone.json` — interview cases + grading rubrics
- `run.py` — tiny static file server
- `tests/` — unit tests, browser tests and their helpers
- `design/` — UI mockups (local only)

The look is a snowy village: a pale winter map, white panels and one deep blue accent (`#1f5673`). The home page goes from day through a rose dusk to a dark green night as you scroll. The other pages stay in daylight.
