// Client-side helper: asks the server to generate (or return) a room summary.

import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { RoomSummaryRow } from "@/lib/room-summary";

export async function requestRoomSummary(
  roomRunId: string,
  { force = false, keepalive = false }: { force?: boolean; keepalive?: boolean } = {},
): Promise<RoomSummaryRow> {
  const { data } = await createSupabaseBrowserClient().auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) {
    throw new Error("Sign in again to generate the summary.");
  }

  const response = await fetch("/api/summarize", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ roomRunId, force }),
    // Lets the request survive the host navigating away right after ending a room.
    keepalive,
  });
  const body = (await response.json().catch(() => ({}))) as {
    summary?: RoomSummaryRow;
    error?: string;
  };
  if (!response.ok || !body.summary) {
    throw new Error(body.error || "Could not generate the summary.");
  }
  return body.summary;
}
