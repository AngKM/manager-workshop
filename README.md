# Lead+D Lab

A prototype for collecting and surfacing live input during a first-time manager workshop.

## Getting Started

### Configure Supabase

1. In the Supabase SQL Editor, run migrations `001_init.sql`, `002_host_auth.sql`, and `003_activity_ordering.sql` in order. If 001 and 002 have already run, run only 003.
2. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key from your Supabase project settings.
3. Ensure the Email provider is enabled in Supabase Authentication, and allow `http://localhost:3000/host` as a redirect URL for email confirmation.
4. Install dependencies and start Next.js:

   ```bash
   npm install
   npm run dev
   ```

5. Open [http://localhost:3000/host](http://localhost:3000/host), create a host account, confirm your email if requested, then sign in. The host page lists your workshops and lets you create another; open a workshop to add, edit, or delete its questions. Supabase Auth keeps the host session across reloads, and submitted workshops/questions are stored in Supabase.
6. To prefill a demo workshop and four example questions, run `supabase/seed.sql` after creating the host account. Otherwise, create workshops from `/host`. To verify the database separately, sign in first, then open [http://localhost:3000/supabase-check](http://localhost:3000/supabase-check) and click **Test database read and write**.

The host-auth migration replaces the prototype's public access policies with owner-based RLS. Only signed-in hosts can access their workshops and activities. Participant access is not implemented yet.

## Testing

Install the Playwright browser once, then run the end-to-end suite:

```bash
npx playwright install chromium
npm run test:e2e
```

The tests start a local Next.js server and mock Supabase requests, so they do not read or modify live project data.
