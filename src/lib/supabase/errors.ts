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

  return error.message;
}
