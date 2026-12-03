"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errors";

export default function SupabaseCheckPage() {
  const [message, setMessage] = useState("");
  const [isChecking, setIsChecking] = useState(false);

  async function checkConnection() {
    setIsChecking(true);
    setMessage("Checking Supabase connection...");

    let supabase: ReturnType<typeof createSupabaseBrowserClient> | undefined;
    let testSessionId: string | undefined;
    let result = "";

    try {
      supabase = createSupabaseBrowserClient();

      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(`Could not check the host session: ${sessionError.message}`);
      }

      if (!session) {
        throw new Error("Sign in at /host before running the database check.");
      }

      const { data: inserted, error: insertError } = await supabase
        .from("sessions")
        .insert({
          room_code: `CHECK${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          title: "Temporary Supabase connection check",
          status: "draft",
        })
        .select("id, room_code")
        .single();

      if (insertError) {
        throw new Error(
          `Write failed: ${getSupabaseErrorMessage(insertError)}`,
        );
      }

      testSessionId = inserted.id;

      const { data: fetched, error: fetchError } = await supabase
        .from("sessions")
        .select("id, room_code")
        .eq("id", testSessionId)
        .single();

      if (fetchError) {
        throw new Error(`Read failed: ${getSupabaseErrorMessage(fetchError)}`);
      }

      if (
        fetched.id !== inserted.id ||
        fetched.room_code !== inserted.room_code
      ) {
        throw new Error("Read returned a row that did not match the test write.");
      }

      result = `Write and read succeeded for room ${fetched.room_code}.`;
    } catch (error) {
      result = error instanceof Error ? error.message : "Unexpected connection error.";
    } finally {
      if (supabase && testSessionId) {
        try {
          const { error: deleteError } = await supabase
            .from("sessions")
            .delete()
            .eq("id", testSessionId);

          if (deleteError) {
            result += ` Cleanup failed: ${getSupabaseErrorMessage(deleteError)}`;
          } else {
            result += " Temporary test row deleted.";
          }
        } catch (error) {
          result += ` Cleanup failed: ${
            error instanceof Error ? error.message : "Unexpected error."
          }`;
        }
      }

      setMessage(result);
      setIsChecking(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center gap-6 px-6 py-12">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
          Lead+D Lab
        </p>
        <h1 className="mt-2 text-3xl font-bold">Supabase connection check</h1>
        <p className="mt-3 text-gray-600">
          This test creates a temporary session, reads it back, and deletes it.
        </p>
      </div>

      <button
        className="w-fit rounded-md bg-blue-700 px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isChecking}
        onClick={checkConnection}
        type="button"
      >
        {isChecking ? "Checking..." : "Test database read and write"}
      </button>

      {message && (
        <p aria-live="polite" className="break-words rounded-md bg-gray-100 p-4">
          {message}
        </p>
      )}
    </main>
  );
}
