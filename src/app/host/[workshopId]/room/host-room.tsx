"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { QRCodeSVG } from "qrcode.react";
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
};

export default function HostRoom({ workshopId }: { workshopId: string }) {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useHostUser();
  const [workshop, setWorkshop] = useState<Workshop | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadedForKey, setLoadedForKey] = useState("");
  const [participantCount, setParticipantCount] = useState<number | null>(null);
  const [participantCountError, setParticipantCountError] = useState("");
  const [isActionPending, setIsActionPending] = useState(false);
  const [message, setMessage] = useState("");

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
              "id, title, room_code, status, current_activity_id, current_room_run_id",
            )
            .eq("id", workshopId)
            .maybeSingle(),
          supabase
            .from("activities")
            .select("id, order_index")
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
  const nextActivity =
    activities[currentActivityIndex < 0 ? 0 : currentActivityIndex + 1];
  const joinUrl =
    siteOrigin && workshop.status === "live"
      ? `${siteOrigin}/join?code=${encodeURIComponent(workshop.room_code)}`
      : "";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-6 px-5 py-6 sm:px-8 sm:py-10">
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
          <Link
            className="mt-2 inline-block text-sm font-semibold text-blue-800 underline"
            href={`/host/${workshopId}`}
          >
            Edit activities
          </Link>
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
                {workshop.current_activity_id ? "Room is live" : "Waiting room"}
              </h2>
              <p className="mt-2 max-w-xl text-gray-700">
                {workshop.current_activity_id
                  ? `Activity ${currentActivityIndex + 1} of ${activities.length} is live. Participants can see it on their devices.`
                  : "Participants will only see a waiting message until you start an activity."}
              </p>
              <p className="mt-6 text-sm font-semibold text-gray-700">
                Join code
              </p>
              <p className="text-5xl font-bold tracking-[0.2em] text-blue-950">
                {workshop.room_code}
              </p>
              <p aria-live="polite" className="mt-4 font-semibold">
                {participantCountError ||
                  (participantCount === null
                    ? "Loading participant count..."
                    : `${participantCount} ${
                        participantCount === 1 ? "person" : "people"
                      } joined`)}
              </p>
              {joinUrl && (
                <a
                  className="mt-2 inline-block font-semibold text-blue-800 underline"
                  href={joinUrl}
                >
                  Open participant join page
                </a>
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
                {isActionPending
                  ? "Starting..."
                  : workshop.current_activity_id
                    ? "Start next activity"
                    : "Start first activity"}
              </button>
            ) : (
              <p className="mr-auto text-sm font-semibold text-gray-700">
                {activities.length === 0
                  ? "Add activities before starting."
                  : "All activities are complete."}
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
