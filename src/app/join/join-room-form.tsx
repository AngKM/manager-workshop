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
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-6 px-5 py-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
          Lead+D Lab
        </p>
        <h1 className="mt-2 text-3xl font-bold">Join a workshop</h1>
        <p className="mt-3 text-gray-600">
          Enter the six-character room code from your facilitator. No account
          or name is needed.
        </p>
      </header>

      <form
        className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-white p-5"
        onSubmit={joinRoom}
      >
        <label
          className="flex flex-col gap-2 text-sm font-medium"
          htmlFor="room-code"
        >
          Room code
          <input
            autoCapitalize="characters"
            autoComplete="off"
            className="rounded-md border border-gray-300 bg-white px-3 py-3 text-center text-2xl font-bold uppercase tracking-[0.3em] text-gray-900"
            id="room-code"
            maxLength={6}
            onChange={(event) =>
              setRoomCode(
                event.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase(),
              )
            }
            placeholder="ABC123"
            required
            value={roomCode}
          />
        </label>
        {message && (
          <p
            aria-live="polite"
            className="rounded-md bg-red-50 p-3 text-sm text-red-800"
          >
            {message}
          </p>
        )}
        <button
          className="rounded-md bg-blue-700 px-4 py-3 font-semibold text-white hover:bg-blue-800"
          type="submit"
        >
          Join room
        </button>
      </form>

      <p className="text-center text-sm text-gray-500">
        Your answers are anonymous.{" "}
        <Link className="font-semibold text-blue-700" href="/">
          Back to home
        </Link>
      </p>
    </main>
  );
}
