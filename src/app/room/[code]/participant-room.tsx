"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";

type Activity = {
  id: string;
  order_index: number;
  type: "rating" | "poll" | "ranking" | "open_text";
  prompt_text: string;
  category: "strength" | "weakness" | "blocker";
  options_json: Json;
};

type RoomState = {
  session_id: string;
  title: string;
  status: "draft" | "live" | "ended";
  activity: Activity | null;
  response: Json | null;
};

function isRecord(value: Json | undefined): value is {
  [key: string]: Json | undefined;
} {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseActivity(value: Json | undefined): Activity | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (!isRecord(value)) {
    throw new Error("The room returned an invalid activity.");
  }

  const { id, order_index, type, prompt_text, category, options_json } = value;
  if (
    typeof id !== "string" ||
    typeof order_index !== "number" ||
    (type !== "rating" &&
      type !== "poll" &&
      type !== "ranking" &&
      type !== "open_text") ||
    typeof prompt_text !== "string" ||
    (category !== "strength" &&
      category !== "weakness" &&
      category !== "blocker") ||
    options_json === undefined
  ) {
    throw new Error("The room returned an invalid activity.");
  }

  return { id, order_index, type, prompt_text, category, options_json };
}

function parseRoomState(value: Json): RoomState {
  if (!isRecord(value)) {
    throw new Error("The room returned an invalid response.");
  }

  const { session_id, title, status, response } = value;
  if (
    typeof session_id !== "string" ||
    typeof title !== "string" ||
    (status !== "draft" && status !== "live" && status !== "ended")
  ) {
    throw new Error("The room returned an invalid response.");
  }

  return {
    session_id,
    title,
    status,
    activity: parseActivity(value.activity),
    response: response ?? null,
  };
}

function getStringOptions(value: Json) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((option): option is string => typeof option === "string");
}

function getParticipantToken() {
  const key = "lead-d-anonymous-participant-token";
  const storedToken = window.localStorage.getItem(key);
  if (
    storedToken &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      storedToken,
    )
  ) {
    return storedToken;
  }

  const token = window.crypto.randomUUID();
  window.localStorage.setItem(key, token);
  return token;
}

function getSavedAnswer(
  type: Activity["type"],
  response: Json | null,
): Json | null {
  if (!response || !isRecord(response)) {
    return null;
  }

  const key =
    type === "rating"
      ? "value"
      : type === "poll"
        ? "choice"
        : type === "ranking"
          ? "order"
          : "text";
  return response[key] ?? null;
}

