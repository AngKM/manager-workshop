// Shared types and helpers for the AI room summary (used by server and client).

import type { Json } from "@/lib/supabase/database.types";

export type RoomSummaryStatus = "pending" | "ready" | "failed";

export type RoomSummaryContent = {
  overview: string;
  strengths: string[];
  challenges: string[];
  blockers: string[];
  next_steps: { action: string; rationale: string }[];
};

export type RoomSummaryRow = {
  room_run_id: string;
  status: RoomSummaryStatus;
  summary_json: Json | null;
  error_message: string | null;
  model: string | null;
  response_count: number;
  participant_count: number;
  created_at: string;
  updated_at: string;
};

export const ROOM_SUMMARY_COLUMNS =
  "room_run_id, status, summary_json, error_message, model, response_count, participant_count, created_at, updated_at";

/** A pending summary older than this is treated as abandoned and can be retried. */
export const PENDING_TIMEOUT_MS = 5 * 60_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown) {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

/** Validates model output (or stored JSON) into a safe, fully-shaped object. */
export function parseRoomSummaryContent(
  value: unknown,
): RoomSummaryContent | null {
  if (!isRecord(value) || typeof value.overview !== "string") {
    return null;
  }

  const nextSteps = Array.isArray(value.next_steps)
    ? value.next_steps
        .map((step) => {
          if (typeof step === "string") {
            return { action: step.trim(), rationale: "" };
          }
          if (isRecord(step) && typeof step.action === "string") {
            return {
              action: step.action.trim(),
              rationale:
                typeof step.rationale === "string" ? step.rationale.trim() : "",
            };
          }
          return null;
        })
        .filter(
          (step): step is { action: string; rationale: string } =>
            step !== null && step.action.length > 0,
        )
    : [];

  return {
    overview: value.overview.trim(),
    strengths: stringList(value.strengths),
    challenges: stringList(value.challenges),
    blockers: stringList(value.blockers),
    next_steps: nextSteps,
  };
}
