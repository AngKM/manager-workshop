import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { buildRoomDigest } from "@/lib/room-digest";
import { generateRoomSummary, LocalLlmUnavailableError } from "@/lib/local-llm";
import {
  PENDING_TIMEOUT_MS,
  ROOM_SUMMARY_COLUMNS,
  type RoomSummaryRow,
} from "@/lib/room-summary";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function error(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

// POST /api/summarize  { roomRunId, force? }
// Authorization: Bearer <host access token>
//
// Builds (or returns) the AI summary for one room run, covering every question
// type, and stores it in room_run_summaries. Everything is read and written with
// the host's own token, so row-level security limits it to their workshops.
//
// Without `force`, an existing summary is reused unless the room has ended
// since it was made (so a preview generated mid-room is replaced by a final one).
export async function POST(request: Request) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return error(401, "Sign in as the workshop host to summarise responses.");
  }

  let body: { roomRunId?: unknown; force?: unknown };
  try {
    body = await request.json();
  } catch {
    return error(400, "Invalid request.");
  }
  const roomRunId = body.roomRunId;
  const force = body.force === true;
  if (typeof roomRunId !== "string" || !UUID.test(roomRunId)) {
    return error(400, "Invalid room.");
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return error(500, "Supabase is not configured on the server.");
  }

  const supabase = createClient<Database>(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: userData, error: userError } =
    await supabase.auth.getUser(token);
  if (userError || !userData.user) {
    return error(401, "Your session has expired. Sign in again.");
  }

  const { data: run, error: runError } = await supabase
    .from("activity_room_runs")
    .select("id, session_id, status, question_mode, ended_at")
    .eq("id", roomRunId)
    .maybeSingle();
  if (runError) return error(500, runError.message);
  if (!run) return error(404, "Room not found or you do not have access.");

  const { data: existing, error: existingError } = await supabase
    .from("room_run_summaries")
    .select(ROOM_SUMMARY_COLUMNS)
    .eq("room_run_id", roomRunId)
    .maybeSingle();
  if (existingError) {
    return error(
      500,
      /room_run_summaries/.test(existingError.message)
        ? "Summaries are not installed yet. Run supabase/migrations/007_room_summaries.sql."
        : existingError.message,
    );
  }

  if (existing) {
    const age = Date.now() - new Date(existing.updated_at).getTime();
    if (existing.status === "pending" && age < PENDING_TIMEOUT_MS) {
      // Another request is already generating it.
      return Response.json({ summary: existing });
    }
    const madeAfterRoomEnded =
      run.status === "live" ||
      (run.ended_at !== null &&
        new Date(existing.updated_at) >= new Date(run.ended_at));
    if (!force && existing.status === "ready" && madeAfterRoomEnded) {
      return Response.json({ summary: existing });
    }
  }

  const [sessionResult, activitiesResult, responsesResult, participantsResult] =
    await Promise.all([
      supabase.from("sessions").select("title").eq("id", run.session_id).maybeSingle(),
      supabase
        .from("activities")
        .select("id, order_index, type, prompt_text, category, options_json")
        .eq("session_id", run.session_id),
      supabase
        .from("responses")
        .select("activity_id, payload_json")
        .eq("room_run_id", roomRunId),
      supabase
        .from("participants")
        .select("id", { count: "exact", head: true })
        .eq("room_run_id", roomRunId),
    ]);
  const loadError =
    sessionResult.error ??
    activitiesResult.error ??
    responsesResult.error ??
    participantsResult.error;
  if (loadError) return error(500, loadError.message);

  const responses = responsesResult.data ?? [];
  const participantCount = participantsResult.count ?? 0;

  const now = new Date().toISOString();
  const { error: pendingError } = await supabase
    .from("room_run_summaries")
    .upsert({
      room_run_id: roomRunId,
      status: "pending",
      error_message: null,
      response_count: responses.length,
      participant_count: participantCount,
      updated_at: now,
    });
  if (pendingError) return error(500, pendingError.message);

  async function finish(
    patch: Partial<RoomSummaryRow>,
  ): Promise<Response> {
    const { data, error: saveError } = await supabase
      .from("room_run_summaries")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("room_run_id", roomRunId as string)
      .select(ROOM_SUMMARY_COLUMNS)
      .single();
    if (saveError) return error(500, saveError.message);
    return Response.json({ summary: data });
  }

  if (responses.length === 0) {
    return finish({
      status: "failed",
      error_message: "There are no responses in this room to summarise.",
    });
  }

  const digest = buildRoomDigest({
    activities: activitiesResult.data ?? [],
    responses,
    participantCount,
    questionMode: run.question_mode,
  });

  try {
    const { content, model } = await generateRoomSummary({
      workshopTitle: sessionResult.data?.title ?? "Workshop",
      digest: digest.text,
    });
    return finish({
      status: "ready",
      summary_json: content,
      model,
      error_message: null,
    });
  } catch (caught) {
    return finish({
      status: "failed",
      error_message:
        caught instanceof LocalLlmUnavailableError
          ? caught.message
          : "Something went wrong while generating the summary.",
    });
  }
}
