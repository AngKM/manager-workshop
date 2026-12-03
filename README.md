# Lead+D Lab

A prototype for collecting and surfacing live input during a first-time manager workshop.

## Getting Started

### Configure Supabase

1. In the Supabase SQL Editor, run migrations `001_init.sql` through `007_room_summaries.sql` in order. If migrations 001–006 have already run, run only 007.
2. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key from your Supabase project settings.
3. Ensure the Email provider is enabled in Supabase Authentication, and allow `http://localhost:3000/host` as a redirect URL for email confirmation.
4. Install dependencies and start Next.js:

   ```bash
   npm install
   npm run dev
   ```

5. Open [http://localhost:3000/host](http://localhost:3000/host), create a host account, confirm your email if requested, then sign in. Manage a workshop's activities and choose its default question pacing from the edit page. Host-paced rooms reveal one question at a time; participants can revisit earlier questions. Self-paced rooms make all questions available immediately. Participants use the numbered navigation to move between questions, with answered and unanswered indicators. Start a room from the host home page; it opens a separate waiting-room page with the six-character code, QR, and live headcount, without displaying activity prompts. Participants join anonymously at `/join` or by opening the join link/QR; answers save automatically, and ranking choices can be dragged or reordered with the controls. The live host room shows response summaries for each question, and each workshop has an analysis dashboard with results grouped by strengths, challenges, and organizational blockers for each room run.
6. To prefill a demo workshop and four example questions, run `supabase/seed.sql` after creating the host account. Otherwise, create workshops from `/host`. To verify the database separately, sign in first, then open [http://localhost:3000/supabase-check](http://localhost:3000/supabase-check) and click **Test database read and write**.

The host-auth migration replaces the prototype's public access policies with owner-based RLS. Host controls are owner-checked RPCs. Anonymous participants can only join an open room and submit responses to questions available under that room's pacing mode through the room RPCs; participant tokens are stored in browser local storage and do not require accounts. Each room launch creates a separate run and captures the workshop's pacing setting, so repeat workshops have distinct join codes, participants, and responses. End the current room before starting another.

## Simulating participants

To test a room without real people, start a room from `/host` and run:

```bash
npm run simulate -- --room ABC123
```

This joins 50 anonymous mock participants who answer each question with random but plausible responses. See [`mock-participants/README.md`](mock-participants/README.md) for options.

## Local AI summaries

When a room ends (host-paced or self-paced), the app summarises the whole room with a local model through [Ollama](https://ollama.com), so responses never leave your machine. The summary covers every question type — rating averages and distributions, poll percentages, ranking averages and the text answers — and returns an overview, strengths, challenges, organizational blockers and **recommended next steps**. It appears at the top of the analysis dashboard.

1. Run `supabase/migrations/007_room_summaries.sql` in the Supabase SQL Editor.
2. Install Ollama, then pull a model: `ollama pull llama3.2` (a larger model such as `qwen2.5:7b` gives better next steps if your machine can run it).
3. Keep Ollama running (`ollama serve`, or the Ollama desktop app).
4. Optionally set `OLLAMA_URL` and `OLLAMA_MODEL` in `.env.local` (defaults: `http://127.0.0.1:11434` and `llama3.2`), then restart `npm run dev`.

Clicking **End room** in the host room starts the summary. If that request doesn't finish (for example, Ollama was off), the dashboard generates it the first time the ended room is opened. Hosts can also generate a preview while a room is live, and regenerate at any time. Summaries are stored in `room_run_summaries` and read and written with the signed-in host's token, so row-level security applies.

## Testing

Install the Playwright browser once, then run the end-to-end suite:

```bash
npx playwright install chromium
npm run test:e2e
```

The tests start a local Next.js server and mock Supabase requests, so they do not read or modify live project data.
