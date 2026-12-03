"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ActivityResponseSummary from "@/components/activity-response-summary";
import RoomSummary from "@/components/room-summary";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";
import { useHostUser } from "@/lib/supabase/use-host-user";

type Workshop = {
  id: string;
  title: string;
  status: "draft" | "live" | "ended";
};

type RoomRun = {
  id: string;
  room_code: string;
  status: "live" | "ended";
  opened_at: string;
  ended_at: string | null;
};

type Activity = {
  id: string;
  order_index: number;
  type: "rating" | "poll" | "ranking" | "open_text";
  prompt_text: string;
  category: "strength" | "weakness" | "blocker";
  options_json: Json;
};

type ActivityResponse = {
  id: string;
  activity_id: string;
  payload_json: Json;
  submitted_at: string;
};

function formatRunLabel(run: RoomRun) {
  const date = new Date(run.opened_at)
    .toISOString()
    .replace("T", " ")
    .slice(0, 16);
  return `${run.room_code} · ${date} UTC · ${run.status}`;
}

const categories: {
  value: Activity["category"];
  title: string;
  description: string;
}[] = [
  {
    value: "strength",
    title: "Strengths",
    description: "What managers feel confident doing.",
  },
  {
    value: "weakness",
    title: "Challenges and gaps",
    description: "Where managers are finding the work difficult.",
  },
  {
    value: "blocker",
    title: "Organizational blockers",
    description: "What in the organization makes leadership harder.",
  },
];

