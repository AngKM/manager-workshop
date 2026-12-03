"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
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

type QuestionMode = "host_paced" | "self_paced";

type ActivityResponse = {
  activity_id: string;
  payload_json: Json;
};

type RoomState = {
  session_id: string;
  title: string;
  status: "draft" | "live" | "ended";
  question_mode: QuestionMode;
  current_activity_id: string | null;
  total_activity_count: number;
  activities: Activity[];
  responses: ActivityResponse[];
  selected_activity_id: string | null;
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

function parseActivities(value: Json | undefined): Activity[] {
  if (!Array.isArray(value)) {
    throw new Error("The room returned an invalid question list.");
  }

  return value.map((item) => {
    const activity = parseActivity(item);
    if (!activity) {
      throw new Error("The room returned an invalid question.");
    }
    return activity;
  });
}

function parseResponses(value: Json | undefined): ActivityResponse[] {
  if (!Array.isArray(value)) {
    throw new Error("The room returned invalid participant responses.");
  }

  return value.map((item) => {
    if (!isRecord(item)) {
      throw new Error("The room returned an invalid participant response.");
    }
    const { activity_id, payload_json } = item;
    if (typeof activity_id !== "string" || payload_json === undefined) {
      throw new Error("The room returned an invalid participant response.");
    }
    return { activity_id, payload_json };
  });
}

function parseRoomState(value: Json): RoomState {
  if (!isRecord(value)) {
    throw new Error("The room returned an invalid response.");
  }

  const {
    session_id,
    title,
    status,
    question_mode,
    current_activity_id,
    total_activity_count,
  } = value;
  if (
    typeof session_id !== "string" ||
    typeof title !== "string" ||
    (status !== "draft" && status !== "live" && status !== "ended") ||
    (question_mode !== "host_paced" && question_mode !== "self_paced") ||
    (current_activity_id !== null &&
      typeof current_activity_id !== "string") ||
    typeof total_activity_count !== "number" ||
    !Number.isInteger(total_activity_count) ||
    total_activity_count < 0
  ) {
    throw new Error("The room returned an invalid response.");
  }

  return {
    session_id,
    title,
    status,
    question_mode,
    current_activity_id,
    total_activity_count,
    activities: parseActivities(value.activities),
    responses: parseResponses(value.responses),
    selected_activity_id: null,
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
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "pending" | "saving" | "saved"
  >("idle");
  const [error, setError] = useState("");
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveVersionRef = useRef(0);
  const textSaveTimerRef = useRef<number | null>(null);
  const textResponseRef = useRef(textResponse);
  const draggedIndexRef = useRef<number | null>(null);
  const dropIndexRef = useRef<number | null>(null);

  async function saveResponse(payload: Json) {
    const saveVersion = ++saveVersionRef.current;
    setSaveStatus("saving");
    setError("");

    const queuedSave = saveQueueRef.current
      .then(async () => {
        const { error: saveError } = await createSupabaseBrowserClient().rpc(
          "submit_activity_response",
          {
            p_room_code: roomCode,
            p_anon_token: participantToken,
            p_activity_id: activity.id,
            p_payload_json: payload,
          },
        );
        if (saveError) {
          throw new Error(getSupabaseErrorMessage(saveError));
        }

        onSaved(payload);
        if (saveVersion === saveVersionRef.current) {
          setSaveStatus("saved");
        }
      })
      .catch((saveError: unknown) => {
        if (saveVersion === saveVersionRef.current) {
          setError(
            saveError instanceof Error
              ? saveError.message
              : "Could not save your response.",
          );
          setSaveStatus("idle");
        }
      });

    saveQueueRef.current = queuedSave;
    return queuedSave;
  }

  const saveResponseRef = useRef(saveResponse);
  useEffect(() => {
    saveResponseRef.current = saveResponse;
  });

  useEffect(
    () => () => {
      if (textSaveTimerRef.current !== null) {
        window.clearTimeout(textSaveTimerRef.current);
        textSaveTimerRef.current = null;
        void saveResponseRef.current({
          text: textResponseRef.current.trim(),
        });
      }
    },
    [],
  );

  function reorderOptions(fromIndex: number, toIndex: number) {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= rankedOptions.length ||
      toIndex >= rankedOptions.length
    ) {
      return;
    }

    const nextOptions = [...rankedOptions];
    const [movedOption] = nextOptions.splice(fromIndex, 1);
    nextOptions.splice(toIndex, 0, movedOption);
    setRankedOptions(nextOptions);
    void saveResponse({ order: nextOptions });
  }

  function moveRankedOption(index: number, direction: -1 | 1) {
    reorderOptions(index, index + direction);
  }

  function updateDropIndex(event: PointerEvent<HTMLButtonElement>) {
    const row = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-ranking-index]");
    const nextIndex = row ? Number(row.dataset.rankingIndex) : null;
    if (
      nextIndex !== null &&
      Number.isInteger(nextIndex) &&
      nextIndex >= 0 &&
      nextIndex < rankedOptions.length
    ) {
      dropIndexRef.current = nextIndex;
      setDropIndex(nextIndex);
    }
  }

  function finishDragging(event: PointerEvent<HTMLButtonElement>) {
    updateDropIndex(event);
    const fromIndex = draggedIndexRef.current;
    const toIndex = dropIndexRef.current;
    draggedIndexRef.current = null;
    dropIndexRef.current = null;
    setDraggedIndex(null);
    setDropIndex(null);
    if (fromIndex !== null && toIndex !== null) {
      reorderOptions(fromIndex, toIndex);
    }
  }

  function scheduleTextSave(value: string) {
    textResponseRef.current = value;
    setTextResponse(value);
    if (textSaveTimerRef.current !== null) {
      window.clearTimeout(textSaveTimerRef.current);
    }

    if (!value.trim() && typeof savedAnswer !== "string") {
      setSaveStatus("idle");
      return;
    }

    setSaveStatus("pending");
    textSaveTimerRef.current = window.setTimeout(() => {
      textSaveTimerRef.current = null;
      void saveResponse({ text: textResponseRef.current.trim() });
    }, 500);
  }

  function flushTextSave() {
    if (textSaveTimerRef.current !== null) {
      window.clearTimeout(textSaveTimerRef.current);
      textSaveTimerRef.current = null;
      void saveResponse({ text: textResponseRef.current.trim() });
    }
  }

  return (
    <section aria-labelledby={`question-${activity.id}`} className="flex flex-col">
      <p className="num text-sm text-muted">Question {activity.order_index}</p>
      <h2
        className="mt-2 text-[1.625rem] font-semibold leading-[1.2] tracking-tight sm:text-3xl"
        id={`question-${activity.id}`}
      >
        {activity.prompt_text}
      </h2>

      <div className="mt-8 flex flex-col gap-5">
        {activity.type === "rating" ? (
          <fieldset>
            <legend className="mb-4 text-sm text-muted">
              Choose a rating from 1 to 5
            </legend>
            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  aria-pressed={rating === value}
                  className={`num flex aspect-square items-center justify-center rounded-2xl border text-xl font-medium transition-colors sm:text-2xl ${
                    rating === value
                      ? "border-ink bg-ink text-white"
                      : "border-line-strong bg-surface text-ink hover:border-ink/40"
                  }`}
                  key={value}
                  onClick={() => {
                    setRating(value);
                    void saveResponse({ value });
                  }}
                  type="button"
                >
                  {value}
                </button>
              ))}
            </div>
            <div className="mt-2 flex justify-between text-xs text-faint">
              <span>Low</span>
              <span>High</span>
            </div>
          </fieldset>
        ) : activity.type === "poll" ? (
          <fieldset className="flex flex-col gap-2.5">
            <legend className="mb-4 text-sm text-muted">Select one answer</legend>
            {options.map((option, index) => (
              <label
                className={`flex min-h-14 cursor-pointer items-center gap-3.5 rounded-2xl border px-4 py-3 text-[15px] transition-colors ${
                  selectedChoice === option
                    ? "border-ink bg-canvas"
                    : "border-line-strong hover:border-ink/40"
                }`}
                key={`${activity.id}-${index}`}
              >
                <input
                  checked={selectedChoice === option}
                  className="size-[18px] shrink-0 accent-[var(--ink)]"
                  name="poll-choice"
                  onChange={() => {
                    setSelectedChoice(option);
                    void saveResponse({ choice: option });
                  }}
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
            <legend className="mb-4 text-sm text-muted">
              Drag choices to rank them, or use the arrow controls
            </legend>
            <ol className="flex flex-col gap-2">
              {rankedOptions.map((option, index) => (
                <li
                  className={`flex min-h-14 items-center gap-3 rounded-2xl border bg-surface py-2 pl-2 pr-2.5 transition-colors ${
                    draggedIndex === index
                      ? "border-ink opacity-60"
                      : dropIndex === index
                        ? "border-ink bg-canvas"
                        : "border-line-strong"
                  }`}
                  data-ranking-index={index}
                  key={`${activity.id}-${option}`}
                >
                  <button
                    aria-label={`Drag ${option} to reorder`}
                    className="flex h-10 w-7 touch-none cursor-grab items-center justify-center rounded-lg text-lg text-faint hover:text-ink active:cursor-grabbing"
                    onPointerCancel={() => {
                      draggedIndexRef.current = null;
                      dropIndexRef.current = null;
                      setDraggedIndex(null);
                      setDropIndex(null);
                    }}
                    onPointerDown={(event) => {
                      if (event.button !== 0) {
                        return;
                      }
                      draggedIndexRef.current = index;
                      dropIndexRef.current = index;
                      setDraggedIndex(index);
                      setDropIndex(index);
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      if (draggedIndexRef.current !== null) {
                        updateDropIndex(event);
                      }
                    }}
                    onPointerUp={finishDragging}
                    type="button"
                  >
                    ⠿
                  </button>
                  <span className="num flex size-7 shrink-0 items-center justify-center rounded-full bg-canvas text-sm font-medium">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1 text-[15px]">{option}</span>
                  <button
                    aria-label={`Move ${option} up`}
                    className="btn btn-ghost btn-icon"
                    disabled={index === 0}
                    onClick={() => moveRankedOption(index, -1)}
                    type="button"
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`Move ${option} down`}
                    className="btn btn-ghost btn-icon"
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
          <label className="flex flex-col gap-3">
            <span className="text-sm text-muted">Your response</span>
            <textarea
              className="min-h-44 w-full resize-y rounded-2xl border border-line-strong bg-surface px-4 py-3.5 text-base leading-relaxed text-ink outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-ink focus:shadow-[0_0_0_4px_rgb(27_29_34/0.06)]"
              maxLength={1000}
              onBlur={flushTextSave}
              onChange={(event) => scheduleTextSave(event.target.value)}
              placeholder="Share what you think..."
              value={textResponse}
            />
          </label>
        )}

        <p aria-live="polite" className="flex items-center gap-2 text-sm text-faint">
          {saveStatus === "saved" && (
            <svg aria-hidden className="text-strength" fill="none" height="14" viewBox="0 0 16 16" width="14">
              <path d="M3 8.5l3.2 3L13 4.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
            </svg>
          )}
          {saveStatus === "pending" || saveStatus === "saving"
            ? "Saving your response..."
            : saveStatus === "saved"
              ? "Response saved automatically."
              : "Your response saves automatically as you answer."}
        </p>
        {error && (
          <p aria-live="polite" className="notice notice-error">
            {error}
          </p>
        )}
      </div>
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
          setRoomState((current) => {
            const hostAdvanced =
              current?.current_activity_id !== nextState.current_activity_id;
            const shouldFollowHost =
              nextState.question_mode === "host_paced" &&
              hostAdvanced &&
              nextState.current_activity_id !== null;
            const previousSelection = current?.selected_activity_id ?? null;
            const previousSelectionIsAvailable = nextState.activities.some(
              (activity) => activity.id === previousSelection,
            );
            const latestQuestionIsAvailable =
              nextState.current_activity_id !== null &&
              nextState.activities.some(
                (activity) =>
                  activity.id === nextState.current_activity_id,
              );
            let selection: string | null;
            if (shouldFollowHost) {
              selection = nextState.current_activity_id;
            } else if (previousSelectionIsAvailable) {
              selection = previousSelection;
            } else if (latestQuestionIsAvailable) {
              selection = nextState.current_activity_id;
            } else {
              selection = nextState.activities[0]?.id ?? null;
            }

            return { ...nextState, selected_activity_id: selection };
          });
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
      <main className="flex min-h-[100dvh] flex-col items-center justify-center px-6 py-12 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Invalid room code</h1>
        <p className="mt-2 max-w-xs text-[15px] text-muted">
          Enter a six-character room code to join.
        </p>
        <Link className="btn btn-dark mt-8 h-11 rounded-xl px-5" href="/join">
          Return to join page
        </Link>
      </main>
    );
  }

  if (isLoading) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center px-6">
        <p className="text-sm text-muted">Joining workshop...</p>
      </main>
    );
  }

  if (!roomState) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center px-6 py-12 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          Unable to join workshop
        </h1>
        <p aria-live="polite" className="mt-2 max-w-sm text-[15px] text-muted">
          {error}
        </p>
        <Link className="btn btn-dark mt-8 h-11 rounded-xl px-5" href="/join">
          Try another room code
        </Link>
      </main>
    );
  }

  const selectedActivity =
    roomState.activities.find(
      (activity) => activity.id === roomState.selected_activity_id,
    ) ?? null;
  const selectedResponse =
    selectedActivity === null
      ? null
      : (roomState.responses.find(
          (response) => response.activity_id === selectedActivity.id,
        )?.payload_json ?? null);
  const answeredCount = roomState.responses.length;

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col px-6">
      <header className="flex items-center justify-between gap-4 pb-2 pt-6">
        <h1 className="min-w-0 truncate text-sm font-medium text-ink-2">
          {roomState.title}
        </h1>
        <span
          className="flex shrink-0 items-center gap-1.5 text-xs text-faint"
          title="Your name is never requested. Your response is linked only to a random token stored on this device."
        >
          <svg aria-hidden fill="none" height="12" viewBox="0 0 16 16" width="12">
            <rect height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" width="10" x="3" y="7" />
            <path d="M5.5 7V5a2.5 2.5 0 015 0v2" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          Anonymous
        </span>
      </header>

      {error && (
        <p aria-live="polite" className="notice notice-error mt-4">
          {error}
        </p>
      )}

      <div className="flex flex-1 flex-col justify-center py-10">
        {roomState.status === "ended" ? (
          <section className="text-center">
            <span className="mx-auto grid size-14 place-items-center rounded-full bg-strength-soft text-strength">
              <svg aria-hidden fill="none" height="24" viewBox="0 0 16 16" width="24">
                <path d="M3 8.5l3.2 3L13 4.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
              </svg>
            </span>
            <h2 className="mt-6 text-2xl font-semibold tracking-tight">
              This workshop has ended
            </h2>
            <p className="mt-2 text-[15px] text-muted">
              Thanks for taking part. You can close this page.
            </p>
          </section>
        ) : !selectedActivity ? (
          <section className="text-center">
            <span className="relative mx-auto flex size-3">
              <span className="absolute inline-flex size-full rounded-full bg-strength opacity-60 motion-safe:animate-ping" />
              <span className="relative inline-flex size-3 rounded-full bg-strength" />
            </span>
            <h2 className="mt-6 text-2xl font-semibold tracking-tight">
              You’re in the room
            </h2>
            <p className="mx-auto mt-2 max-w-xs text-[15px] leading-relaxed text-muted">
              Waiting for the host to start the first activity. This page will
              update automatically.
            </p>
            <p className="mx-auto mt-10 max-w-xs text-xs leading-relaxed text-faint">
              Your name is never requested. Your response is linked only to a
              random token stored on this device.
            </p>
          </section>
        ) : (
          <ParticipantActivityForm
            key={selectedActivity.id}
            activity={selectedActivity}
            onSaved={(payload) =>
              setRoomState((current) => {
                if (!current) {
                  return current;
                }
                const nextResponse = {
                  activity_id: selectedActivity.id,
                  payload_json: payload,
                };
                return {
                  ...current,
                  responses: [
                    ...current.responses.filter(
                      (response) =>
                        response.activity_id !== selectedActivity.id,
                    ),
                    nextResponse,
                  ],
                };
              })
            }
            participantToken={participantToken}
            roomCode={normalizedCode}
            savedResponse={selectedResponse}
          />
        )}
      </div>

      {roomState.status === "live" && roomState.total_activity_count > 0 && (
        <nav
          aria-label="Question navigation"
          className="sticky bottom-0 z-10 -mx-6 mt-auto border-t border-line bg-surface/90 px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-ink-2">Questions</p>
            <p className="num text-xs text-faint">
              {answeredCount} of {roomState.total_activity_count} answered
            </p>
          </div>
          <div className="mt-2.5 flex gap-2 overflow-x-auto pb-1">
            {Array.from(
              { length: roomState.total_activity_count },
              (_, index) => {
                const orderIndex = index + 1;
                const activity = roomState.activities.find(
                  (item) => item.order_index === orderIndex,
                );
                const isAnswered = roomState.responses.some(
                  (response) => response.activity_id === activity?.id,
                );
                const isSelected =
                  activity?.id === roomState.selected_activity_id;
                const statusClass = isAnswered
                  ? "border-ink bg-ink text-white"
                  : activity
                    ? "border-line-strong bg-surface text-ink"
                    : "border-dashed border-line-strong bg-surface text-faint";

                return (
                  <button
                    aria-current={isSelected ? "step" : undefined}
                    aria-label={`Question ${orderIndex}, ${
                      isAnswered ? "answered" : "not answered"
                    }${isSelected ? ", selected" : ""}${
                      activity ? "" : ", locked until the host advances"
                    }`}
                    className={`num size-10 shrink-0 rounded-full border text-sm font-medium transition-shadow disabled:cursor-not-allowed ${statusClass} ${
                      isSelected
                        ? "ring-2 ring-accent ring-offset-2 ring-offset-surface"
                        : ""
                    }`}
                    disabled={!activity}
                    key={orderIndex}
                    onClick={() => {
                      if (activity) {
                        setRoomState((current) =>
                          current
                            ? {
                                ...current,
                                selected_activity_id: activity.id,
                              }
                            : current,
                        );
                      }
                    }}
                    type="button"
                  >
                    {orderIndex}
                  </button>
                );
              },
            )}
          </div>
        </nav>
      )}
    </main>
  );
}
