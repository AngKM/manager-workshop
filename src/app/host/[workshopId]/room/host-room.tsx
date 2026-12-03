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
import {
  CenteredMessage,
  HostCanvas,
  HostTopBar,
  StatusBadge,
} from "@/components/ui/host-shell";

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
    return <CenteredMessage>Loading participant room...</CenteredMessage>;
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

  const participantLabel =
    participantCountError ||
    (participantCount === null
      ? "Loading participant count..."
      : `${participantCount} ${participantCount === 1 ? "person" : "people"} joined`);

  return (
    <HostCanvas>
      <HostTopBar
        actions={
          !isWaitingRoom && (
            <div className="hidden items-center gap-1 sm:flex">
              <Link className="btn btn-ghost btn-sm" href={`/host/${workshopId}`}>
                Edit activities
              </Link>
              <Link
                className="btn btn-ghost btn-sm"
                href={`/host/${workshopId}/dashboard`}
              >
                Analysis dashboard
              </Link>
            </div>
          )
        }
        crumbs={[
          { label: "← All workshops", href: "/host" },
          { label: workshop.title },
        ]}
        email={user.email}
        onSignOut={() => void signOut()}
      />

      <main
        className={`mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 ${
          currentActivity ? "pb-48" : ""
        }`}
        style={
          currentActivity && footerHeight > 0
            ? { paddingBottom: footerHeight + 32 }
            : undefined
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {workshop.title}
          </h1>
          <StatusBadge status={workshop.status} />
        </div>

        {message && (
          <p aria-live="polite" className="notice">
            {message}
          </p>
        )}

        {workshop.status === "live" ? (
          currentActivity ? (
            <>
              <section className="flex flex-col gap-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-ink">
                      {activeQuestionMode === "self_paced"
                        ? "All questions are open"
                        : `Question ${currentActivity.order_index} of ${activities.length}`}
                    </p>
                    <p className="num mt-0.5 flex items-center gap-2 text-sm text-muted">
                      <span className="live-dot" />
                      {participantLabel}
                    </p>
                  </div>
                  {activeQuestionMode === "host_paced" && (
                    <ol
                      aria-label="Question progress"
                      className="flex items-center gap-1"
                    >
                      {activities.map((activity, index) => (
                        <li
                          aria-label={`Question ${index + 1}${
                            index < currentActivityIndex
                              ? ", done"
                              : index === currentActivityIndex
                                ? ", current"
                                : ""
                          }`}
                          className={`h-1.5 w-6 rounded-full ${
                            index < currentActivityIndex
                              ? "bg-ink/40"
                              : index === currentActivityIndex
                                ? "bg-ink"
                                : "bg-line-strong/60"
                          }`}
                          key={activity.id}
                        />
                      ))}
                    </ol>
                  )}
                </div>
                {activeQuestionMode === "self_paced" ? (
                  <div className="grid gap-3 lg:grid-cols-2">
                    {activities.map((activity) => (
                      <div
                        className={
                          activity.type === "open_text" ? "lg:col-span-2" : ""
                        }
                        key={activity.id}
                      >
                        <ActivityResponseSummary
                          activity={activity}
                          responses={responses.filter(
                            (response) => response.activity_id === activity.id,
                          )}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <ActivityResponseSummary
                    activity={currentActivity}
                    responses={currentActivityResponses}
                  />
                )}
              </section>
              <footer
                className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/90 backdrop-blur"
                ref={footerRef}
              >
                <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
                  {joinUrl && (
                    <QRCodeSVG
                      className="hidden shrink-0 rounded-md border border-line bg-white p-1 sm:block"
                      includeMargin={false}
                      size={64}
                      title="Scan to join the workshop"
                      value={joinUrl}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted">Room code</p>
                    <p className="font-mono text-2xl font-medium tracking-[0.14em] text-ink">
                      {workshop.room_code}
                    </p>
                    {joinUrl && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <a
                          className="max-w-full truncate text-xs text-muted hover:text-ink"
                          href={joinUrl}
                        >
                          {joinUrl}
                        </a>
                        <button
                          className="link text-xs"
                          onClick={() => void copyJoinLink()}
                          type="button"
                        >
                          Copy join link
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeQuestionMode === "self_paced" ? (
                      <p className="max-w-56 text-sm text-muted">
                        Participants can answer questions in any order.
                      </p>
                    ) : nextActivity ? (
                      <button
                        className="btn btn-dark btn-lg"
                        disabled={isActionPending}
                        onClick={() => void startActivity(nextActivity.id)}
                        type="button"
                      >
                        {isActionPending ? "Starting..." : "Next question"}
                      </button>
                    ) : (
                      <p className="text-sm text-muted">
                        All questions are complete.
                      </p>
                    )}
                    <button
                      className="btn btn-danger btn-lg"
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
              className="panel overflow-hidden"
            >
              <div className="grid gap-10 p-6 sm:p-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                <div className="min-w-0">
                  <h2
                    className="text-lg font-semibold"
                    id="room-status-heading"
                  >
                    Waiting room
                  </h2>
                  <p className="mt-1 max-w-md text-sm leading-relaxed text-muted">
                    To join this room, scan the QR code, or join the link below,
                    or enter the JOIN CODE inside the main page.
                  </p>
                  <p className="mt-8 text-xs text-muted">Join code</p>
                  <p className="mt-1 font-mono text-5xl font-medium tracking-[0.16em] text-ink sm:text-7xl">
                    {workshop.room_code}
                  </p>
                  {joinUrl && (
                    <a
                      className="mt-3 block max-w-full break-all text-sm text-muted hover:text-ink"
                      href={joinUrl}
                    >
                      {joinUrl}
                    </a>
                  )}
                  <div className="mt-6 flex flex-wrap items-center gap-4">
                    <p
                      aria-live="polite"
                      className="num flex items-center gap-2 text-sm font-medium"
                    >
                      <span className="live-dot" />
                      {participantLabel}
                    </p>
                    {joinUrl && (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => void copyJoinLink()}
                        type="button"
                      >
                        Copy join link
                      </button>
                    )}
                  </div>
                </div>
                {joinUrl && (
                  <QRCodeSVG
                    className="justify-self-center rounded-xl border border-line bg-white p-3"
                    includeMargin={false}
                    size={208}
                    title="Scan to join the workshop"
                    value={joinUrl}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-line bg-canvas/60 px-6 py-4 sm:px-10">
                {nextActivity ? (
                  <button
                    className="btn btn-dark btn-lg"
                    disabled={isActionPending}
                    onClick={() => void startActivity(nextActivity.id)}
                    type="button"
                  >
                    {isActionPending ? "Starting..." : "Start first activity"}
                  </button>
                ) : (
                  <p className="mr-auto text-sm text-muted">
                    Add questions before starting.
                  </p>
                )}
                <button
                  className="btn btn-danger btn-lg"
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
          <section className="panel px-6 py-14 text-center">
            <h2 className="text-lg font-semibold">
              {workshop.status === "ended" ? "Room ended" : "Room not started"}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted">
              {workshop.status === "ended"
                ? "Participants can no longer join. Their responses are saved with this room."
                : "Start a room from the host home page when you’re ready."}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {workshop.status === "ended" && (
                <Link
                  className="btn btn-dark"
                  href={`/host/${workshopId}/dashboard`}
                >
                  View results and AI summary
                </Link>
              )}
              <Link className="btn btn-secondary" href="/host">
                Return to host home
              </Link>
            </div>
          </section>
        )}
      </main>
    </HostCanvas>
  );
}
