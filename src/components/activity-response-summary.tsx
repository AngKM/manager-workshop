import { CategoryBadge } from "@/components/ui/host-shell";
import type { Json } from "@/lib/supabase/database.types";

type Activity = {
  id: string;
  order_index: number;
  type: "rating" | "poll" | "ranking" | "open_text";
  prompt_text: string;
  category: "strength" | "weakness" | "blocker";
  options_json: Json;
};

type ActivityResponse = {
  payload_json: Json;
};

function isRecord(value: Json): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getOptions(value: Json) {
  return Array.isArray(value)
    ? value.filter((option): option is string => typeof option === "string")
    : [];
}

function getPayloadValue(payload: Json, key: string) {
  return isRecord(payload) ? payload[key] : undefined;
}

function getBarWidth(count: number, total: number) {
  return total === 0 ? 0 : Math.round((count / total) * 100);
}

export default function ActivityResponseSummary({
  activity,
  responses,
}: {
  activity: Activity;
  responses: ActivityResponse[];
}) {
  const options = getOptions(activity.options_json);
  const barColor = {
    strength: "var(--strength)",
    weakness: "var(--challenge)",
    blocker: "var(--blocker)",
  }[activity.category];

  return (
    <section className="panel h-full p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span className="num">Question {activity.order_index}</span>
            <CategoryBadge category={activity.category} />
          </div>
          <h2 className="mt-1.5 text-[15px] font-semibold leading-snug">
            {activity.prompt_text}
          </h2>
        </div>
        <p className="badge num shrink-0">
          {responses.length}{" "}
          {responses.length === 1 ? "response" : "responses"}
        </p>
      </div>

      {responses.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
          No responses yet.
        </p>
      ) : activity.type === "rating" ? (
        <div className="mt-4">
          {(() => {
            const values = responses
              .map((response) =>
                getPayloadValue(response.payload_json, "value"),
              )
              .filter(
                (value): value is number =>
                  typeof value === "number" &&
                  Number.isInteger(value) &&
                  value >= 1 &&
                  value <= 5,
              );
            const average =
              values.length === 0
                ? null
                : values.reduce((sum, value) => sum + value, 0) /
                  values.length;

            return (
              <>
                <p className="num mb-3 text-sm font-medium text-ink-2">
                  {average === null
                    ? "No valid ratings"
                    : `Average rating: ${average.toFixed(1)} / 5`}
                </p>
                <div className="flex flex-col gap-3">
                  {[5, 4, 3, 2, 1].map((rating) => {
                    const count = values.filter(
                      (value) => value === rating,
                    ).length;
                    return (
                      <div
                        className="grid grid-cols-[1.25rem_1fr_2rem] items-center gap-3"
                        key={rating}
                      >
                        <span className="num text-xs text-muted">{rating}</span>
                        <div
                          aria-label={`${count} responses rated ${rating}`}
                          className="bar-track"
                          role="img"
                        >
                          <div
                            className="bar-fill"
                            style={{
                              backgroundColor: barColor,
                              width: `${getBarWidth(count, values.length)}%`,
                            }}
                          />
                        </div>
                        <span className="num text-right text-xs text-muted">
                          {count}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>
      ) : activity.type === "poll" ? (
        <div className="mt-4 flex flex-col gap-3">
          {options.map((option) => {
            const count = responses.filter(
              (response) =>
                getPayloadValue(response.payload_json, "choice") === option,
            ).length;
            return (
              <div key={option}>
                <div className="mb-1.5 flex justify-between gap-3 text-sm">
                  <span>{option}</span>
                  <span className="num shrink-0 text-xs text-muted">
                    {count} · {getBarWidth(count, responses.length)}%
                  </span>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{
                      backgroundColor: barColor,
                      width: `${getBarWidth(count, responses.length)}%`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : activity.type === "ranking" ? (
        <div className="mt-4 flex flex-col divide-y divide-line">
          {options.map((option) => {
            const ranks = responses
              .map((response) => getPayloadValue(response.payload_json, "order"))
              .filter(
                (order): order is Json[] =>
                  Array.isArray(order) &&
                  order.every((value) => typeof value === "string"),
              )
              .map((order) => order.indexOf(option) + 1)
              .filter((rank) => rank > 0);
            const averageRank =
              ranks.length === 0
                ? null
                : ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length;
            const firstPlaceCount = ranks.filter((rank) => rank === 1).length;

            return (
              <div
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                key={option}
              >
                <span className="text-sm">{option}</span>
                <span className="num text-xs text-muted">
                  {averageRank === null
                    ? "No rankings"
                    : `Average rank ${averageRank.toFixed(1)} · ${firstPlaceCount} first-place`}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <ul className="-mx-1 mt-4 flex max-h-[26rem] flex-col gap-1.5 overflow-y-auto px-1">
          {responses.map((response, index) => {
            const text = getPayloadValue(response.payload_json, "text");
            if (typeof text !== "string" || !text.trim()) {
              return null;
            }
            return (
              <li
                className="rounded-lg bg-canvas px-3.5 py-2.5 text-sm leading-relaxed text-ink"
                key={`${activity.id}-${index}`}
              >
                {text}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
