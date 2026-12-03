"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ActivityResponseSummary from "@/components/activity-response-summary";
import RoomSummary from "@/components/room-summary";
import {
  CenteredMessage,
  HostCanvas,
  HostTopBar,
  StatusBadge,
  categoryColor,
} from "@/components/ui/host-shell";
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
  return `${run.room_code} (${run.status}), opened ${date} UTC`;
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
    return <CenteredMessage>Loading analysis dashboard...</CenteredMessage>;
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
    <HostCanvas>
      <HostTopBar
        actions={
          <div className="hidden items-center gap-1 sm:flex">
            <Link className="btn btn-ghost btn-sm" href={`/host/${workshopId}`}>
              Edit activities
            </Link>
            {workshop.status === "live" && (
              <Link
                className="btn btn-secondary btn-sm"
                href={`/host/${workshopId}/room`}
              >
                <span className="live-dot" />
                Return to host room
              </Link>
            )}
          </div>
        }
        crumbs={[
          { label: "← All workshops", href: "/host" },
          { label: workshop.title, href: `/host/${workshopId}` },
          { label: "Analysis" },
        ]}
        email={user.email}
        onSignOut={() => void signOut()}
      />

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-muted">Workshop analysis</p>
            <h1 className="mt-0.5 text-2xl font-semibold tracking-tight">
              {workshop.title}
            </h1>
          </div>
          <label
            className="field-label w-full sm:w-80"
            htmlFor="analysis-room-run"
          >
            Room results
            <select
              className="input"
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
        </div>

        {message && (
          <p aria-live="polite" className="notice notice-error">
            {message}
          </p>
        )}
        {currentResultsError && (
          <p aria-live="polite" className="notice notice-error">
            {currentResultsError}
          </p>
        )}

        {selectedRun ? (
          <section
            aria-label="Room overview"
            className="panel grid divide-y divide-line sm:grid-cols-4 sm:divide-x sm:divide-y-0"
          >
            <div className="px-5 py-4">
              <p className="text-xs text-muted">Room code</p>
              <p className="mt-1.5 font-mono text-xl font-medium tracking-[0.12em]">
                {selectedRun.room_code}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-muted">Status</p>
              <p className="mt-2">
                <StatusBadge status={selectedRun.status} />
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-muted">Participants joined</p>
              <p className="num mt-1 text-2xl font-semibold tracking-tight">
                {visibleParticipantCount ?? "—"}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-muted">Responses submitted</p>
              <p className="num mt-1 text-2xl font-semibold tracking-tight">
                {isLoadingResults ? "Loading..." : totalResponses}
              </p>
            </div>
          </section>
        ) : (
          <div className="panel px-5 py-14 text-center">
            <p className="text-sm font-medium">No results yet</p>
            <p className="mt-1 text-sm text-muted">
              Start a participant room to create a result set for this workshop.
            </p>
          </div>
        )}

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
          <div className="mt-2 flex flex-col gap-10">
            {categories.map((category) => {
              const categoryActivities = activities.filter(
                (activity) => activity.category === category.value,
              );
              const color = categoryColor(category.value);
              return (
                <section
                  aria-labelledby={`category-${category.value}`}
                  className="flex flex-col gap-3"
                  key={category.value}
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2
                      className={`flex items-center gap-2 text-base font-semibold ${color.text}`}
                      id={`category-${category.value}`}
                    >
                      <span className="dot size-2" />
                      <span className="text-ink">{category.title}</span>
                    </h2>
                    <p className="text-sm text-muted">{category.description}</p>
                  </div>
                  {categoryActivities.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-line-strong px-5 py-6 text-sm text-muted">
                      No questions in this category.
                    </p>
                  ) : (
                    <div className="grid gap-3 lg:grid-cols-2">
                      {categoryActivities.map((activity) => (
                        <div
                          className={
                            activity.type === "open_text" ? "lg:col-span-2" : ""
                          }
                          key={activity.id}
                        >
                          <ActivityResponseSummary
                            activity={activity}
                            responses={visibleResponses.filter(
                              (response) => response.activity_id === activity.id,
                            )}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
    </HostCanvas>
  );
}
