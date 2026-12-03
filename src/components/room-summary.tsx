"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { requestRoomSummary } from "@/lib/request-room-summary";
import {
  PENDING_TIMEOUT_MS,
  ROOM_SUMMARY_COLUMNS,
  parseRoomSummaryContent,
  type RoomSummaryRow,
} from "@/lib/room-summary";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const POLL_MS = 4000;

function isActivelyPending(row: RoomSummaryRow | null) {
  return (
    row?.status === "pending" &&
    Date.now() - new Date(row.updated_at).getTime() < PENDING_TIMEOUT_MS
  );
}

function FindingList({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-lg bg-white p-4">
      <h3 className="text-sm font-bold text-gray-900">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500">Nothing notable.</p>
      ) : (
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed text-gray-800">
          {items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function RoomSummary({
  roomRunId,
  runStatus,
  runEndedAt,
  currentResponseCount,
}: {
  roomRunId: string;
  runStatus: "live" | "ended";
  runEndedAt: string | null;
  currentResponseCount: number;
}) {
  const [row, setRow] = useState<RoomSummaryRow | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const autoTriggered = useRef(false);

  const generate = useCallback(
    async (force: boolean) => {
      setIsRequesting(true);
      setErrorMessage("");
      try {
        setRow(await requestRoomSummary(roomRunId, { force }));
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "Could not generate the summary.",
        );
      } finally {
        setIsRequesting(false);
      }
    },
    [roomRunId],
  );

  // Load any stored summary for this run. Once the room has ended, make sure a
  // final summary exists: this covers the case where the automatic request
  // sent by the host room when the room ended didn't complete.
  useEffect(() => {
    let isMounted = true;
    async function load() {
      const { data, error } = await createSupabaseBrowserClient()
        .from("room_run_summaries")
        .select(ROOM_SUMMARY_COLUMNS)
        .eq("room_run_id", roomRunId)
        .maybeSingle();
      if (!isMounted) return;
      setHasLoaded(true);
      if (error) {
        setErrorMessage(
          /room_run_summaries/.test(error.message)
            ? "AI summaries are not installed yet. Run supabase/migrations/007_room_summaries.sql."
            : error.message,
        );
        return;
      }
      setRow(data);

      const shouldGenerate =
        !autoTriggered.current &&
        runStatus === "ended" &&
        currentResponseCount > 0 &&
        !isActivelyPending(data) &&
        data?.status !== "failed" &&
        (data === null ||
          data.status === "pending" ||
          (runEndedAt !== null &&
            new Date(data.updated_at) < new Date(runEndedAt)));
      if (shouldGenerate) {
        autoTriggered.current = true;
        void generate(false);
      }
    }
    void load();
    return () => {
      isMounted = false;
    };
  }, [currentResponseCount, generate, roomRunId, runEndedAt, runStatus]);

  // While another request (e.g. from the host room) is generating, poll for it.
  useEffect(() => {
    if (isRequesting || !isActivelyPending(row)) return;
    const timer = window.setTimeout(async () => {
      const { data } = await createSupabaseBrowserClient()
        .from("room_run_summaries")
        .select(ROOM_SUMMARY_COLUMNS)
        .eq("room_run_id", roomRunId)
        .maybeSingle();
      setRow(data);
    }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [isRequesting, roomRunId, row]);

  const content =
    row?.status === "ready" ? parseRoomSummaryContent(row.summary_json) : null;
  const isGenerating = isRequesting || isActivelyPending(row);
  const newResponses = content ? currentResponseCount - row!.response_count : 0;

  return (
    <section
      aria-labelledby="room-ai-summary"
      className="rounded-xl border border-violet-200 bg-violet-50 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-violet-800">
            AI summary
          </p>
          <h2 className="mt-1 text-2xl font-bold" id="room-ai-summary">
            Room insights and next steps
          </h2>
        </div>
        {(content || row?.status === "failed" || runStatus === "live" || errorMessage) &&
          currentResponseCount > 0 && (
            <button
              className="rounded-md bg-violet-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
              disabled={isGenerating}
              onClick={() => void generate(true)}
              type="button"
            >
              {isGenerating
                ? "Generating..."
                : content
                  ? "Regenerate"
                  : runStatus === "live" && !row
                    ? "Generate preview now"
                    : "Try again"}
            </button>
          )}
      </div>

      {errorMessage && (
        <p aria-live="polite" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-900">
          {errorMessage}
        </p>
      )}

      {!hasLoaded ? (
        <p className="mt-4 text-sm text-gray-700">Loading summary...</p>
      ) : isGenerating ? (
        <p aria-live="polite" className="mt-4 text-sm text-gray-800">
          Analysing every question with the local model. This can take a minute...
        </p>
      ) : content ? (
        <div className="mt-4 flex flex-col gap-4">
          <p className="leading-relaxed text-gray-900">{content.overview}</p>

          <div className="grid gap-3 md:grid-cols-3">
            <FindingList items={content.strengths} title="Strengths" />
            <FindingList items={content.challenges} title="Challenges and gaps" />
            <FindingList items={content.blockers} title="Organizational blockers" />
          </div>

          <div className="rounded-lg bg-white p-4">
            <h3 className="text-sm font-bold text-gray-900">Recommended next steps</h3>
            {content.next_steps.length === 0 ? (
              <p className="mt-2 text-sm text-gray-500">No next steps suggested.</p>
            ) : (
              <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5 text-sm leading-relaxed text-gray-800">
                {content.next_steps.map((step, index) => (
                  <li key={index}>
                    <span className="font-semibold">{step.action}</span>
                    {step.rationale && (
                      <span className="text-gray-700"> — {step.rationale}</span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>

          <p className="text-xs text-gray-600">
            Generated locally by {row!.model} from {row!.response_count} responses
            and {row!.participant_count} participants
            {runStatus === "live" ? " while the room was still open" : ""}. AI
            summaries can miss nuance; check the detailed results below.
          </p>
          {newResponses > 0 && (
            <p className="text-xs font-semibold text-violet-900">
              {newResponses} new {newResponses === 1 ? "response" : "responses"} since
              this summary. Regenerate to include them.
            </p>
          )}
        </div>
      ) : row?.status === "failed" ? (
        <p className="mt-4 text-sm text-red-900">
          {row.error_message || "The summary could not be generated."}
        </p>
      ) : currentResponseCount === 0 ? (
        <p className="mt-4 text-sm text-gray-700">
          No responses yet. A summary is generated once the room ends.
        </p>
      ) : runStatus === "live" ? (
        <p className="mt-4 text-sm text-gray-700">
          The summary is generated automatically when you end the room. You can
          also generate a preview now.
        </p>
      ) : null}
    </section>
  );
}
