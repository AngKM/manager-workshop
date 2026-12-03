# Lead+D Lab

A prototype for collecting and surfacing live input during a first-time manager workshop.

## Getting Started

### Configure Supabase

1. In the Supabase SQL Editor, run migrations `001_init.sql`, `002_host_auth.sql`, `003_activity_ordering.sql`, `004_participant_rooms.sql`, and `005_activity_room_runs.sql` in order. If migrations 001–004 have already run, run only 005.
2. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key from your Supabase project settings.
3. Ensure the Email provider is enabled in Supabase Authentication, and allow `http://localhost:3000/host` as a redirect URL for email confirmation.
4. Install dependencies and start Next.js:

   ```bash
   npm install
   npm run dev
   ```

5. Open [http://localhost:3000/host](http://localhost:3000/host), create a host account, confirm your email if requested, then sign in. Manage a workshop's activities from its edit page. Start a room from the host home page; it opens a separate waiting-room page with the six-character code, QR, and live headcount, without displaying activity prompts. Start the first activity when participants are ready. Participants join anonymously at `/join` or by opening the direct room link/QR; answers save automatically, and ranking choices can be dragged or reordered with the controls. The live host room shows response summaries for each question, and each workshop has an analysis dashboard with results grouped by strengths, challenges, and organizational blockers for each room run.
6. To prefill a demo workshop and four example questions, run `supabase/seed.sql` after creating the host account. Otherwise, create workshops from `/host`. To verify the database separately, sign in first, then open [http://localhost:3000/supabase-check](http://localhost:3000/supabase-check) and click **Test database read and write**.

The host-auth migration replaces the prototype's public access policies with owner-based RLS. Host controls are owner-checked RPCs. Anonymous participants can only join an open room and submit a response to its current activity through the room RPCs; participant tokens are stored in browser local storage and do not require accounts. Each room launch creates a separate run, so repeat workshops have distinct join codes, participants, and responses. End the current room before starting another.

## Testing

Install the Playwright browser once, then run the end-to-end suite:

```bash
npx playwright install chromium
npm run test:e2e
```

The tests start a local Next.js server and mock Supabase requests, so they do not read or modify live project data.