function ParticipantActivityForm({
  activity,
  roomCode,
  participantToken,
  savedResponse,
  onSaved,
}: {
  activity: Activity;
  roomCode: string;
  participantToken: string;
  savedResponse: Json | null;
  onSaved: (payload: Json) => void;
}) {
  const options = getStringOptions(activity.options_json);
  const savedAnswer = getSavedAnswer(activity.type, savedResponse);
  const [rating, setRating] = useState<number | null>(() =>
    typeof savedAnswer === "number" ? savedAnswer : null,
  );
  const [selectedChoice, setSelectedChoice] = useState(() =>
    typeof savedAnswer === "string" ? savedAnswer : "",
  );
  const [textResponse, setTextResponse] = useState(() =>
    activity.type === "open_text" && typeof savedAnswer === "string"
      ? savedAnswer
      : "",
  );
  const [rankedOptions, setRankedOptions] = useState<string[]>(() => {
    if (
      activity.type === "ranking" &&
      Array.isArray(savedAnswer) &&
      savedAnswer.every((item): item is string => typeof item === "string") &&
      savedAnswer.length === options.length &&
      savedAnswer.every((item) => options.includes(item))
    ) {
      return savedAnswer;
    }
    return options;
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function moveRankedOption(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= rankedOptions.length) {
      return;
    }

    setRankedOptions((current) => {
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  }

  async function submitResponse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    let payload: Json;
    if (activity.type === "rating") {
      if (rating === null) {
        setMessage("Choose a rating before submitting.");
        return;
      }
      payload = { value: rating };
    } else if (activity.type === "poll") {
      if (!options.includes(selectedChoice)) {
        setMessage("Choose one of the listed options.");
        return;
      }
      payload = { choice: selectedChoice };
    } else if (activity.type === "ranking") {
      if (
        rankedOptions.length !== options.length ||
        new Set(rankedOptions).size !== options.length ||
        rankedOptions.some((option) => !options.includes(option))
      ) {
        setMessage("Rank all of the listed options.");
        return;
      }
      payload = { order: rankedOptions };
    } else {
      const cleanResponse = textResponse.trim();
      if (!cleanResponse) {
        setMessage("Enter a response before submitting.");
        return;
      }
      payload = { text: cleanResponse };
    }

    setIsSubmitting(true);
    setMessage("");
    setError("");

    try {
      const { error: submitError } = await createSupabaseBrowserClient().rpc(
        "submit_activity_response",
        {
          p_room_code: roomCode,
          p_anon_token: participantToken,
          p_activity_id: activity.id,
          p_payload_json: payload,
        },
      );
      if (submitError) {
        throw new Error(getSupabaseErrorMessage(submitError));
      }

      onSaved(payload);
      setMessage("Your response was submitted anonymously.");
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Could not submit your response.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 sm:p-7">
      <p className="text-sm font-semibold text-blue-700">
        Question {activity.order_index}
      </p>
      <h2 className="mt-2 text-xl font-bold sm:text-2xl">
        {activity.prompt_text}
      </h2>

      <form className="mt-6 flex flex-col gap-5" onSubmit={submitResponse}>
        {activity.type === "rating" ? (
          <fieldset>
            <legend className="mb-3 text-sm font-medium">
              Choose a rating from 1 to 5
            </legend>
            <div className="flex justify-between gap-2">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  aria-pressed={rating === value}
                  className={`flex size-12 items-center justify-center rounded-full border text-lg font-semibold ${
                    rating === value
                      ? "border-blue-700 bg-blue-700 text-white"
                      : "border-gray-300 bg-white text-gray-900"
                  }`}
                  key={value}
                  onClick={() => setRating(value)}
                  type="button"
                >
                  {value}
                </button>
              ))}
            </div>
          </fieldset>
        ) : activity.type === "poll" ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">
              Select one answer
            </legend>
            {options.map((option, index) => (
              <label
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-300 p-3"
                key={`${activity.id}-${index}`}
              >
                <input
                  checked={selectedChoice === option}
                  className="size-4 accent-blue-700"
                  name="poll-choice"
                  onChange={() => setSelectedChoice(option)}
                  required
                  type="radio"
                  value={option}
                />
                <span>{option}</span>
              </label>
            ))}
          </fieldset>
        ) : activity.type === "ranking" ? (
          <fieldset>
            <legend className="mb-3 text-sm font-medium">
              Rank the choices using the arrows
            </legend>
            <ol className="flex flex-col gap-2">
              {rankedOptions.map((option, index) => (
                <li
                  className="flex items-center gap-3 rounded-lg border border-gray-300 p-3"
                  key={`${activity.id}-${option}`}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-gray-400 text-sm font-semibold">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">{option}</span>
                  <button
                    aria-label={`Move ${option} up`}
                    className="rounded border border-gray-300 px-2 py-1 disabled:opacity-40"
                    disabled={index === 0}
                    onClick={() => moveRankedOption(index, -1)}
                    type="button"
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`Move ${option} down`}
                    className="rounded border border-gray-300 px-2 py-1 disabled:opacity-40"
                    disabled={index === rankedOptions.length - 1}
                    onClick={() => moveRankedOption(index, 1)}
                    type="button"
                  >
                    ↓
                  </button>
                </li>
              ))}
            </ol>
          </fieldset>
        ) : (
          <label className="flex flex-col gap-2 text-sm font-medium">
            Your response
            <textarea
              className="min-h-32 rounded-md border border-gray-300 bg-white px-3 py-2 text-base font-normal text-gray-900 placeholder:text-gray-500"
              maxLength={1000}
              onChange={(event) => setTextResponse(event.target.value)}
              placeholder="Share what you think..."
              required
              value={textResponse}
            />
          </label>
        )}

        {message && (
          <p
            aria-live="polite"
            className="rounded-md bg-green-50 p-3 text-sm text-green-900"
          >
            {message}
          </p>
        )}
        {error && (
          <p
            aria-live="polite"
            className="rounded-md bg-red-50 p-3 text-sm text-red-900"
          >
            {error}
          </p>
        )}
        <button
          className="rounded-md bg-blue-700 px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting
            ? "Submitting..."
            : savedResponse
              ? "Update response"
              : "Submit response"}
        </button>
      </form>
    </section>
  );
}

