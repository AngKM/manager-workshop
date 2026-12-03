"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { QRCodeSVG } from "qrcode.react";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";
import { useHostUser } from "@/lib/supabase/use-host-user";

type Workshop = {
  id: string;
  title: string;
  room_code: string;
  status: "draft" | "live" | "ended";
  current_activity_id: string | null;
  current_room_run_id: string | null;
};

type Activity = {
  id: string;
  order_index: number;
  type: "rating" | "poll" | "ranking" | "open_text";
  prompt_text: string;
  category: "strength" | "weakness" | "blocker";
  options_json: Json;
};

type QuestionDraft = {
  prompt_text: string;
  type: Activity["type"];
  category: Activity["category"];
  options_json: Json;
};

const questionTypes: { value: Activity["type"]; label: string }[] = [
  { value: "open_text", label: "Open response" },
  { value: "rating", label: "Rating scale" },
  { value: "poll", label: "Multiple choice" },
  { value: "ranking", label: "Rank choices" },
];

const categories: { value: Activity["category"]; label: string }[] = [
  { value: "strength", label: "Strength" },
  { value: "weakness", label: "Challenge" },
  { value: "blocker", label: "Organizational blocker" },
];

function getStringOptions(value: Json) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((option): option is string => typeof option === "string");
}

function parseOpenedRoom(value: Json) {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    typeof value.room_code !== "string" ||
    typeof value.room_run_id !== "string"
  ) {
    throw new Error("The server returned invalid room details.");
  }

  return { roomCode: value.room_code, roomRunId: value.room_run_id };
}

