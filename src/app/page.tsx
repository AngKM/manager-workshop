import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center gap-6 px-6 py-12">
      <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
        Lead+D Lab
      </p>
      <h1 className="text-4xl font-bold">A better workshop starts with honest input.</h1>
      <p className="max-w-2xl text-lg text-gray-600">
        A live workshop tool for first-time managers to share what is working,
        what feels hard, and what gets in their way.
      </p>
      <div className="flex flex-wrap gap-4">
        <Link
          className="w-fit rounded-md bg-blue-700 px-5 py-3 font-semibold text-white"
          href="/host"
        >
          Open host workspace
        </Link>
        <Link className="w-fit px-5 py-3 font-semibold text-blue-700" href="/supabase-check">
          Check database connection
        </Link>
      </div>
    </main>
  );
}