export default function ParticipantRoom({
  roomCode,
}: {
  roomCode: string;
}) {
  const normalizedCode = roomCode.trim().toUpperCase();
  const isValidRoomCode = /^[A-Z0-9]{6}$/.test(normalizedCode);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [participantToken, setParticipantToken] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isValidRoomCode) {
      return;
    }

    let isMounted = true;
    let isSyncing = false;
    let intervalId: number | undefined;

    async function syncRoom(token: string, join: boolean) {
      if (isSyncing) {
        return false;
      }
      isSyncing = true;

      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: roomError } = await supabase.rpc(
          join ? "join_activity_room" : "get_activity_room_state",
          { p_room_code: normalizedCode, p_anon_token: token },
        );
        if (roomError) {
          throw new Error(getSupabaseErrorMessage(roomError));
        }
        if (data === null) {
          throw new Error("The room did not return its current status.");
        }

        const nextState = parseRoomState(data);
        if (isMounted) {
          setRoomState(nextState);
          setError("");
          setIsLoading(false);
        }
        return true;
      } catch (syncError) {
        if (isMounted) {
          setError(
            syncError instanceof Error
              ? syncError.message
              : "Could not connect to this room.",
          );
          setIsLoading(false);
        }
        return false;
      } finally {
        isSyncing = false;
      }
    }

    async function joinAndPoll() {
      try {
        const token = getParticipantToken();
        if (isMounted) {
          setParticipantToken(token);
        }
        const joined = await syncRoom(token, true);
        if (joined && isMounted) {
          intervalId = window.setInterval(() => {
            void syncRoom(token, false);
          }, 2000);
        }
      } catch (joinError) {
        if (isMounted) {
          setError(
            joinError instanceof Error
              ? joinError.message
              : "This browser could not create an anonymous participant token.",
          );
          setIsLoading(false);
        }
      }
    }

    void joinAndPoll();

    return () => {
      isMounted = false;
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, [isValidRoomCode, normalizedCode]);

  if (!isValidRoomCode) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-5 px-5 py-10">
        <h1 className="text-2xl font-bold">Invalid room code</h1>
        <p className="rounded-md bg-red-50 p-4 text-red-900">
          Enter a six-character room code to join.
        </p>
        <Link className="font-semibold text-blue-700" href="/join">
          Return to join page
        </Link>
      </main>
    );
  }

  if (isLoading) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl items-center px-5 py-10">
        <p>Joining workshop...</p>
      </main>
    );
  }

  if (!roomState) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-5 px-5 py-10">
        <h1 className="text-2xl font-bold">Unable to join workshop</h1>
        <p aria-live="polite" className="rounded-md bg-red-50 p-4 text-red-900">
          {error}
        </p>
        <Link className="font-semibold text-blue-700" href="/join">
          Try another room code
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-5 px-5 py-8 sm:py-12">
      <header className="rounded-xl border border-gray-200 bg-white p-5">
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
          Anonymous participant
        </p>
        <h1 className="mt-2 text-2xl font-bold">{roomState.title}</h1>
        <p className="mt-2 text-sm text-gray-600">
          Your name is never requested. Your response is linked only to a
          random token stored on this device.
        </p>
      </header>

      {error && (
        <p
          aria-live="polite"
          className="rounded-md bg-red-50 p-4 text-sm text-red-900"
        >
          {error}
        </p>
      )}

      {roomState.status === "ended" ? (
        <section className="rounded-xl border border-gray-200 bg-white p-6">
          <h2 className="text-xl font-semibold">This workshop has ended</h2>
          <p className="mt-2 text-gray-600">
            Thanks for taking part. You can close this page.
          </p>
        </section>
      ) : !roomState.activity ? (
        <section className="rounded-xl border border-blue-200 bg-blue-50 p-6">
          <h2 className="text-xl font-semibold">You’re in the room</h2>
          <p className="mt-2 text-gray-700">
            Waiting for the host to start the first activity. This page will
            update automatically.
          </p>
        </section>
      ) : (
        <ParticipantActivityForm
          key={roomState.activity.id}
          activity={roomState.activity}
          onSaved={(payload) =>
            setRoomState((current) =>
              current ? { ...current, response: payload } : current,
            )
          }
          participantToken={participantToken}
          roomCode={normalizedCode}
          savedResponse={roomState.response}
        />
      )}
    </main>
  );
}
