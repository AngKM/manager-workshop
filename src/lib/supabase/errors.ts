export function getSupabaseErrorMessage(error: {
  code?: string;
  message: string;
}) {
  if (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /schema cache/i.test(error.message)
  ) {
    return "Supabase cannot find the workshop tables. Run supabase/migrations/001_init.sql in the Supabase SQL Editor. If the migration already succeeded, run NOTIFY pgrst, 'reload schema'; there, then retry.";
  }

  if (
    error.code === "42501" ||
    /row-level security policy/i.test(error.message)
  ) {
    return "We couldn't verify your host access. Please sign in with the account that owns this workshop and try again.";
  }

  if (
    error.code === "PGRST202" &&
    /reorder_activities/i.test(error.message)
  ) {
    return "Question ordering is not installed yet. Run supabase/migrations/003_activity_ordering.sql in the Supabase SQL Editor, then try again.";
  }

  return error.message;
}
