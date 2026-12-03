"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";
import { useHostUser } from "@/lib/supabase/use-host-user";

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
    setMessage("");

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
      setMessage(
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
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl items-center px-6 py-12">
        <p>Loading host account...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center gap-6 px-6 py-12">
        <header>
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
            Lead+D Lab · Host workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold">
            {authMode === "sign_in" ? "Host sign in" : "Create a host account"}
          </h1>
          <p className="mt-3 text-gray-600">
            Sign in to prepare and manage your workshops.
          </p>
        </header>

        <form
          className="flex flex-col gap-4 rounded-lg border border-gray-200 p-5"
          onSubmit={handleAuth}
        >
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="host-email">
            Email
            <input
              autoComplete="email"
              className="rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900"
              id="host-email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="host-password">
            Password
            <input
              autoComplete={
                authMode === "sign_up" ? "new-password" : "current-password"
              }
              className="rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900"
              id="host-password"
              minLength={8}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          <button
            className="w-fit rounded-md bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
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

        <button
          className="w-fit font-semibold text-blue-700"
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

        {authMessage && (
          <p aria-live="polite" className="break-words rounded-md bg-gray-100 p-4">
            {authMessage}
          </p>
        )}
      </main>
    );
  }

  const isLoadingWorkshops = loadedUserId !== user.id;
  const visibleWorkshops =
    loadedUserId === user.id ? workshops : [];

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
            Lead+D Lab · Host workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold">Your workshops</h1>
          <p className="mt-3 text-gray-600">
            Create workshops, prepare activities, or start a participant room.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-600">{user.email}</span>
          <button
            className="rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold"
            onClick={signOut}
            type="button"
          >
            Sign out
          </button>
        </div>
      </header>

      <form
        className="flex flex-col gap-4 rounded-lg border border-gray-200 p-5 sm:flex-row sm:items-end"
        onSubmit={createWorkshop}
      >
        <label className="flex flex-1 flex-col gap-2 text-sm font-medium" htmlFor="workshop-title">
          Create a new workshop
          <input
            className="rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900 placeholder:text-gray-500"
            id="workshop-title"
            maxLength={120}
            onChange={(event) => setWorkshopTitle(event.target.value)}
            placeholder="First-Time Manager Lab"
            required
            value={workshopTitle}
          />
        </label>
        <button
          className="w-fit rounded-md bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
          disabled={isCreatingWorkshop}
          type="submit"
        >
          {isCreatingWorkshop ? "Creating..." : "Create workshop"}
        </button>
      </form>

      <section aria-labelledby="workshops-heading">
        <h2 className="text-xl font-semibold" id="workshops-heading">
          Choose a workshop
        </h2>
        {isLoadingWorkshops ? (
          <p className="mt-3 text-gray-600">Loading your workshops...</p>
        ) : visibleWorkshops.length === 0 ? (
          <p className="mt-3 text-gray-600">
            No workshops yet. Create one above to start preparing activities.
          </p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">
            {visibleWorkshops.map((workshop) => (
              <li key={workshop.id}>
                <article className="rounded-lg border border-gray-200 p-5">
                  <Link
                    className="text-lg font-semibold text-blue-800 hover:underline focus-visible:outline-2 focus-visible:outline-blue-700"
                    href={`/host/${workshop.id}`}
                  >
                    {workshop.title}
                  </Link>
                  {workshop.status === "live" && (
                    <span className="mt-2 block text-sm text-gray-600">
                      Room code: {workshop.room_code}
                    </span>
                  )}
                  <span className="mt-1 block text-sm capitalize text-gray-600">
                    {workshop.status}
                  </span>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <Link
                      className="rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold hover:bg-gray-50"
                      href={`/host/${workshop.id}`}
                    >
                      Manage activities
                    </Link>
                    <Link
                      className="rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold hover:bg-gray-50"
                      href={`/host/${workshop.id}/dashboard`}
                    >
                      Analysis dashboard
                    </Link>
                    {workshop.status === "live" ? (
                      <Link
                        className="rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                        href={`/host/${workshop.id}/room`}
                      >
                        Continue live room
                      </Link>
                    ) : (
                      <button
                        className="rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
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

      {message && (
        <p aria-live="polite" className="break-words rounded-md bg-gray-100 p-4">
          {message}
        </p>
      )}
    </main>
  );
}
