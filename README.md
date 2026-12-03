# Lead+D Lab

A prototype for collecting and surfacing live input during a first-time manager workshop.

## Getting Started

### Configure Supabase

1. In the Supabase SQL Editor, run `supabase/migrations/001_init.sql` to create the tables. To prefill a demo workshop and four sample questions, also run `supabase/seed.sql` (optional; you can create your own from `/host`).
2. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key from your Supabase project settings.
3. Install dependencies and start Next.js:

   ```bash
   npm install
   npm run dev
   ```

4. Open [http://localhost:3000/host](http://localhost:3000/host) to create a workshop and author questions. To verify the database separately, open [http://localhost:3000/supabase-check](http://localhost:3000/supabase-check) and click **Test database read and write**. The check creates a temporary session row, reads it, and deletes it.

The migration intentionally gives unauthenticated clients full access to the four workshop tables to support this early prototype. Use fabricated data only; add per-session authorization and narrower RLS policies before collecting real participant responses.
