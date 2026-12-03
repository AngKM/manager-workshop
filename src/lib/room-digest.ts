// Turns a room run's questions and responses into a compact, factual text
// digest that a small local model can reason over. Numbers are computed here
// (not by the model) so the summary quotes accurate figures.

import type { Json } from "@/lib/supabase/database.types";

export type DigestActivity = {
  id: string;
  order_index: number;
  type: "rating" | "poll" | "ranking" | "open_text";
  prompt_text: string;
  category: "strength" | "weakness" | "blocker";
  options_json: Json;
};

export type DigestResponse = {
  activity_id: string;
  payload_json: Json;
};

const MAX_TEXTS_PER_QUESTION = 80;
const MAX_TEXT_CHARS_TOTAL = 18_000;

const categoryLabel: Record<DigestActivity["category"], string> = {
  strength: "Strength",
  weakness: "Challenge",
  blocker: "Organizational blocker",
};

function field(payload: Json, key: string) {
  return typeof payload === "object" && payload !== null && !Array.isArray(payload)
    ? payload[key]
    : undefined;
}

function options(value: Json) {
  return Array.isArray(value)
    ? value.filter((option): option is string => typeof option === "string")
    : [];
}

const pct = (count: number, total: number) =>
  total === 0 ? 0 : Math.round((count / total) * 100);

function describeRating(responses: DigestResponse[]) {
  const values = responses
    .map((response) => field(response.payload_json, "value"))
    .filter(
      (value): value is number =>
        typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5,
    );
  if (values.length === 0) return ["  No valid ratings."];
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const distribution = [5, 4, 3, 2, 1]
    .map((rating) => {
      const count = values.filter((value) => value === rating).length;
      return `${rating}: ${count} (${pct(count, values.length)}%)`;
    })
    .join(", ");
  const low = values.filter((value) => value <= 2).length;
  const high = values.filter((value) => value >= 4).length;
  return [
    `  Average ${average.toFixed(1)} / 5.`,
    `  Distribution — ${distribution}.`,
    `  ${pct(high, values.length)}% rated 4–5; ${pct(low, values.length)}% rated 1–2.`,
  ];
}

function describePoll(activity: DigestActivity, responses: DigestResponse[]) {
  const choices = responses
    .map((response) => field(response.payload_json, "choice"))
    .filter((choice): choice is string => typeof choice === "string");
  const counts = options(activity.options_json)
    .map((option) => ({
      option,
      count: choices.filter((choice) => choice === option).length,
    }))
    .sort((a, b) => b.count - a.count);
  return counts.map(
    ({ option, count }) =>
      `  "${option}": ${count} (${pct(count, choices.length)}%)`,
  );
}

function describeRanking(activity: DigestActivity, responses: DigestResponse[]) {
  const orders = responses
    .map((response) => field(response.payload_json, "order"))
    .filter(
      (order): order is string[] =>
        Array.isArray(order) && order.every((item) => typeof item === "string"),
    );
  const rows = options(activity.options_json)
    .map((option) => {
      const ranks = orders
        .map((order) => order.indexOf(option) + 1)
        .filter((rank) => rank > 0);
      const average =
        ranks.length === 0
          ? null
          : ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length;
      return {
        option,
        average,
        first: ranks.filter((rank) => rank === 1).length,
      };
    })
    .sort((a, b) => (a.average ?? 99) - (b.average ?? 99));
  return [
    "  Ordered from most to least important (1 = top):",
    ...rows.map(
      ({ option, average, first }) =>
        `  "${option}": average rank ${average === null ? "n/a" : average.toFixed(1)}, ranked first by ${first}`,
    ),
  ];
}

export function buildRoomDigest({
  activities,
  responses,
  participantCount,
  questionMode,
}: {
  activities: DigestActivity[];
  responses: DigestResponse[];
  participantCount: number;
  questionMode: "host_paced" | "self_paced";
}) {
  const lines: string[] = [
    `Participants who joined: ${participantCount}`,
    `Question pacing: ${questionMode === "host_paced" ? "host-paced (the host opened questions one at a time)" : "self-paced"}`,
    `Total responses: ${responses.length}`,
    "",
  ];

  let textBudget = MAX_TEXT_CHARS_TOTAL;
  let answeredQuestions = 0;
  let trimmedTexts = false;

  const ordered = [...activities].sort((a, b) => a.order_index - b.order_index);
  for (const activity of ordered) {
    const own = responses.filter((response) => response.activity_id === activity.id);
    lines.push(
      `Q${activity.order_index} [${categoryLabel[activity.category]} · ${activity.type.replace("_", " ")}] ${activity.prompt_text}`,
    );

    if (own.length === 0) {
      lines.push(
        questionMode === "host_paced"
          ? "  No responses (this question may not have been opened in this room)."
          : "  No responses.",
        "",
      );
      continue;
    }

    answeredQuestions += 1;
    lines.push(
      `  ${own.length} responses (${pct(own.length, participantCount)}% of participants).`,
    );

    if (activity.type === "rating") {
      lines.push(...describeRating(own));
    } else if (activity.type === "poll") {
      lines.push(...describePoll(activity, own));
    } else if (activity.type === "ranking") {
      lines.push(...describeRanking(activity, own));
    } else {
      const texts = own
        .map((response) => field(response.payload_json, "text"))
        .filter((text): text is string => typeof text === "string")
        .map((text) => text.replace(/\s+/g, " ").trim())
        .filter(Boolean);
      lines.push("  Answers:");
      let included = 0;
      for (const text of texts) {
        if (included >= MAX_TEXTS_PER_QUESTION || text.length > textBudget) {
          trimmedTexts = true;
          break;
        }
        lines.push(`  - ${text}`);
        textBudget -= text.length;
        included += 1;
      }
      if (included < texts.length) {
        lines.push(`  (${texts.length - included} more answers not shown)`);
      }
    }
    lines.push("");
  }

  return {
    text: lines.join("\n"),
    responseCount: responses.length,
    answeredQuestions,
    trimmedTexts,
  };
}
