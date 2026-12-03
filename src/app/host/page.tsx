"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";
import { useHostUser } from "@/lib/supabase/use-host-user";
import {
  CenteredMessage,
  HostCanvas,
  HostTopBar,
  StatusBadge,
} from "@/components/ui/host-shell";

type Workshop = {
  id: string;
  title: string;
  room_code: string;
  status: "draft" | "live" | "ended";
};

export default function HostPage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useHostUser();
  const [authMode, setAuthMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [workshopTitle, setWorkshopTitle] = useState("");
  const [createError, setCreateError] = useState("");
  const createDialogRef = useRef<HTMLDialogElement>(null);

  function openCreateDialog() {
    setWorkshopTitle("");
    setCreateError("");
    createDialogRef.current?.showModal();
  }

  function closeCreateDialog() {
    createDialogRef.current?.close();
  }
  const [message, setMessage] = useState("");
  const [isCreatingWorkshop, setIsCreatingWorkshop] = useState(false);
  const [openingWorkshopId, setOpeningWorkshopId] = useState<string | null>(
    null,
  );

  const userId = user?.id;

  useEffect(() => {
    if (!userId) {
      return;
    }

    const loadingUserId = userId;
    let isMounted = true;

    async function loadWorkshops() {
      try {
        const { data, error } = await createSupabaseBrowserClient()
          .from("sessions")
          .select("id, title, room_code, status")
          .order("created_at", { ascending: false });

        if (error) {
          throw new Error(getSupabaseErrorMessage(error));
        }

        if (isMounted) {
          setWorkshops(data);
          setLoadedUserId(loadingUserId);
        }
      } catch (error) {
        if (isMounted) {
          setMessage(
            error instanceof Error ? error.message : "Could not load workshops.",
          );
          setLoadedUserId(loadingUserId);
        }
      }
    }

    void loadWorkshops();

    return () => {
      isMounted = false;
    };
  }, [userId]);

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsAuthenticating(true);
    setAuthMessage("");

    try {
      const supabase = createSupabaseBrowserClient();
      const normalizedEmail = email.trim();

      if (authMode === "sign_up") {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/host`,
          },
        });

        if (error) {
          throw error;
        }

        setPassword("");
        if (!data.session) {
          setAuthMessage(
            "Account created. Check your email to confirm it, then sign in.",
          );
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (error) {
          throw error;
        }

        setPassword("");
      }
    } catch (error) {
      setAuthMessage(
        error instanceof Error ? error.message : "Authentication failed.",
      );
    } finally {
      setIsAuthenticating(false);
    }
  }

  async function signOut() {
    setMessage("");

    try {
      const { error } = await createSupabaseBrowserClient().auth.signOut();
      if (error) {
        throw error;
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sign out.");
    }
  }

  async function createWorkshop(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsCreatingWorkshop(true);
    setCreateError("");

    try {
      const { data, error } = await createSupabaseBrowserClient()
        .from("sessions")
        .insert({
          title: workshopTitle.trim(),
          status: "draft",
        })
        .select("id")
        .single();

      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      router.push(`/host/${data.id}`);
    } catch (error) {
      setCreateError(
        error instanceof Error ? error.message : "Could not create workshop.",
      );
    } finally {
      setIsCreatingWorkshop(false);
    }
  }

  async function startRoom(workshop: Workshop) {
    setOpeningWorkshopId(workshop.id);
    setMessage("");

    try {
      const { data, error } = await createSupabaseBrowserClient().rpc(
        "open_activity_room",
        { p_session_id: workshop.id },
      );
      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }
      if (
        typeof data !== "object" ||
        data === null ||
        Array.isArray(data)
      ) {
        throw new Error("The server returned invalid room details.");
      }
      const roomCode = data.room_code;
      const roomRunId = data.room_run_id;
      if (
        typeof roomCode !== "string" ||
        !/^[A-Z0-9]{6}$/.test(roomCode) ||
        typeof roomRunId !== "string"
      ) {
        throw new Error("The server returned invalid room details.");
      }

      setWorkshops((current) =>
        current.map((item) =>
          item.id === workshop.id
            ? {
                ...item,
                room_code: roomCode,
                status: "live",
              }
            : item,
        ),
      );
      router.push(`/host/${workshop.id}/room`);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not start a room.",
      );
    } finally {
      setOpeningWorkshopId(null);
    }
  }

  if (isAuthLoading) {
    return <CenteredMessage>Loading host account...</CenteredMessage>;
  }

  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-5 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center text-center">
            <span
              aria-hidden
              className="mb-6 flex size-10 flex-col justify-center gap-[4px] rounded-xl bg-ink px-[10px]"
            >
              <span className="h-[4px] w-full rounded-full bg-[#3fc48a]" />
              <span className="h-[4px] w-3/4 rounded-full bg-[#f0a93b]" />
              <span className="h-[4px] w-1/2 rounded-full bg-[#ef6b80]" />
            </span>
            <h1 className="text-2xl font-semibold tracking-tight">
              {authMode === "sign_in" ? "Host sign in" : "Create a host account"}
            </h1>
            <p className="mt-2 text-sm text-muted">
              Sign in to prepare and manage your workshops.
            </p>
          </div>

          <form
            className="panel flex flex-col gap-4 p-6 shadow-[0_1px_2px_rgb(16_24_40/0.04)]"
            onSubmit={handleAuth}
          >
            <label className="field-label" htmlFor="host-email">
              Email
              <input
                autoComplete="email"
                className="input"
                id="host-email"
                onChange={(event) => setEmail(event.target.value)}
                required
                type="email"
                value={email}
              />
            </label>
            <label className="field-label" htmlFor="host-password">
              Password
              <input
                autoComplete={
                  authMode === "sign_up" ? "new-password" : "current-password"
                }
                className="input"
                id="host-password"
                minLength={8}
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
            </label>
            <button
              className="btn btn-dark mt-1 w-full"
              disabled={isAuthenticating}
              type="submit"
            >
              {isAuthenticating
                ? "Please wait..."
                : authMode === "sign_in"
                  ? "Sign in"
                  : "Create account"}
            </button>
          </form>

          {authMessage && (
            <p aria-live="polite" className="notice mt-4">
              {authMessage}
            </p>
          )}

          <p className="mt-6 text-center text-sm text-muted">
            <button
              className="link"
              onClick={() => {
                setAuthMode(authMode === "sign_in" ? "sign_up" : "sign_in");
                setAuthMessage("");
              }}
              type="button"
            >
              {authMode === "sign_in"
                ? "New host? Create an account"
                : "Already have an account? Sign in"}
            </button>
          </p>
        </div>
      </main>
    );
  }

  const isLoadingWorkshops = loadedUserId !== user.id;
  const visibleWorkshops =
    loadedUserId === user.id ? workshops : [];

  return (
    <HostCanvas>
      <HostTopBar
        crumbs={[{ label: "Workshops" }]}
        email={user.email}
        onSignOut={() => void signOut()}
      />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Your workshops
            </h1>
            <p className="mt-1 text-sm text-muted">
              Create workshops, prepare activities, or start a participant room.
            </p>
          </div>
          <button
            className="btn btn-dark"
            onClick={openCreateDialog}
            type="button"
          >
            <span aria-hidden className="-ml-0.5 text-base leading-none">
              +
            </span>
            New workshop
          </button>
        </div>

        <dialog
          aria-labelledby="create-workshop-heading"
          className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-0 text-ink shadow-[0_24px_64px_rgb(16_24_40/0.18)] backdrop:bg-ink/30 backdrop:backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isCreatingWorkshop) {
              closeCreateDialog();
            }
          }}
          onClose={() => setCreateError("")}
          ref={createDialogRef}
        >
          <form className="flex flex-col" onSubmit={createWorkshop}>
            <div className="px-6 pb-2 pt-6">
              <h2
                className="text-lg font-semibold tracking-tight"
                id="create-workshop-heading"
              >
                Create a new workshop
              </h2>
              <p className="mt-1 text-sm text-muted">
                You can add questions and choose pacing on the next screen.
              </p>
            </div>
            <div className="px-6 py-4">
              <label className="field-label" htmlFor="workshop-title">
                Workshop name
                <input
                  autoFocus
                  className="input"
                  id="workshop-title"
                  maxLength={120}
                  onChange={(event) => setWorkshopTitle(event.target.value)}
                  placeholder="e.g. First-Time Manager Lab, March cohort"
                  required
                  value={workshopTitle}
                />
              </label>
              {createError && (
                <p aria-live="polite" className="notice notice-error mt-3">
                  {createError}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-line bg-canvas/60 px-6 py-3">
              <button
                className="btn btn-ghost"
                disabled={isCreatingWorkshop}
                onClick={closeCreateDialog}
                type="button"
              >
                Cancel
              </button>
              <button
                className="btn btn-dark"
                disabled={isCreatingWorkshop || !workshopTitle.trim()}
                type="submit"
              >
                {isCreatingWorkshop ? "Creating..." : "Create workshop"}
              </button>
            </div>
          </form>
        </dialog>

        {message && (
          <p aria-live="polite" className="notice notice-error">
            {message}
          </p>
        )}

        <section aria-labelledby="workshops-heading" className="panel overflow-hidden">
          <div className="panel-header">
            <h2 className="text-sm font-medium" id="workshops-heading">
              Choose a workshop
            </h2>
            {!isLoadingWorkshops && (
              <span className="num text-xs text-muted">
                {visibleWorkshops.length}{" "}
                {visibleWorkshops.length === 1 ? "workshop" : "workshops"}
              </span>
            )}
          </div>
          {isLoadingWorkshops ? (
            <p className="px-5 py-10 text-center text-sm text-muted">
              Loading your workshops...
            </p>
          ) : visibleWorkshops.length === 0 ? (
            <div className="px-5 py-14 text-center">
              <p className="text-sm font-medium">No workshops yet</p>
              <p className="mt-1 text-sm text-muted">
                Create one to start preparing activities.
              </p>
              <button
                className="btn btn-secondary btn-sm mt-4"
                onClick={openCreateDialog}
                type="button"
              >
                New workshop
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {visibleWorkshops.map((workshop) => (
                <li key={workshop.id}>
                  <article className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-canvas/60 md:flex-row md:items-center md:gap-6">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Link
                          className="truncate font-medium text-ink hover:text-accent"
                          href={`/host/${workshop.id}`}
                        >
                          {workshop.title}
                        </Link>
                        <StatusBadge status={workshop.status} />
                      </div>
                      {workshop.status === "live" && (
                        <span className="mt-1 block text-sm text-muted">
                          Room code:{" "}
                          <span className="font-mono text-ink-2">
                            {workshop.room_code}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="btn btn-ghost btn-sm"
                        href={`/host/${workshop.id}`}
                      >
                        Manage activities
                      </Link>
                      <Link
                        className="btn btn-ghost btn-sm"
                        href={`/host/${workshop.id}/dashboard`}
                      >
                        Analysis dashboard
                      </Link>
                      {workshop.status === "live" ? (
                        <Link
                          className="btn btn-primary btn-sm"
                          href={`/host/${workshop.id}/room`}
                        >
                          Continue live room
                        </Link>
                      ) : (
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={openingWorkshopId !== null}
                          onClick={() => void startRoom(workshop)}
                          type="button"
                        >
                          {openingWorkshopId === workshop.id
                            ? "Starting room..."
                            : workshop.status === "ended"
                              ? "Start new room"
                              : "Start room"}
                        </button>
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </HostCanvas>
  );
}
