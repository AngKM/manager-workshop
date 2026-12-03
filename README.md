# Lead+D Lab

A prototype for collecting and surfacing live input during a first-time manager workshop.

## Getting Started

### Configure Supabase

1. In the Supabase SQL Editor, run `supabase/migrations/001_init.sql`, then `supabase/migrations/002_host_auth.sql`. If you already ran the first migration, run only the second.
2. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key from your Supabase project settings.
3. Ensure the Email provider is enabled in Supabase Authentication, and allow `http://localhost:3000/host` as a redirect URL for email confirmation.
4. Install dependencies and start Next.js:

   ```bash
   npm install
   npm run dev
   ```

5. Open [http://localhost:3000/host](http://localhost:3000/host), create a host account, confirm your email if requested, then sign in to prepare workshops and questions. Supabase Auth keeps the host session across reloads; saved workshops and questions are stored in Supabase.
6. To prefill a demo workshop and four example questions, run `supabase/seed.sql` after creating the host account. Otherwise, create a workshop from `/host`. To verify the database separately, sign in first, then open [http://localhost:3000/supabase-check](http://localhost:3000/supabase-check) and click **Test database read and write**.

The host-auth migration replaces the prototype's public access policies with owner-based RLS. Only signed-in hosts can access their workshops and activities. Participant access is not implemented yet.
