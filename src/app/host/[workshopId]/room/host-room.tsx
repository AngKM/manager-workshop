"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { QRCodeSVG } from "qrcode.react";
import ActivityResponseSummary from "@/components/activity-response-summary";
import { requestRoomSummary } from "@/lib/request-room-summary";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Json } from "@/lib/supabase/database.types";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";
import { useHostUser } from "@/lib/supabase/use-host-user";

type QuestionMode = "host_paced" | "self_paced";

type Workshop = {
  id: string;
  title: string;
  room_code: string;
  status: "draft" | "live" | "ended";
  question_mode: QuestionMode;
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

type ActivityResponse = {
  activity_id: string;
  payload_json: Json;
};

export default function HostRoom({ workshopId }: { workshopId: string }) {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useHostUser();
  const [workshop, setWorkshop] = useState<Workshop | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activeQuestionMode, setActiveQuestionMode] =
    useState<QuestionMode>("host_paced");
  const [responses, setResponses] = useState<ActivityResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadedForKey, setLoadedForKey] = useState("");
  const [participantCount, setParticipantCount] = useState<number | null>(null);
  const [participantCountError, setParticipantCountError] = useState("");
  const [isActionPending, setIsActionPending] = useState(false);
  const [message, setMessage] = useState("");
  const [footerHeight, setFooterHeight] = useState(0);

  // The room-code bar is fixed to the bottom of the screen and its height
  // changes as it wraps, so pad the page by its real height to keep the
  // content above it visible.
  const footerRef = useCallback((node: HTMLElement | null) => {
    if (!node) {
      return;
    }
    const observer = new ResizeObserver(() =>
      setFooterHeight(node.offsetHeight),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const userId = user?.id;
  const siteOrigin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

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

    async function loadRoom() {
      try {
        const supabase = createSupabaseBrowserClient();
        const [workshopResult, activityResult] = await Promise.all([
          supabase
            .from("sessions")
            .select(
              "id, title, room_code, status, question_mode, current_activity_id, current_room_run_id",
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

        let questionMode = workshopResult.data.question_mode;
        if (
          workshopResult.data.status === "live" &&
          workshopResult.data.current_room_run_id
        ) {
          const roomRunResult = await supabase
            .from("activity_room_runs")
            .select("question_mode")
            .eq("id", workshopResult.data.current_room_run_id)
            .maybeSingle();

          if (roomRunResult.error) {
            throw new Error(getSupabaseErrorMessage(roomRunResult.error));
          }
          if (!roomRunResult.data) {
            throw new Error("The current room's pacing mode was not found.");
          }
          questionMode = roomRunResult.data.question_mode;
        }

        if (isMounted) {
          setWorkshop(workshopResult.data);
          setActiveQuestionMode(questionMode);
          setActivities(activityResult.data);
          setLoadedForKey(loadKey);
        }
      } catch (error) {
        if (isMounted) {
          setMessage(
            error instanceof Error ? error.message : "Could not load room.",
          );
          setLoadedForKey(loadKey);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadRoom();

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

    async function loadRoomStats() {
      try {
        const supabase = createSupabaseBrowserClient();
        const [participantResult, responseResult] = await Promise.all([
          supabase
            .from("participants")
            .select("id", { count: "exact", head: true })
            .eq("room_run_id", activeRoomRunId),
          supabase
            .from("responses")
            .select("activity_id, payload_json")
            .eq("room_run_id", activeRoomRunId)
            .order("submitted_at", { ascending: true }),
        ]);

        if (participantResult.error) {
          throw new Error(getSupabaseErrorMessage(participantResult.error));
        }
        if (responseResult.error) {
          throw new Error(getSupabaseErrorMessage(responseResult.error));
        }
        if (participantResult.count === null) {
          throw new Error("The participant count was not returned.");
        }

        if (isMounted) {
          setParticipantCount(participantResult.count);
          setResponses(responseResult.data);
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

    void loadRoomStats();
    const intervalId = window.setInterval(() => {
      void loadRoomStats();
    }, 2000);

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, [userId, workshop?.current_room_run_id, workshop?.status]);

  async function startActivity(activityId: string) {
    setIsActionPending(true);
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
        current ? { ...current, current_activity_id: activityId } : current,
      );
      setMessage("Activity started. Participants can now respond.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not start activity.",
      );
    } finally {
      setIsActionPending(false);
    }
  }

  async function endRoom() {
    if (
      !window.confirm(
        "Participants will no longer be able to submit or modify responses. Are you sure you want to proceed?",
      )
    ) {
      return;
    }

    setIsActionPending(true);
    setMessage("");

    try {
      const { error } = await createSupabaseBrowserClient().rpc(
        "end_activity_room",
        { p_session_id: workshopId },
      );
      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      // Kick off the AI summary for this room run (host-paced or self-paced).
      // It runs on the server and is stored, so the host can leave this page;
      // the dashboard shows progress and retries if this request is lost.
      const endedRunId = workshop?.current_room_run_id;
      if (endedRunId) {
        void requestRoomSummary(endedRunId, { keepalive: true }).catch(
          () => undefined,
        );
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
      setMessage(
        "Room ended. Its results are saved separately, and an AI summary with next steps is being prepared on the analysis dashboard.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not end the room.",
      );
    } finally {
      setIsActionPending(false);
    }
  }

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
      <main className="mx-auto flex min-h-screen w-full max-w-4xl items-center px-6 py-12">
        <p>Loading participant room...</p>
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
  const currentActivity =
    currentActivityIndex >= 0 ? activities[currentActivityIndex] : null;
  const isWaitingRoom = workshop.status === "live" && !currentActivity;
  const nextActivity =
    activities[currentActivityIndex < 0 ? 0 : currentActivityIndex + 1];
  const currentActivityResponses = currentActivity
    ? responses.filter(
        (response) => response.activity_id === currentActivity.id,
      )
    : [];
  const joinUrl =
    siteOrigin && workshop.status === "live"
      ? `${siteOrigin}/join?code=${encodeURIComponent(workshop.room_code)}`
      : "";

  async function copyJoinLink() {
    if (!joinUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(joinUrl);
      setMessage("Join link copied.");
    } catch {
      setMessage("Could not copy the join link. Use the visible join URL instead.");
    }
  }

  return (
    <main
      className={`mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-6 px-5 py-6 sm:px-8 sm:py-10 ${
        currentActivity ? "pb-48" : ""
      }`}
      style={
        currentActivity && footerHeight > 0
          ? { paddingBottom: footerHeight + 32 }
          : undefined
      }
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-blue-700" href="/host">
            ← All workshops
          </Link>
          <p className="mt-4 text-sm font-semibold uppercase tracking-wide text-blue-700">
            Host room
          </p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">
            {workshop.title}
          </h1>
          {!isWaitingRoom && (
            <>
              <Link
                className="mt-2 inline-block text-sm font-semibold text-blue-800 underline"
                href={`/host/${workshopId}`}
              >
                Edit activities
              </Link>
              <Link
                className="ml-4 mt-2 inline-block text-sm font-semibold text-blue-800 underline"
                href={`/host/${workshopId}/dashboard`}
              >
                Analysis dashboard
              </Link>
            </>
          )}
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
          className="break-words rounded-md bg-gray-100 p-3 text-sm"
        >
          {message}
        </p>
      )}

      {workshop.status === "live" ? (
        currentActivity ? (
          <>
            <section className="flex flex-col gap-5">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
                  {activeQuestionMode === "self_paced"
                    ? "All questions are open"
                    : `Question ${currentActivity.order_index} of ${activities.length}`}
                </p>
                <p className="mt-2 text-gray-700">
                  {participantCountError ||
                    (participantCount === null
                      ? "Loading participant count..."
                      : `${participantCount} ${
                          participantCount === 1 ? "person" : "people"
                        } joined`)}
                </p>
              </div>
              {activeQuestionMode === "self_paced" ? (
                activities.map((activity) => (
                  <ActivityResponseSummary
                    activity={activity}
                    key={activity.id}
                    responses={responses.filter(
                      (response) => response.activity_id === activity.id,
                    )}
                  />
                ))
              ) : (
                <ActivityResponseSummary
                  activity={currentActivity}
                  responses={currentActivityResponses}
                />
              )}
            </section>
            <footer
              className="fixed inset-x-0 bottom-0 z-10 border-t border-gray-200 bg-white/95 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur"
              ref={footerRef}
            >
              <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-5 py-3 sm:px-8">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                    Room code
                  </p>
                  <p className="text-3xl font-bold tracking-[0.16em] text-blue-950">
                    {workshop.room_code}
                  </p>
                  {joinUrl && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <a
                        className="max-w-full break-all text-sm font-semibold text-blue-800 underline"
                        href={joinUrl}
                      >
                        {joinUrl}
                      </a>
                      <button
                        className="text-sm font-semibold text-blue-800 underline"
                        onClick={() => void copyJoinLink()}
                        type="button"
                      >
                        Copy join link
                      </button>
                    </div>
                  )}
                </div>
                {joinUrl && (
                  <QRCodeSVG
                    className="hidden shrink-0 rounded border border-gray-200 bg-white p-1 sm:block"
                    includeMargin
                    size={88}
                    title="Scan to join the workshop"
                    value={joinUrl}
                  />
                )}
                <div className="flex flex-wrap items-center gap-3">
                  {activeQuestionMode === "self_paced" ? (
                    <p className="max-w-48 text-sm font-semibold text-gray-700">
                      Participants can answer questions in any order.
                    </p>
                  ) : nextActivity ? (
                    <button
                      className="rounded-md bg-blue-700 px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={isActionPending}
                      onClick={() => void startActivity(nextActivity.id)}
                      type="button"
                    >
                      {isActionPending ? "Starting..." : "Next question"}
                    </button>
                  ) : (
                    <p className="text-sm font-semibold text-gray-700">
                      All questions are complete.
                    </p>
                  )}
                  <button
                    className="rounded-md border border-red-300 px-4 py-3 font-semibold text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={isActionPending}
                    onClick={() => void endRoom()}
                    type="button"
                  >
                    {isActionPending ? "Working..." : "End room"}
                  </button>
                </div>
              </div>
            </footer>
          </>
        ) : (
          <section
            aria-labelledby="room-status-heading"
            className="rounded-2xl border border-blue-200 bg-blue-50 p-5 sm:p-8"
          >
            <div className="flex flex-wrap items-start justify-between gap-8">
              <div className="min-w-0 flex-1">
                <h2
                  className="text-xl font-bold sm:text-2xl"
                  id="room-status-heading"
                >
                  Waiting room
                </h2>
                <p className="mt-2 max-w-xl text-gray-700">
                  To join this room, scan the QR code, or join the link below,
                  or enter the JOIN CODE inside the main page.
                </p>
                <p className="mt-6 text-sm font-semibold text-gray-700">
                  Join code
                </p>
                <p className="mt-1 text-5xl font-bold tracking-[0.2em] text-blue-950">
                  {workshop.room_code}
                </p>
                {joinUrl && (
                  <a
                    className="mt-1 block max-w-full break-all font-semibold text-blue-800 underline"
                    href={joinUrl}
                  >
                    {joinUrl}
                  </a>
                )}
                <p aria-live="polite" className="mt-4 font-semibold">
                  {participantCountError ||
                    (participantCount === null
                      ? "Loading participant count..."
                      : `${participantCount} ${
                          participantCount === 1 ? "person" : "people"
                        } joined`)}
                </p>
                {joinUrl && (
                  <button
                    className="mt-3 rounded-md border border-blue-300 bg-white px-4 py-2 font-semibold text-blue-800 hover:bg-blue-100"
                    onClick={() => void copyJoinLink()}
                    type="button"
                  >
                    Copy join link
                  </button>
                )}
              </div>
              {joinUrl && (
                <QRCodeSVG
                  className="rounded-md border border-gray-200 bg-white p-2"
                  includeMargin
                  size={192}
                  title="Scan to join the workshop"
                  value={joinUrl}
                />
              )}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-blue-200 pt-5">
              {nextActivity ? (
                <button
                  className="rounded-md bg-blue-700 px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isActionPending}
                  onClick={() => void startActivity(nextActivity.id)}
                  type="button"
                >
                  {isActionPending ? "Starting..." : "Start first activity"}
                </button>
              ) : (
                <p className="mr-auto text-sm font-semibold text-gray-700">
                  Add questions before starting.
                </p>
              )}
              <button
                className="rounded-md border border-red-300 px-4 py-3 font-semibold text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isActionPending}
                onClick={() => void endRoom()}
                type="button"
              >
                {isActionPending ? "Working..." : "End room"}
              </button>
            </div>
          </section>
        )
      ) : (
        <section className="rounded-2xl border border-gray-200 bg-gray-50 p-6 sm:p-8">
          <h2 className="text-xl font-bold">
            {workshop.status === "ended" ? "Room ended" : "Room not started"}
          </h2>
          <p className="mt-2 text-gray-700">
            {workshop.status === "ended"
              ? "Participants can no longer join. Their responses are saved with this room."
              : "Start a room from the host home page when you’re ready."}
          </p>
          <Link
            className="mt-5 inline-block rounded-md bg-blue-700 px-4 py-2 font-semibold text-white"
            href="/host"
          >
            Return to host home
          </Link>
        </section>
      )}
    </main>
  );
}