export default function WorkshopDashboard({
  workshopId,
}: {
  workshopId: string;
}) {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useHostUser();
  const [workshop, setWorkshop] = useState<Workshop | null>(null);
  const [runs, setRuns] = useState<RoomRun[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [responses, setResponses] = useState<ActivityResponse[]>([]);
  const [resultsForRunId, setResultsForRunId] = useState("");
  const [selectedRunId, setSelectedRunId] = useState("");
  const [participantCount, setParticipantCount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadedForKey, setLoadedForKey] = useState("");
  const [resultsError, setResultsError] = useState<{
    runId: string;
    message: string;
  } | null>(null);
  const [message, setMessage] = useState("");

  const userId = user?.id;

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

    async function loadDashboard() {
      try {
        const supabase = createSupabaseBrowserClient();
        const [workshopResult, runsResult, activitiesResult] =
          await Promise.all([
            supabase
              .from("sessions")
              .select("id, title, status")
              .eq("id", workshopId)
              .maybeSingle(),
            supabase
              .from("activity_room_runs")
              .select("id, room_code, status, opened_at, ended_at")
              .eq("session_id", workshopId)
              .order("opened_at", { ascending: false }),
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
        if (runsResult.error) {
          throw new Error(getSupabaseErrorMessage(runsResult.error));
        }
        if (activitiesResult.error) {
          throw new Error(getSupabaseErrorMessage(activitiesResult.error));
        }
        if (!workshopResult.data) {
          throw new Error("Workshop not found or you do not have access.");
        }

        if (isMounted) {
          setWorkshop(workshopResult.data);
          setRuns(runsResult.data);
          setActivities(activitiesResult.data);
          setSelectedRunId((current) =>
            runsResult.data.some((run) => run.id === current)
              ? current
              : (runsResult.data[0]?.id ?? ""),
          );
          setLoadedForKey(loadKey);
        }
      } catch (error) {
        if (isMounted) {
          setMessage(
            error instanceof Error
              ? error.message
              : "Could not load the analysis dashboard.",
          );
          setLoadedForKey(loadKey);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadDashboard();

    return () => {
      isMounted = false;
    };
  }, [userId, workshopId]);

  useEffect(() => {
    if (!userId || !selectedRunId) {
      return;
    }

    let isMounted = true;

    async function loadRunResults() {
      try {
        const supabase = createSupabaseBrowserClient();
        const [responsesResult, participantResult] = await Promise.all([
          supabase
            .from("responses")
            .select("id, activity_id, payload_json, submitted_at")
            .eq("room_run_id", selectedRunId)
            .order("submitted_at", { ascending: true }),
          supabase
            .from("participants")
            .select("id", { count: "exact", head: true })
            .eq("room_run_id", selectedRunId),
        ]);

        if (responsesResult.error) {
          throw new Error(getSupabaseErrorMessage(responsesResult.error));
        }
        if (participantResult.error) {
          throw new Error(getSupabaseErrorMessage(participantResult.error));
        }
        if (participantResult.count === null) {
          throw new Error("The participant count was not returned.");
        }

        if (isMounted) {
          setResponses(responsesResult.data);
          setParticipantCount(participantResult.count);
          setResultsForRunId(selectedRunId);
          setResultsError(null);
        }
      } catch (error) {
        if (isMounted) {
          setResultsError({
            runId: selectedRunId,
            message:
              error instanceof Error
                ? error.message
                : "Could not load responses for this room.",
          });
        }
      }
    }

    void loadRunResults();

    return () => {
      isMounted = false;
    };
  }, [selectedRunId, userId]);

  async function signOut() {
    const { error } = await createSupabaseBrowserClient().auth.signOut();
    if (error) {
      setMessage(getSupabaseErrorMessage(error));
    }
  }

  if (
    isAuthLoading ||
    isLoading ||
    loadedForKey !== `${user?.id ?? ""}:${workshopId}`
  ) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-6 py-12">
        <p>Loading analysis dashboard...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-6 py-12">
        <p>Returning to host sign in...</p>
      </main>
    );
  }

  if (!workshop) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-5 px-6 py-12">
        <Link className="font-semibold text-blue-700" href="/host">
          ← All workshops
        </Link>
        <p aria-live="polite" className="rounded-md bg-gray-100 p-4">
          {message || "Workshop not found or you do not have access."}
        </p>
      </main>
    );
  }

  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? null;
  const visibleResponses =
    resultsForRunId === selectedRunId ? responses : [];
  const visibleParticipantCount =
    resultsForRunId === selectedRunId ? participantCount : null;
  const totalResponses = visibleResponses.length;
  const currentResultsError =
    resultsError?.runId === selectedRunId ? resultsError.message : "";
  const isLoadingResults =
    Boolean(selectedRunId) &&
    resultsForRunId !== selectedRunId &&
    !currentResultsError;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-7 px-5 py-6 sm:px-8 sm:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-blue-700" href="/host">
            ← All workshops
          </Link>
          <p className="mt-4 text-sm font-semibold uppercase tracking-wide text-blue-700">
            Workshop analysis
          </p>
          <h1 className="mt-1 text-3xl font-bold">{workshop.title}</h1>
          <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold">
            <Link
              className="text-blue-800 underline"
              href={`/host/${workshopId}`}
            >
              Edit activities
            </Link>
            {workshop.status === "live" && (
              <Link
                className="text-blue-800 underline"
                href={`/host/${workshopId}/room`}
              >
                Return to host room
              </Link>
            )}
            {currentResultsError && (
              <p
                aria-live="polite"
                className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-900"
              >
                {currentResultsError}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-gray-600 sm:inline">
            {user.email}
          </span>
          <button
            className="rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold"
            onClick={() => void signOut()}
            type="button"
          >
            Sign out
          </button>
        </div>
      </header>

      {message && (
        <p
          aria-live="polite"
          className="break-words rounded-md bg-red-50 p-4 text-sm text-red-900"
        >
          {message}
        </p>
      )}

      <section className="rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
        <label
          className="flex max-w-2xl flex-col gap-2 text-sm font-semibold"
          htmlFor="analysis-room-run"
        >
          Room results
          <select
            className="rounded-md border border-gray-300 bg-white px-3 py-2 text-base font-normal text-gray-900"
            disabled={runs.length === 0}
            id="analysis-room-run"
            onChange={(event) => setSelectedRunId(event.target.value)}
            value={selectedRunId}
          >
            {runs.length === 0 ? (
              <option value="">No rooms have been run</option>
            ) : (
              runs.map((run) => (
                <option key={run.id} value={run.id}>
                  {formatRunLabel(run)}
                </option>
              ))
            )}
          </select>
        </label>

        {selectedRun ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-blue-50 p-4">
              <p className="text-sm text-gray-700">Room code</p>
              <p className="mt-1 text-xl font-bold tracking-widest">
                {selectedRun.room_code}
              </p>
            </div>
            <div className="rounded-lg bg-blue-50 p-4">
              <p className="text-sm text-gray-700">Participants joined</p>
              <p className="mt-1 text-xl font-bold">
                {visibleParticipantCount ?? "—"}
              </p>
            </div>
            <div className="rounded-lg bg-blue-50 p-4">
              <p className="text-sm text-gray-700">Responses submitted</p>
              <p className="mt-1 text-xl font-bold">
                {isLoadingResults ? "Loading..." : totalResponses}
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-gray-600">
            Start a participant room to create a result set for this workshop.
          </p>
        )}
      </section>

      {selectedRun && !isLoadingResults && !currentResultsError && (
        <RoomSummary
          currentResponseCount={totalResponses}
          key={selectedRun.id}
          roomRunId={selectedRun.id}
          runEndedAt={selectedRun.ended_at}
          runStatus={selectedRun.status}
        />
      )}

      {selectedRun && (
        <div className="flex flex-col gap-8">
          {categories.map((category) => {
            const categoryActivities = activities.filter(
              (activity) => activity.category === category.value,
            );
            return (
              <section
                aria-labelledby={`category-${category.value}`}
                className="flex flex-col gap-4"
                key={category.value}
              >
                <div>
                  <h2
                    className="text-2xl font-bold"
                    id={`category-${category.value}`}
                  >
                    {category.title}
                  </h2>
                  <p className="mt-1 text-sm text-gray-600">
                    {category.description}
                  </p>
                </div>
                {categoryActivities.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-gray-300 p-4 text-sm text-gray-600">
                    No questions in this category.
                  </p>
                ) : (
                  categoryActivities.map((activity) => (
                    <ActivityResponseSummary
                      activity={activity}
                      key={activity.id}
                      responses={visibleResponses.filter(
                        (response) => response.activity_id === activity.id,
                      )}
                    />
                  ))
                )}
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
