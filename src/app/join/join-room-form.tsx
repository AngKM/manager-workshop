"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function JoinRoomForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCode = (searchParams.get("code") ?? "")
    .trim()
    .slice(0, 6)
    .toUpperCase();
  const [roomCode, setRoomCode] = useState(initialCode);
  const [message, setMessage] = useState("");

  function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = roomCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      setMessage("Enter the six-character code shown by your facilitator.");
      return;
    }

    router.push(`/room/${code}`);
  }

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-surface px-6 py-12">
      <div className="w-full max-w-sm text-center">
        <h1 className="text-[2rem] font-semibold leading-tight tracking-tight">
          Join a workshop
        </h1>
        <p className="mx-auto mt-3 max-w-xs text-[15px] leading-relaxed text-muted">
          Enter the six-character room code from your facilitator. No account
          or name is needed.
        </p>

        <form className="mt-10 flex flex-col gap-4" onSubmit={joinRoom}>
          <label className="sr-only" htmlFor="room-code">
            Room code
          </label>
          <input
            autoCapitalize="characters"
            autoComplete="off"
            autoFocus
            className="h-16 w-full rounded-2xl border border-line-strong bg-surface text-center font-mono text-3xl font-medium uppercase tracking-[0.35em] text-ink outline-none transition-[border-color,box-shadow] placeholder:text-line-strong focus:border-ink focus:shadow-[0_0_0_4px_rgb(27_29_34/0.08)]"
            id="room-code"
            inputMode="text"
            maxLength={6}
            onChange={(event) =>
              setRoomCode(
                event.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase(),
              )
            }
            placeholder="ABC123"
            required
            spellCheck={false}
            value={roomCode}
          />
          {message && (
            <p aria-live="polite" className="notice notice-error text-left">
              {message}
            </p>
          )}
          <button
            className="btn btn-dark h-12 w-full rounded-2xl text-[15px]"
            type="submit"
          >
            Join room
          </button>
        </form>

        <p className="mt-10 text-sm text-faint">
          Your answers are anonymous.{" "}
          <Link className="text-muted underline-offset-4 hover:underline" href="/">
            Back to home
          </Link>
        </p>
      </div>
    </main>
  );
}
