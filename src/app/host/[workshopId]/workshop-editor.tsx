"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";
import { useHostUser } from "@/lib/supabase/use-host-user";
import {
  CategoryBadge,
  CenteredMessage,
  HostTopBar,
  StatusBadge,
} from "@/components/ui/host-shell";

type QuestionMode = "host_paced" | "self_paced";

type Workshop = {
  id: string;
  title: string;
  status: "draft" | "live" | "ended";
  question_mode: QuestionMode;
  current_activity_id: string | null;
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

function isQuestionMode(value: string): value is QuestionMode {
  return value === "host_paced" || value === "self_paced";
}

function getStringOptions(value: Json) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((option): option is string => typeof option === "string");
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
        className="field-label"
        htmlFor={`${idPrefix}-prompt`}
      >
        Question
        <textarea
          autoFocus={Boolean(activity)}
          className="input min-h-24 resize-y"
          id={`${idPrefix}-prompt`}
          maxLength={1000}
          onChange={(event) => setPromptText(event.target.value)}
          placeholder="What feels hardest about leading your team?"
          required
          value={promptText}
        />
        <span className="num text-right text-xs font-normal text-faint">
          {promptText.length}/1000
        </span>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label
          className="field-label"
          htmlFor={`${idPrefix}-type`}
        >
          Answer format
          <select
            className="input"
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
          className="field-label"
          htmlFor={`${idPrefix}-category`}
        >
          Insight category
          <select
            className="input"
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
        <p className="notice">
          Participants will answer on a 1–5 scale.
        </p>
      )}

      {questionType === "open_text" && (
        <p className="notice">
          Participants can enter a written response.
        </p>
      )}

      {needsOptions && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-[13px] font-medium text-ink-2">Answer choices</legend>
          <p className="text-xs text-muted">
            {questionType === "ranking"
              ? "Arrange choices in the order participants should see them."
              : "Participants can select one choice."}
          </p>
          {options.map((option, index) => (
            <div className="flex items-center gap-2" key={`${idPrefix}-${index}`}>
              <span
                aria-hidden="true"
                className={`flex size-5 shrink-0 items-center justify-center rounded-full border border-line-strong text-xs text-muted ${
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
                className="input min-w-0 flex-1"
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
                className="btn btn-secondary btn-icon"
                disabled={index === 0}
                onClick={() => moveOption(index, -1)}
                type="button"
              >
                ↑
              </button>
              <button
                aria-label={`Move choice ${index + 1} down`}
                className="btn btn-secondary btn-icon"
                disabled={index === options.length - 1}
                onClick={() => moveOption(index, 1)}
                type="button"
              >
                ↓
              </button>
              <button
                aria-label={`Remove choice ${index + 1}`}
                className="btn btn-ghost btn-sm"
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
            className="link w-fit text-sm"
            onClick={() => setOptions((current) => [...current, ""])}
            type="button"
          >
            + Add another choice
          </button>
        </fieldset>
      )}

      {validationMessage && (
        <p aria-live="polite" className="notice notice-error">
          {validationMessage}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          className="btn btn-primary"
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
            className="btn btn-secondary"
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
  const [isSavingQuestionMode, setIsSavingQuestionMode] = useState(false);
  const [isReordering, setIsReordering] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draggedActivityId, setDraggedActivityId] = useState<string | null>(
    null,
  );
  const [activeDropIndex, setActiveDropIndex] = useState<number | null>(null);
  const [newFormKey, setNewFormKey] = useState(0);
  const [message, setMessage] = useState("");

  const userId = user?.id;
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
            .select("id, title, status, question_mode, current_activity_id")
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

  async function saveQuestionMode(questionMode: QuestionMode) {
    setIsSavingQuestionMode(true);
    setMessage("");

    try {
      const { error } = await createSupabaseBrowserClient()
        .from("sessions")
        .update({ question_mode: questionMode })
        .eq("id", workshopId);

      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      setWorkshop((current) =>
        current ? { ...current, question_mode: questionMode } : current,
      );
      setMessage("Pacing preference saved for future rooms.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not save the pacing preference.",
      );
    } finally {
      setIsSavingQuestionMode(false);
    }
  }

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
          <div className="my-1 h-1 rounded-full bg-accent" />
        ) : (
          <div
            className={`my-1 h-3 rounded-md transition-colors ${
              draggedActivityId
                ? "border border-dashed border-accent/20 bg-accent-soft/50"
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
    return <CenteredMessage>Loading workshop...</CenteredMessage>;
  }

  if (!user) {
    return <CenteredMessage>Returning to host sign in...</CenteredMessage>;
  }

  if (!workshop) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-4 bg-canvas px-6 py-12">
        <Link className="link text-sm" href="/host">
          ← All workshops
        </Link>
        <p aria-live="polite" className="notice notice-error">
          {message || "Workshop not found or you do not have access."}
        </p>
      </main>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-canvas">
      <HostTopBar
        actions={
          <Link
            className="btn btn-secondary btn-sm"
            href={`/host/${workshopId}/dashboard`}
          >
            Analysis dashboard
          </Link>
        }
        crumbs={[
          { label: "← All workshops", href: "/host" },
          { label: workshop.title },
        ]}
        email={user.email}
        onSignOut={() => void signOut()}
      />

      <main
        aria-label="Workshop editor"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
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
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-8 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {workshop.title}
          </h1>
          <StatusBadge status={workshop.status} />
        </div>

        {message && (
          <p
            aria-live="polite"
            className="notice notice-error mb-6"
          >
            {message}
          </p>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="flex min-w-0 flex-col gap-6">
        <section aria-labelledby="activity-plan-heading" className="panel">
          <div className="panel-header">
            <div>
              <h2 className="text-sm font-semibold" id="activity-plan-heading">
                Activity plan
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                <span className="num">
                  {activities.length}{" "}
                  {activities.length === 1 ? "question" : "questions"}
                </span>
                <span aria-hidden className="mx-1.5 text-faint">
                  /
                </span>
                {canEditActivities
                  ? "Drag a card between questions, or use the arrow controls."
                  : "The activity plan is locked while a question is running."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {isReordering && (
                <span className="text-sm text-muted">
                  Saving order...
                </span>
              )}
              {canEditActivities && (
                <button
                  className="btn btn-primary btn-sm"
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
            <div className="m-4 rounded-lg border border-dashed border-line-strong px-5 py-10 text-center">
              <p className="text-sm font-medium">Your activity plan is empty.</p>
              <p className="mt-1 text-sm text-muted">
                Add your first question below.
              </p>
            </div>
          ) : (
            <ol className="flex flex-col gap-2 p-3">
              {activities.map((activity, index) => (
                <Fragment key={activity.id}>
                  {draggedActivityId && renderDropSlot(index)}
                  <li
                    className={`cursor-grab rounded-lg border border-line bg-surface p-3.5 transition-[opacity,border-color] hover:border-line-strong active:cursor-grabbing ${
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
                        <h3 className="text-sm font-semibold">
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
                        <div className="flex shrink-0 flex-col gap-0.5">
                          <button
                            aria-label={`Move question ${index + 1} up`}
                            className="btn btn-ghost btn-icon"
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
                            className="btn btn-ghost btn-icon"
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
                          <p className="font-medium leading-snug">
                            <span className="num mr-2 text-faint">
                              {index + 1}
                            </span>
                            {activity.prompt_text}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                            <span>
                              {
                                questionTypes.find(
                                  (item) => item.value === activity.type,
                                )?.label
                              }
                            </span>
                            <CategoryBadge category={activity.category} />
                          </div>
                          {activity.type === "rating" && (
                            <p className="mt-2 text-xs text-muted">
                              1–5 scale
                            </p>
                          )}
                          {getStringOptions(activity.options_json).length >
                            0 && (
                            <ol className="mt-2.5 flex flex-col gap-1 text-sm text-ink-2">
                              {getStringOptions(activity.options_json).map(
                                (option, optionIndex) => (
                                  <li
                                    className="flex items-center gap-2"
                                    key={`${activity.id}-${optionIndex}`}
                                  >
                                    {activity.type === "ranking" ? (
                                      <span
                                        aria-hidden="true"
                                        className="num flex size-5 shrink-0 items-center justify-center rounded-md bg-canvas text-[11px] text-muted"
                                      >
                                        {optionIndex + 1}
                                      </span>
                                    ) : (
                                      <span
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0 rounded-full border border-line-strong"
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
                            className="btn btn-secondary btn-sm"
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
                            className="btn btn-danger btn-sm"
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
            className="panel scroll-mt-6 p-5"
            ref={addQuestionSectionRef}
          >
            <h2 className="text-sm font-semibold" id="add-question-heading">
              Add a question
            </h2>
            <p className="mb-5 mt-0.5 text-xs text-muted">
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
        <section
          aria-labelledby="question-pacing-heading"
          className="panel p-5 lg:sticky lg:top-6"
        >
          <div className="flex flex-col gap-4">
            <div>
              <h2
                className="text-sm font-semibold"
                id="question-pacing-heading"
              >
                Question pacing
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Choose whether the host controls each question or participants
                can move through the full list themselves.
              </p>
            </div>
            <label
              className="field-label"
              htmlFor="question-pacing"
            >
              Default for new rooms
              <select
                className="input"
                disabled={isSavingQuestionMode}
                id="question-pacing"
                onChange={(event) => {
                  if (isQuestionMode(event.target.value)) {
                    void saveQuestionMode(event.target.value);
                  }
                }}
                value={workshop.question_mode}
              >
                <option value="host_paced">
                  Host-paced: one question at a time
                </option>
                <option value="self_paced">
                  Self-paced: all questions available
                </option>
              </select>
            </label>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-faint">
            Changing this setting does not affect a room that is already open.
          </p>
        </section>
        </div>
        </div>
      </main>
    </div>
  );
}
