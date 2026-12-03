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

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-blue-700">
            Question {activity.order_index} ·{" "}
            {activity.category === "blocker"
              ? "Organizational blocker"
              : activity.category === "weakness"
                ? "Challenge"
                : "Strength"}
          </p>
          <h2 className="mt-2 text-xl font-bold">{activity.prompt_text}</h2>
        </div>
        <p className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-sm font-semibold">
          {responses.length}{" "}
          {responses.length === 1 ? "response" : "responses"}
        </p>
      </div>

      {responses.length === 0 ? (
        <p className="mt-5 rounded-lg bg-gray-50 p-4 text-sm text-gray-600">
          No responses yet.
        </p>
      ) : activity.type === "rating" ? (
        <div className="mt-5">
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
                <p className="mb-4 text-sm font-semibold text-gray-700">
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
                        className="grid grid-cols-[2rem_1fr_2.5rem] items-center gap-3"
                        key={rating}
                      >
                        <span className="text-sm font-medium">{rating}</span>
                        <div
                          aria-label={`${count} responses rated ${rating}`}
                          className="h-3 overflow-hidden rounded-full bg-gray-100"
                          role="img"
                        >
                          <div
                            className="h-full rounded-full bg-blue-600"
                            style={{
                              width: `${getBarWidth(count, values.length)}%`,
                            }}
                          />
                        </div>
                        <span className="text-right text-sm text-gray-600">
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
        <div className="mt-5 flex flex-col gap-4">
          {options.map((option) => {
            const count = responses.filter(
              (response) =>
                getPayloadValue(response.payload_json, "choice") === option,
            ).length;
            return (
              <div key={option}>
                <div className="mb-1 flex justify-between gap-3 text-sm">
                  <span>{option}</span>
                  <span className="shrink-0 font-semibold">
                    {count} · {getBarWidth(count, responses.length)}%
                  </span>
                </div>
                <div className="h-3 overflow-hidden rounded-full bg-gray-100">
                  <div
                    className="h-full rounded-full bg-blue-600"
                    style={{
                      width: `${getBarWidth(count, responses.length)}%`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : activity.type === "ranking" ? (
        <div className="mt-5 flex flex-col gap-3">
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
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-4 py-3"
                key={option}
              >
                <span className="font-medium">{option}</span>
                <span className="text-sm text-gray-700">
                  {averageRank === null
                    ? "No rankings"
                    : `Average rank ${averageRank.toFixed(1)} · ${firstPlaceCount} first-place`}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <ul className="mt-5 flex flex-col gap-3">
          {responses.map((response, index) => {
            const text = getPayloadValue(response.payload_json, "text");
            if (typeof text !== "string" || !text.trim()) {
              return null;
            }
            return (
              <li
                className="rounded-lg bg-gray-50 p-4 text-sm leading-relaxed text-gray-800"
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
