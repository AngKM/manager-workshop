import Link from "next/link";

const signals = [
  { label: "What’s working", width: "w-[86%]", color: "bg-strength" },
  { label: "What feels hard", width: "w-[64%]", color: "bg-challenge" },
  { label: "What gets in the way", width: "w-[42%]", color: "bg-blocker" },
];

export default function Home() {
  return (
    <main className="flex min-h-[100dvh] flex-col px-6">
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center py-16">
        <h1 className="text-[2.5rem] font-semibold leading-[1.08] tracking-[-0.025em] sm:text-[3.5rem]">
          A better workshop starts with honest input.
        </h1>
        <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted">
          A live workshop tool for first-time managers to share what is working,
          what feels hard, and what gets in their way.
        </p>

        <div
          aria-hidden
          className="mt-12 flex max-w-md flex-col gap-3.5"
        >
          {signals.map((signal) => (
            <div className="flex flex-col gap-1.5" key={signal.label}>
              <span className="text-xs text-muted">{signal.label}</span>
              <span className="h-1.5 w-full rounded-full bg-canvas">
                <span
                  className={`block h-full rounded-full ${signal.width} ${signal.color}`}
                />
              </span>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-wrap gap-3">
          <Link className="btn btn-dark h-11 rounded-xl px-5 text-[15px]" href="/join">
            Join with a room code
          </Link>
          <Link
            className="btn btn-secondary h-11 rounded-xl px-5 text-[15px]"
            href="/host"
          >
            Open host workspace
          </Link>
        </div>
      </div>

      <footer className="mx-auto w-full max-w-2xl py-6">
        <Link
          className="text-xs text-faint hover:text-muted"
          href="/supabase-check"
        >
          Check database connection
        </Link>
      </footer>
    </main>
  );
}
