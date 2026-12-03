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

function FindingList({
  title,
  items,
  color,
}: {
  title: string;
  items: string[];
  color: string;
}) {
  return (
    <div>
      <p className="flex items-center gap-2 text-[13px] font-medium text-ink">
        <span className="dot" style={{ color }} />
        {title}
      </p>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-faint">Nothing notable.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2 text-sm leading-relaxed text-ink-2">
          {items.map((item, index) => (
            <li className="border-l-2 border-line pl-3" key={index}>
              {item}
            </li>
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
  const showButton =
    currentResponseCount > 0 &&
    (Boolean(content) ||
      row?.status === "failed" ||
      runStatus === "live" ||
      Boolean(errorMessage));

  return (
    <section aria-labelledby="room-ai-summary" className="panel overflow-hidden">
      <div className="panel-header">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="grid size-6 place-items-center rounded-md bg-accent-soft text-accent"
          >
            <svg fill="none" height="14" viewBox="0 0 16 16" width="14">
              <path
                d="M8 1.5l1.6 4.2 4.4 1.3-4.4 1.3L8 12.5 6.4 8.3 2 7l4.4-1.3L8 1.5z"
                fill="currentColor"
              />
            </svg>
          </span>
          <h2 className="text-sm font-semibold" id="room-ai-summary">
            Room insights and next steps
          </h2>
        </div>
        {showButton && (
          <button
            className="btn btn-secondary btn-sm"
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

      <div className="panel-body">
        {errorMessage && (
          <p aria-live="polite" className="notice notice-error mb-4">
            {errorMessage}
          </p>
        )}

        {!hasLoaded ? (
          <p className="text-sm text-muted">Loading summary...</p>
        ) : isGenerating ? (
          <div aria-live="polite" className="flex flex-col gap-2.5">
            <p className="text-sm text-ink-2">
              Analysing every question with the local model. This can take a
              minute.
            </p>
            <div className="flex flex-col gap-2 motion-safe:animate-pulse">
              <span className="h-3 w-11/12 rounded bg-canvas" />
              <span className="h-3 w-9/12 rounded bg-canvas" />
              <span className="h-3 w-10/12 rounded bg-canvas" />
            </div>
          </div>
        ) : content ? (
          <div className="flex flex-col gap-6">
            <p className="max-w-3xl text-[15px] leading-relaxed text-ink">
              {content.overview}
            </p>

            <div className="grid gap-x-8 gap-y-5 md:grid-cols-3">
              <FindingList
                color="var(--strength)"
                items={content.strengths}
                title="What's working"
              />
              <FindingList
                color="var(--challenge)"
                items={content.challenges}
                title="Where it's hard"
              />
              <FindingList
                color="var(--blocker)"
                items={content.blockers}
                title="What's in the way"
              />
            </div>

            <div className="rounded-lg border border-line bg-canvas/60 p-4">
              <h3 className="text-sm font-semibold">Recommended next steps</h3>
              {content.next_steps.length === 0 ? (
                <p className="mt-2 text-sm text-muted">No next steps suggested.</p>
              ) : (
                <ol className="mt-3 flex flex-col gap-3">
                  {content.next_steps.map((step, index) => (
                    <li className="flex gap-3" key={index}>
                      <span className="num grid size-5 shrink-0 place-items-center rounded-full bg-ink text-[11px] font-medium text-white">
                        {index + 1}
                      </span>
                      <div className="min-w-0 text-sm leading-relaxed">
                        <p className="font-medium text-ink">{step.action}</p>
                        {step.rationale && (
                          <p className="text-muted">{step.rationale}</p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint">
              <span>
                Generated locally by {row!.model} from {row!.response_count}{" "}
                responses and {row!.participant_count} participants
                {runStatus === "live" ? ", while the room was still open" : ""}.
              </span>
              <span>AI summaries can miss nuance; check the results below.</span>
            </div>
            {newResponses > 0 && (
              <p className="notice">
                {newResponses} new{" "}
                {newResponses === 1 ? "response" : "responses"} since this
                summary. Regenerate to include them.
              </p>
            )}
          </div>
        ) : row?.status === "failed" ? (
          <p className="text-sm text-danger">
            {row.error_message || "The summary could not be generated."}
          </p>
        ) : currentResponseCount === 0 ? (
          <p className="text-sm text-muted">
            No responses yet. A summary is generated once the room ends.
          </p>
        ) : runStatus === "live" ? (
          <p className="text-sm text-muted">
            The summary is generated automatically when you end the room. You
            can also generate a preview now.
          </p>
        ) : null}
      </div>
    </section>
  );
}
