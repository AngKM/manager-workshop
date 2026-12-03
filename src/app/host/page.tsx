"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";

type Workshop = {
  id: string;
  title: string;
  room_code: string;
  status: "draft" | "live" | "ended";
};

type Activity = {
  id: string;
  order_index: number;
  type: "rating" | "poll" | "ranking" | "open_text";
  prompt_text: string;
  category: "strength" | "weakness" | "blocker";
  options_json: unknown;
};

const questionTypes: Activity["type"][] = [
  "rating",
  "poll",
  "ranking",
  "open_text",
];
const categories: Activity["category"][] = [
  "strength",
  "weakness",
  "blocker",
];

export default function HostPage() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [selectedWorkshopId, setSelectedWorkshopId] = useState("");
  const [activities, setActivities] = useState<Activity[]>([]);
  const [workshopTitle, setWorkshopTitle] = useState("");
  const [promptText, setPromptText] = useState("");
  const [questionType, setQuestionType] =
    useState<Activity["type"]>("open_text");
  const [category, setCategory] =
    useState<Activity["category"]>("weakness");
  const [optionText, setOptionText] = useState("");
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const currentUserId = useRef<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const supabase = createSupabaseBrowserClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) {
        return;
      }

      const nextUser = session?.user ?? null;
      const nextUserId = nextUser?.id ?? null;

      if (currentUserId.current !== nextUserId) {
        currentUserId.current = nextUserId;
        setWorkshops([]);
        setSelectedWorkshopId("");
        setActivities([]);
        setIsLoading(true);
      }

      setUser(nextUser);
      setIsAuthLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }

    let isMounted = true;

    async function loadWorkshops() {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase
          .from("sessions")
          .select("id, title, room_code, status")
          .order("created_at", { ascending: false });

        if (error) {
          throw new Error(getSupabaseErrorMessage(error));
        }

        if (isMounted) {
          const loadedWorkshops = data as Workshop[];
          setWorkshops(loadedWorkshops);
          setSelectedWorkshopId(loadedWorkshops[0]?.id ?? "");
        }
      } catch (error) {
        if (isMounted) {
          setMessage(
            error instanceof Error ? error.message : "Could not load workshops.",
          );
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadWorkshops();

    return () => {
      isMounted = false;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !selectedWorkshopId) {
      return;
    }

    let isMounted = true;

    async function loadActivities() {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase
          .from("activities")
          .select("id, order_index, type, prompt_text, category, options_json")
          .eq("session_id", selectedWorkshopId)
          .order("order_index", { ascending: true });

        if (error) {
          throw new Error(getSupabaseErrorMessage(error));
        }

        if (isMounted) {
          setActivities(data as Activity[]);
        }
      } catch (error) {
        if (isMounted) {
          setMessage(
            error instanceof Error ? error.message : "Could not load questions.",
          );
        }
      }
    }

    void loadActivities();

    return () => {
      isMounted = false;
    };
  }, [selectedWorkshopId, user]);

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsAuthenticating(true);
    setAuthMessage("");

    try {
      const supabase = createSupabaseBrowserClient();
      const email = authEmail.trim();

      if (authMode === "sign_up") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password: authPassword,
          options: {
            emailRedirectTo: `${window.location.origin}/host`,
          },
        });

        if (error) {
          throw error;
        }

        setAuthPassword("");
        if (!data.session) {
          setAuthMessage(
            "Account created. Check your email to confirm it, then sign in.",
          );
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password: authPassword,
        });

        if (error) {
          throw error;
        }

        setAuthPassword("");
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
    setIsSaving(true);
    setMessage("");

    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase
        .from("sessions")
        .insert({
          title: workshopTitle.trim(),
          room_code: `LD-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
          status: "draft",
        })
        .select("id, title, room_code, status")
        .single();

      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      const workshop = data as Workshop;
      setWorkshops((current) => [workshop, ...current]);
      setActivities([]);
      setSelectedWorkshopId(workshop.id);
      setWorkshopTitle("");
      setMessage(`Workshop created. Room code: ${workshop.room_code}`);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not create workshop.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function createQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const options = optionText
      .split(/\r?\n/)
      .map((option) => option.trim())
      .filter(Boolean);

    if (
      (questionType === "poll" || questionType === "ranking") &&
      options.length < 2
    ) {
      setMessage("Add at least two answer options, one per line.");
      return;
    }

    setIsSaving(true);
    setMessage("");

    try {
      const supabase = createSupabaseBrowserClient();
      const optionsJson =
        questionType === "rating"
          ? { min: 1, max: 5 }
          : questionType === "poll" || questionType === "ranking"
            ? options
            : [];

      const { data, error } = await supabase
        .from("activities")
        .insert({
          session_id: selectedWorkshopId,
          order_index: activities.length + 1,
          type: questionType,
          prompt_text: promptText.trim(),
          category,
          options_json: optionsJson,
        })
        .select("id, order_index, type, prompt_text, category, options_json")
        .single();

      if (error) {
        throw new Error(getSupabaseErrorMessage(error));
      }

      setActivities((current) => [...current, data as Activity]);
      setPromptText("");
      setOptionText("");
      setMessage("Question added to the workshop.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save the question.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  const selectedWorkshop = workshops.find(
    (workshop) => workshop.id === selectedWorkshopId,
  );
  const needsOptions = questionType === "poll" || questionType === "ranking";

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
            Sign in to prepare workshops and manage your questions.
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
              onChange={(event) => setAuthEmail(event.target.value)}
              required
              type="email"
              value={authEmail}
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
              onChange={(event) => setAuthPassword(event.target.value)}
              required
              type="password"
              value={authPassword}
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

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
            Lead+D Lab · Host workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold">Build your workshop</h1>
          <p className="mt-3 text-gray-600">
            Create a workshop, then add the questions you want managers to answer.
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

      <section className="grid gap-8 md:grid-cols-2">
        <form
          className="flex flex-col gap-4 rounded-lg border border-gray-200 p-5"
          onSubmit={createWorkshop}
        >
          <h2 className="text-xl font-semibold">Workshop</h2>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="workshop-title">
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
            disabled={isSaving}
            type="submit"
          >
            Create workshop
          </button>

          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="workshop-select">
            Or select an existing workshop
            <select
              className="rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900"
              disabled={isLoading || workshops.length === 0}
              id="workshop-select"
              onChange={(event) => {
                setActivities([]);
                setSelectedWorkshopId(event.target.value);
              }}
              value={selectedWorkshopId}
            >
              {workshops.length === 0 ? (
                <option value="">No workshops yet</option>
              ) : (
                workshops.map((workshop) => (
                  <option key={workshop.id} value={workshop.id}>
                    {workshop.title} · {workshop.room_code}
                  </option>
                ))
              )}
            </select>
          </label>

          {selectedWorkshop && (
            <p className="text-sm text-gray-600">
              Room code: <strong>{selectedWorkshop.room_code}</strong> ·{" "}
              {selectedWorkshop.status}
            </p>
          )}
        </form>

        <form
          className="flex flex-col gap-4 rounded-lg border border-gray-200 p-5"
          onSubmit={createQuestion}
        >
          <h2 className="text-xl font-semibold">Add a question</h2>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="prompt">
            Question prompt
            <textarea
              className="min-h-24 rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900 placeholder:text-gray-500"
              id="prompt"
              maxLength={1000}
              onChange={(event) => setPromptText(event.target.value)}
              placeholder="What feels hardest about leading your team?"
              required
              value={promptText}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="question-type">
              Response type
              <select
                className="rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900"
                id="question-type"
                onChange={(event) =>
                  setQuestionType(event.target.value as Activity["type"])
                }
                value={questionType}
              >
                {questionTypes.map((type) => (
                  <option key={type} value={type}>
                    {type.replace("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="category">
              Insight category
              <select
                className="rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900"
                id="category"
                onChange={(event) =>
                  setCategory(event.target.value as Activity["category"])
                }
                value={category}
              >
                {categories.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {needsOptions && (
            <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="options">
              Answer options (one per line)
              <textarea
                className="min-h-24 rounded-md border border-gray-300 bg-white px-3 py-2 font-normal text-gray-900 placeholder:text-gray-500"
                id="options"
                onChange={(event) => setOptionText(event.target.value)}
                placeholder={"Unclear priorities\nToo little time\nNot enough support"}
                required
                value={optionText}
              />
            </label>
          )}
          {questionType === "rating" && (
            <p className="text-sm text-gray-600">
              Rating questions use a 1–5 scale.
            </p>
          )}
          <button
            className="w-fit rounded-md bg-blue-700 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!selectedWorkshopId || isSaving}
            type="submit"
          >
            Add question
          </button>
        </form>
      </section>

      <section aria-labelledby="questions-heading">
        <h2 className="text-xl font-semibold" id="questions-heading">
          Questions in this workshop
        </h2>
        {activities.length === 0 ? (
          <p className="mt-3 text-gray-600">
            {isLoading
              ? "Loading workshops..."
              : "No questions yet. Add the first question above."}
          </p>
        ) : (
          <ol className="mt-4 flex flex-col gap-3">
            {activities.map((activity) => (
              <li
                className="rounded-lg border border-gray-200 p-4"
                key={activity.id}
              >
                <p className="font-medium">
                  {activity.order_index}. {activity.prompt_text}
                </p>
                <p className="mt-1 text-sm capitalize text-gray-600">
                  {activity.type.replace("_", " ")} · {activity.category}
                </p>
              </li>
            ))}
          </ol>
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