function QuestionForm({
  activity,
  formKey,
  isSaving,
  onCancel,
  onSave,
}: {
  activity?: Activity;
  formKey: string;
  isSaving: boolean;
  onCancel?: () => void;
  onSave: (draft: QuestionDraft, activityId?: string) => Promise<boolean>;
}) {
  const [promptText, setPromptText] = useState(activity?.prompt_text ?? "");
  const [questionType, setQuestionType] = useState<Activity["type"]>(
    activity?.type ?? "open_text",
  );
  const [category, setCategory] = useState<Activity["category"]>(
    activity?.category ?? "weakness",
  );
  const initialOptions = activity
    ? getStringOptions(activity.options_json)
    : [];
  const [options, setOptions] = useState(
    initialOptions.length > 0 ? initialOptions : ["", ""],
  );
  const [validationMessage, setValidationMessage] = useState("");
  const needsOptions = questionType === "poll" || questionType === "ranking";
  const idPrefix = activity ? `activity-${activity.id}` : `new-${formKey}`;

  function moveOption(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= options.length) {
      return;
    }

    setOptions((current) => {
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  }

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationMessage("");

    const cleanOptions = options.map((option) => option.trim()).filter(Boolean);
    if (needsOptions && cleanOptions.length < 2) {
      setValidationMessage("Add at least two answer choices.");
      return;
    }

    if (
      needsOptions &&
      new Set(cleanOptions.map((option) => option.toLocaleLowerCase())).size !==
        cleanOptions.length
    ) {
      setValidationMessage("Each answer choice must be unique.");
      return;
    }

    const optionsJson: Json =
      questionType === "rating"
        ? { min: 1, max: 5 }
        : needsOptions
          ? cleanOptions
          : [];

    await onSave(
      {
        prompt_text: promptText.trim(),
        type: questionType,
        category,
        options_json: optionsJson,
      },
      activity?.id,
    );
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submitQuestion}>
      <label
        className="flex flex-col gap-2 text-sm font-medium"
        htmlFor={`${idPrefix}-prompt`}
      >
        Question
        <textarea
          autoFocus={Boolean(activity)}
          className="min-h-24 rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900 placeholder:text-gray-500"
          id={`${idPrefix}-prompt`}
          maxLength={1000}
          onChange={(event) => setPromptText(event.target.value)}
          placeholder="What feels hardest about leading your team?"
          required
          value={promptText}
        />
        <span className="text-right text-xs font-normal text-gray-500">
          {promptText.length}/1000
        </span>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label
          className="flex flex-col gap-2 text-sm font-medium"
          htmlFor={`${idPrefix}-type`}
        >
          Answer format
          <select
            className="rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900"
            id={`${idPrefix}-type`}
            onChange={(event) =>
              setQuestionType(event.target.value as Activity["type"])
            }
            value={questionType}
          >
            {questionTypes.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </label>

        <label
          className="flex flex-col gap-2 text-sm font-medium"
          htmlFor={`${idPrefix}-category`}
        >
          Insight category
          <select
            className="rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900"
            id={`${idPrefix}-category`}
            onChange={(event) =>
              setCategory(event.target.value as Activity["category"])
            }
            value={category}
          >
            {categories.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {questionType === "rating" && (
        <p className="rounded-md bg-blue-50 p-3 text-sm text-blue-900">
          Participants will answer on a 1–5 scale.
        </p>
      )}

      {questionType === "open_text" && (
        <p className="rounded-md bg-blue-50 p-3 text-sm text-blue-900">
          Participants can enter a written response.
        </p>
      )}

      {needsOptions && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-medium">Answer choices</legend>
          <p className="text-xs text-gray-600">
            {questionType === "ranking"
              ? "Arrange choices in the order participants should see them."
              : "Participants can select one choice."}
          </p>
          {options.map((option, index) => (
            <div className="flex items-center gap-2" key={`${idPrefix}-${index}`}>
              <span
                aria-hidden="true"
                className={`flex size-5 shrink-0 items-center justify-center rounded-full border border-gray-400 text-xs text-gray-600 ${
                  questionType === "ranking" ? "font-semibold" : ""
                }`}
              >
                {questionType === "ranking" ? index + 1 : ""}
              </span>
              <label
                className="sr-only"
                htmlFor={`${idPrefix}-choice-${index}`}
              >
                Choice {index + 1}
              </label>
              <input
                className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900 placeholder:text-gray-500"
                id={`${idPrefix}-choice-${index}`}
                maxLength={120}
                onChange={(event) =>
                  setOptions((current) =>
                    current.map((value, itemIndex) =>
                      itemIndex === index ? event.target.value : value,
                    ),
                  )
                }
                placeholder={`Choice ${index + 1}`}
                required
                value={option}
              />
              <button
                aria-label={`Move choice ${index + 1} up`}
                className="rounded-md border border-gray-300 px-2 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                disabled={index === 0}
                onClick={() => moveOption(index, -1)}
                type="button"
              >
                ↑
              </button>
              <button
                aria-label={`Move choice ${index + 1} down`}
                className="rounded-md border border-gray-300 px-2 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                disabled={index === options.length - 1}
                onClick={() => moveOption(index, 1)}
                type="button"
              >
                ↓
              </button>
              <button
                aria-label={`Remove choice ${index + 1}`}
                className="rounded-md border border-gray-300 px-2 py-2 text-sm text-gray-700 disabled:cursor-not-allowed disabled:opacity-40"
                disabled={options.length <= 2}
                onClick={() =>
                  setOptions((current) =>
                    current.filter((_, itemIndex) => itemIndex !== index),
                  )
                }
                type="button"
              >
                Remove
              </button>
            </div>
          ))}
          <button
            className="w-fit text-sm font-semibold text-blue-700"
            onClick={() => setOptions((current) => [...current, ""])}
            type="button"
          >
            + Add another choice
          </button>
        </fieldset>
      )}

      {validationMessage && (
        <p aria-live="polite" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {validationMessage}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isSaving}
          type="submit"
        >
          {isSaving
            ? "Saving..."
            : activity
              ? "Save changes"
              : "Add question"}
        </button>
        {onCancel && (
          <button
            className="rounded-md border border-gray-300 px-4 py-2 font-semibold"
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export default function WorkshopEditor({
  workshopId,
}: {
  workshopId: string;
}) {
  const router = useRouter();
  const addQuestionSectionRef = useRef<HTMLElement>(null);
  const { user, isLoading: isAuthLoading } = useHostUser();
  const [workshop, setWorkshop] = useState<Workshop | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadedForKey, setLoadedForKey] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isReordering, setIsReordering] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draggedActivityId, setDraggedActivityId] = useState<string | null>(
    null,
  );
  const [activeDropIndex, setActiveDropIndex] = useState<number | null>(null);
  const [newFormKey, setNewFormKey] = useState(0);
  const [message, setMessage] = useState("");
  const [participantCount, setParticipantCount] = useState<number | null>(null);
  const [participantCountError, setParticipantCountError] = useState("");
  const [isRoomActionPending, setIsRoomActionPending] = useState(false);

  const userId = user?.id;
  const siteOrigin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const canEditActivities =
    workshop?.status === "draft" ||
    (workshop?.status === "live" && workshop.current_activity_id === null);

  useEffect(() => {
    if (isAuthLoading || user) {
      return;
    }

    router.replace("/host");
  }, [isAuthLoading, router, user]);

  useEffect(() => {
    if (!userId) {
      return;
    }

    const loadKey = `${userId}:${workshopId}`;
    let isMounted = true;

    async function loadWorkshop() {
      try {
        const supabase = createSupabaseBrowserClient();
        const [workshopResult, activityResult] = await Promise.all([
          supabase
            .from("sessions")
            .select(
              "id, title, room_code, status, current_activity_id, current_room_run_id",
            )
            .eq("id", workshopId)
            .maybeSingle(),
          supabase
            .from("activities")
            .select(
              "id, order_index, type, prompt_text, category, options_json",
            )
            .eq("session_id", workshopId)
            .order("order_index", { ascending: true }),
        ]);

        if (workshopResult.error) {
          throw new Error(getSupabaseErrorMessage(workshopResult.error));
        }
        if (activityResult.error) {
          throw new Error(getSupabaseErrorMessage(activityResult.error));
        }
        if (!workshopResult.data) {
          throw new Error("Workshop not found or you do not have access.");
        }

        if (isMounted) {
          setWorkshop(workshopResult.data);
          setActivities(activityResult.data);
          setLoadedForKey(loadKey);
        }
      } catch (error) {
        if (isMounted) {
          setMessage(
            error instanceof Error ? error.message : "Could not load workshop.",
          );
          setLoadedForKey(loadKey);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadWorkshop();

    return () => {
      isMounted = false;
    };
  }, [userId, workshopId]);

  useEffect(() => {
    const roomRunId = workshop?.current_room_run_id;
    if (
      !userId ||
      workshop?.status !== "live" ||
      typeof roomRunId !== "string"
    ) {
      return;
    }
    const activeRoomRunId: string = roomRunId;

    let isMounted = true;

    async function loadParticipantCount() {
      try {
        const { count, error } = await createSupabaseBrowserClient()
          .from("participants")
          .select("id", { count: "exact", head: true })
          .eq("room_run_id", activeRoomRunId);

        if (error) {
          throw new Error(getSupabaseErrorMessage(error));
        }
        if (count === null) {
          throw new Error("The participant count was not returned.");
        }

        if (isMounted) {
          setParticipantCount(count);
          setParticipantCountError("");
        }
      } catch (error) {
        if (isMounted) {
          setParticipantCountError(
            error instanceof Error
              ? error.message
              : "Could not load participant count.",
          );
        }
      }
    }

    void loadParticipantCount();
    const intervalId = window.setInterval(() => {
      void loadParticipantCount();
    }, 2000);

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, [userId, workshop?.current_room_run_id, workshop?.status, workshopId]);

  async function saveQuestion(draft: QuestionDraft, activityId?: string) {
    if (!canEditActivities) {
      setMessage("Questions cannot be changed after an activity starts.");
      return false;
    }

    setIsSaving(true);
    setMessage("");

    try {
      const supabase = createSupabaseBrowserClient();
      if (activityId) {
        const { data, error } = await supabase
          .from("activities")
          .update(draft)
          .eq("id", activityId)
          .eq("session_id", workshopId)
          .select(
            "id, order_index, type, prompt_text, category, options_json",
          )
          .single();

        if (error) {
          throw new Error(getSupabaseErrorMessage(error));
        }

        setActivities((current) =>
          current.map((activity) =>
            activity.id === activityId ? data : activity,
          ),
        );
        setEditingId(null);
        setMessage("Question updated.");
      } else {
        const nextOrder =
          Math.max(0, ...activities.map((activity) => activity.order_index)) + 1;
        const { data, error } = await supabase
          .from("activities")
          .insert({
            session_id: workshopId,
            order_index: nextOrder,
            ...draft,
          })
          .select(
            "id, order_index, type, prompt_text, category, options_json",
          )
          .single();

        if (error) {
          throw new Error(getSupabaseErrorMessage(error));
        }

        setActivities((current) =>
          [...current, data].sort((a, b) => a.order_index - b.order_index),
        );
        setNewFormKey((current) => current + 1);
        setMessage("Question added to the activity plan.");
      }

      return true;
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save the question.",
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function openRoom() {
    setIsRoomActionPending(true);
    setMessage("");

    try {
      const { data, error } = await createSupabaseBrowserClient().rpc(
        "open_activity_room",
        { p_session_id: workshopId },
      );
      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }
      const { roomCode, roomRunId } = parseOpenedRoom(data);
      if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
        throw new Error("The server returned an invalid room code.");
      }

      setWorkshop((current) =>
        current
          ? {
              ...current,
              room_code: roomCode,
              status: "live",
              current_activity_id: null,
              current_room_run_id: roomRunId,
            }
          : current,
      );
      setParticipantCount(0);
      setParticipantCountError("");
      setMessage("New room opened. Share the code or QR with participants.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not open participant room.",
      );
    } finally {
      setIsRoomActionPending(false);
    }
  }

  async function startRoomActivity(activityId: string) {
    setIsRoomActionPending(true);
    setMessage("");

    try {
      const { error } = await createSupabaseBrowserClient().rpc(
        "start_room_activity",
        { p_session_id: workshopId, p_activity_id: activityId },
      );
      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      setWorkshop((current) =>
        current
          ? { ...current, current_activity_id: activityId }
          : current,
      );
      setMessage("Activity started. Participants can now respond.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not start activity.",
      );
    } finally {
      setIsRoomActionPending(false);
    }
  }

  async function endRoom() {
    setIsRoomActionPending(true);
    setMessage("");

    try {
      const { error } = await createSupabaseBrowserClient().rpc(
        "end_activity_room",
        { p_session_id: workshopId },
      );
      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      setWorkshop((current) =>
        current
          ? {
              ...current,
              status: "ended",
              current_activity_id: null,
            }
          : current,
      );
      setMessage("Room ended. Its results are saved separately.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not end participant room.",
      );
    } finally {
      setIsRoomActionPending(false);
    }
  }

  async function reorderQuestions(sourceId: string, dropIndex: number) {
    if (!canEditActivities) {
      setMessage("Questions cannot be reordered after an activity starts.");
      return;
    }
    const sourceIndex = activities.findIndex(
      (activity) => activity.id === sourceId,
    );
    const insertionIndex =
      dropIndex > sourceIndex ? dropIndex - 1 : dropIndex;
    if (
      sourceIndex < 0 ||
      dropIndex < 0 ||
      dropIndex > activities.length ||
      insertionIndex === sourceIndex ||
      isReordering
    ) {
      return;
    }

    const reordered = [...activities];
    const [movedActivity] = reordered.splice(sourceIndex, 1);
    reordered.splice(insertionIndex, 0, movedActivity);
    setIsReordering(true);
    setMessage("");

    try {
      const { error } = await createSupabaseBrowserClient().rpc(
        "reorder_activities",
        {
          p_session_id: workshopId,
          p_activity_ids: reordered.map((activity) => activity.id),
        },
      );

      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      setActivities(
        reordered.map((activity, order) => ({
          ...activity,
          order_index: order + 1,
        })),
      );
      setMessage("Question order saved.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not reorder questions.",
      );
    } finally {
      setIsReordering(false);
    }
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= activities.length) {
      return;
    }

    const dropIndex = direction < 0 ? targetIndex : targetIndex + 1;
    void reorderQuestions(activities[index].id, dropIndex);
  }

  function renderDropSlot(slotIndex: number) {
    return (
      <li
        aria-hidden="true"
        className="list-none"
        key={`drop-slot-${slotIndex}`}
        onDragOver={(event) => {
          if (!draggedActivityId || isReordering) {
            return;
          }

          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setActiveDropIndex(slotIndex);
        }}
        onDrop={(event) => {
          event.preventDefault();
          const sourceId =
            event.dataTransfer.getData("text/plain") || draggedActivityId;
          setDraggedActivityId(null);
          setActiveDropIndex(null);
          if (sourceId) {
            void reorderQuestions(sourceId, slotIndex);
          }
        }}
      >
        {activeDropIndex === slotIndex ? (
          <div className="my-1 h-1.5 rounded-full bg-blue-600 shadow-sm" />
        ) : (
          <div
            className={`my-1 h-3 rounded-md transition-colors ${
              draggedActivityId
                ? "border border-dashed border-blue-200 bg-blue-50/50"
                : ""
            }`}
          />
        )}
      </li>
    );
  }

  async function deleteQuestion(activity: Activity) {
    if (!canEditActivities) {
      setMessage("Questions cannot be deleted after an activity starts.");
      return;
    }

    if (
      !window.confirm(
        "Delete this question? Any responses to it will also be deleted.",
      )
    ) {
      return;
    }

    setDeletingId(activity.id);
    setMessage("");

    try {
      const { error } = await createSupabaseBrowserClient()
        .from("activities")
        .delete()
        .eq("id", activity.id)
        .eq("session_id", workshopId);

      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      setActivities((current) =>
        current.filter((item) => item.id !== activity.id),
      );
      if (editingId === activity.id) {
        setEditingId(null);
      }
      setMessage("Question deleted.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not delete the question.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function signOut() {
    try {
      const { error } = await createSupabaseBrowserClient().auth.signOut();
      if (error) {
        throw error;
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sign out.");
    }
  }

  if (
    isAuthLoading ||
    isLoading ||
    loadedForKey !== `${user?.id ?? ""}:${workshopId}`
  ) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-4xl items-center px-6 py-12">
        <p>Loading workshop...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-4xl items-center px-6 py-12">
        <p>Returning to host sign in...</p>
      </main>
    );
  }

  if (!workshop) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-5 px-6 py-12">
        <Link className="font-semibold text-blue-700" href="/host">
          ← All workshops
        </Link>
        <p aria-live="polite" className="rounded-md bg-gray-100 p-4">
          {message || "Workshop not found or you do not have access."}
        </p>
      </main>
    );
  }

  const currentActivityIndex = activities.findIndex(
    (activity) => activity.id === workshop.current_activity_id,
  );
  const nextActivityIndex = workshop.current_activity_id
    ? currentActivityIndex + 1
    : 0;
  const nextActivity = activities[nextActivityIndex];
  const joinUrl =
    siteOrigin && workshop.status === "live"
      ? `${siteOrigin}/join?code=${encodeURIComponent(workshop.room_code)}`
      : "";

  return (
    <main className="mx-auto flex h-[100dvh] w-full max-w-5xl flex-col gap-4 overflow-hidden px-4 py-4 sm:px-6 sm:py-6">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-blue-700" href="/host">
            ← All workshops
          </Link>
          <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-blue-700">
            {workshop.status === "draft"
              ? "Workshop preparation"
              : workshop.status === "live"
                ? "Live activity room"
                : "Workshop ended"}
          </p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">
            {workshop.title}
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            {workshop.status === "live" ? (
              <>
                Join code: <strong>{workshop.room_code}</strong> · Live
              </>
            ) : (
              <span className="capitalize">{workshop.status}</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-gray-600 sm:inline">
            {user.email}
          </span>
          <button
            className="rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold"
            onClick={signOut}
            type="button"
          >
            Sign out
          </button>
        </div>
      </header>

      <div
        aria-label="Workshop editor"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-gray-200 bg-white p-4 sm:p-6"
        onDragOver={(event) => {
          if (!draggedActivityId || isReordering) {
            return;
          }

          const container = event.currentTarget;
          const bounds = container.getBoundingClientRect();
          const edgeSize = Math.min(80, bounds.height / 4);

          if (event.clientY < bounds.top + edgeSize) {
            container.scrollTop -= 16;
          } else if (event.clientY > bounds.bottom - edgeSize) {
            container.scrollTop += 16;
          }
        }}
        role="region"
      >
        {message && (
          <p
            aria-live="polite"
            className="mb-5 break-words rounded-md bg-gray-100 p-3 text-sm"
          >
            {message}
          </p>
        )}

        {(workshop.status === "draft" || workshop.status === "ended") && (
          <section
            aria-labelledby="participant-room-heading"
            className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-blue-200 bg-blue-50 p-4"
          >
            <div>
              <h2
                className="text-lg font-semibold"
                id="participant-room-heading"
              >
                {workshop.status === "draft"
                  ? "Participant room"
                  : "Start another room"}
              </h2>
              <p className="mt-1 text-sm text-gray-700">
                {workshop.status === "draft"
                  ? "Open the room to generate a six-character join code and QR. Participants will wait here until you start an activity."
                  : "Start a fresh room with a new code. Previous room responses remain saved separately."}
              </p>
            </div>
            <button
              className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isRoomActionPending}
              onClick={() => void openRoom()}
              type="button"
            >
              {isRoomActionPending
                ? "Opening room..."
                : workshop.status === "draft"
                  ? "Start Participant Room"
                  : "Start New Room"}
            </button>
          </section>
        )}

        {workshop.status === "live" && (
          <section
            aria-labelledby="participant-room-heading"
            className="mb-6 rounded-lg border border-blue-200 bg-blue-50 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div>
                <h2
                  className="text-lg font-semibold"
                  id="participant-room-heading"
                >
                  Participant room is open
                </h2>
                <p className="mt-2 text-sm text-gray-700">Join code</p>
                <p className="text-4xl font-bold tracking-[0.2em] text-blue-900">
                  {workshop.room_code}
                </p>
                <p aria-live="polite" className="mt-3 font-semibold">
                  {participantCountError ||
                    (participantCount === null
                      ? "Loading participant count..."
                      : `${participantCount} ${
                          participantCount === 1 ? "person" : "people"
                        } joined`)}
                </p>
                {joinUrl && (
                  <a
                    className="mt-2 inline-block text-sm font-semibold text-blue-800 underline"
                    href={joinUrl}
                  >
                    Open participant join page
                  </a>
                )}
              </div>
              {joinUrl ? (
                <QRCodeSVG
                  className="rounded-md border border-gray-200 bg-white p-2"
                  includeMargin
                  size={176}
                  title="Scan to join the workshop"
                  value={joinUrl}
                />
              ) : (
                <p className="text-sm text-gray-600">Preparing QR code...</p>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-blue-200 pt-4">
              {workshop.current_activity_id && currentActivityIndex >= 0 ? (
                <p className="mr-auto text-sm text-gray-700">
                  Now running:{" "}
                  <strong>
                    {currentActivityIndex + 1}.{" "}
                    {activities[currentActivityIndex].prompt_text}
                  </strong>
                </p>
              ) : (
                <p className="mr-auto text-sm text-gray-700">
                  Participants are waiting for you to start an activity.
                </p>
              )}
              {nextActivity ? (
                <button
                  className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isRoomActionPending}
                  onClick={() => void startRoomActivity(nextActivity.id)}
                  type="button"
                >
                  {isRoomActionPending
                    ? "Starting..."
                    : workshop.current_activity_id
                      ? "Start next activity"
                      : "Start first activity"}
                </button>
              ) : (
                <p className="text-sm text-gray-700">
                  {activities.length === 0
                    ? "Add a question before starting the first activity."
                    : "All activities are complete."}
                </p>
              )}
              <button
                className="rounded-md border border-red-300 px-4 py-2 font-semibold text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isRoomActionPending}
                onClick={() => void endRoom()}
                type="button"
              >
                {isRoomActionPending ? "Working..." : "End room"}
              </button>
            </div>
          </section>
        )}

        {workshop.status === "ended" && (
          <section
            aria-labelledby="participant-room-heading"
            className="mb-6 rounded-lg border border-gray-200 bg-gray-50 p-4"
          >
            <h2
              className="text-lg font-semibold"
              id="participant-room-heading"
            >
              Participant room ended
            </h2>
            <p className="mt-1 text-sm text-gray-700">
              Participants can no longer join or submit responses. The next
              room will have a new code and separate results.
            </p>
          </section>
        )}

        <section aria-labelledby="activity-plan-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold" id="activity-plan-heading">
                Activity plan
              </h2>
              <p className="mt-1 text-sm text-gray-600">
                {activities.length}{" "}
                {activities.length === 1 ? "question" : "questions"} ·{" "}
                {canEditActivities
                  ? "Drag a card between questions, or use the arrow controls."
                  : "The activity plan is locked while a question is running."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {isReordering && (
                <span className="text-sm text-gray-600">
                  Saving order...
                </span>
              )}
              {canEditActivities && (
                <button
                  className="rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                  onClick={() =>
                    addQuestionSectionRef.current?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    })
                  }
                  type="button"
                >
                  + Add question
                </button>
              )}
            </div>
          </div>

          {activities.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-gray-300 p-5">
              <p className="font-medium">Your activity plan is empty.</p>
              <p className="mt-1 text-sm text-gray-600">
                Add your first question below.
              </p>
            </div>
          ) : (
            <ol className="mt-4 flex flex-col gap-3">
              {activities.map((activity, index) => (
                <Fragment key={activity.id}>
                  {draggedActivityId && renderDropSlot(index)}
                  <li
                    className={`cursor-grab rounded-lg border border-gray-200 p-4 transition-opacity active:cursor-grabbing ${
                      draggedActivityId === activity.id ? "opacity-40" : ""
                    }`}
                    data-activity-id={activity.id}
                    draggable={
                      canEditActivities &&
                      editingId === null &&
                      !isReordering &&
                      !isSaving
                    }
                    onDragStart={(event) => {
                      if (
                        event.target instanceof HTMLElement &&
                        event.target.closest(
                          "button, input, textarea, select, a",
                        )
                      ) {
                        event.preventDefault();
                        return;
                      }

                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", activity.id);
                      setDraggedActivityId(activity.id);
                    }}
                    onDragEnd={() => {
                      setDraggedActivityId(null);
                      setActiveDropIndex(null);
                    }}
                  >
                    {editingId === activity.id ? (
                      <div className="flex flex-col gap-3">
                        <h3 className="font-semibold">
                          Edit question {index + 1}
                        </h3>
                        <QuestionForm
                          activity={activity}
                          formKey={activity.id}
                          isSaving={isSaving}
                          onCancel={() => setEditingId(null)}
                          onSave={saveQuestion}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-start gap-3">
                        <div className="flex shrink-0 flex-col gap-1">
                          <button
                            aria-label={`Move question ${index + 1} up`}
                            className="rounded-md border border-gray-300 px-2 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={
                              !canEditActivities ||
                              index === 0 ||
                              isReordering ||
                              editingId !== null
                            }
                            onClick={() => moveQuestion(index, -1)}
                            type="button"
                          >
                            ↑
                          </button>
                          <button
                            aria-label={`Move question ${index + 1} down`}
                            className="rounded-md border border-gray-300 px-2 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={
                              !canEditActivities ||
                              index === activities.length - 1 ||
                              isReordering ||
                              editingId !== null
                            }
                            onClick={() => moveQuestion(index, 1)}
                            type="button"
                          >
                            ↓
                          </button>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">
                            <span className="mr-2 text-gray-500">
                              {index + 1}.
                            </span>
                            {activity.prompt_text}
                          </p>
                          <p className="mt-1 text-sm text-gray-600">
                            {
                              questionTypes.find(
                                (item) => item.value === activity.type,
                              )?.label
                            }
                            {" · "}
                            {
                              categories.find(
                                (item) => item.value === activity.category,
                              )?.label
                            }
                          </p>
                          {activity.type === "rating" && (
                            <p className="mt-2 text-sm text-gray-600">
                              1–5 scale
                            </p>
                          )}
                          {getStringOptions(activity.options_json).length >
                            0 && (
                            <ol className="mt-2 flex flex-col gap-1 text-sm text-gray-600">
                              {getStringOptions(activity.options_json).map(
                                (option, optionIndex) => (
                                  <li
                                    className="flex items-center gap-2"
                                    key={`${activity.id}-${optionIndex}`}
                                  >
                                    {activity.type === "ranking" ? (
                                      <span
                                        aria-hidden="true"
                                        className="flex size-5 shrink-0 items-center justify-center rounded-full border border-gray-400 text-xs"
                                      >
                                        {optionIndex + 1}
                                      </span>
                                    ) : (
                                      <span
                                        aria-hidden="true"
                                        className="size-4 shrink-0 rounded-full border border-gray-400"
                                      />
                                    )}
                                    <span>{option}</span>
                                  </li>
                                ),
                              )}
                            </ol>
                          )}
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <button
                            className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={
                              !canEditActivities ||
                              editingId !== null ||
                              isReordering
                            }
                            onClick={() => setEditingId(activity.id)}
                            type="button"
                          >
                            Edit
                          </button>
                          <button
                            className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-semibold text-red-700 disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={
                              !canEditActivities ||
                              deletingId === activity.id ||
                              isReordering
                            }
                            onClick={() => void deleteQuestion(activity)}
                            type="button"
                          >
                            {deletingId === activity.id
                              ? "Deleting..."
                              : "Delete"}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                </Fragment>
              ))}
              {draggedActivityId && renderDropSlot(activities.length)}
            </ol>
          )}
        </section>

        {canEditActivities && (
          <section
            aria-labelledby="add-question-heading"
            className="mt-8 scroll-mt-4 border-t border-gray-200 pt-6"
            ref={addQuestionSectionRef}
          >
            <h2 className="text-xl font-semibold" id="add-question-heading">
              Add a question
            </h2>
            <p className="mb-4 mt-1 text-sm text-gray-600">
              New questions are added to the end of the activity plan.
            </p>
            <QuestionForm
              key={newFormKey}
              formKey={String(newFormKey)}
              isSaving={isSaving}
              onSave={saveQuestion}
            />
          </section>
        )}
      </div>
    </main>
  );
}
