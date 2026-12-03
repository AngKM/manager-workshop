#!/usr/bin/env node
// Simulates a crowd of anonymous participants joining a live room and
// answering questions randomly, using the same RPCs as the real participant UI.
//
// Usage (from the project root):
//   npm run simulate ABC123
//   node mock-participants/simulate.mjs --room ABC123 --count 50 --skip-rate 0.1
//
// Run `node mock-participants/simulate.mjs --help` for all options.

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { pickOpenTextAnswer } from "./answer-bank.mjs";

const HELP = `
Mock participants — simulate a room full of people answering questions.

Options:
  --room <CODE>        Six-character room code shown in the host room (required;
                       can also be given on its own: npm run simulate ABC123)
  --count <n>          Number of participants to simulate (default 50)
  --skip-rate <0-1>    Chance a participant skips any given question (default 0.05)
  --min-delay <ms>     Shortest "thinking time" before answering (default 1500)
  --max-delay <ms>     Longest "thinking time" before answering (default 12000)
  --poll <ms>          How often each participant checks for new questions (default 3000)
  --join-window <ms>   Spread participant joins over this period (default 8000)
  --duration <min>     Stop after this many minutes even if the room is open (default 60)
  --seed <n>           Seed for repeatable randomness (default: random)
  --help               Show this message

Reads NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY from the
environment or from ../.env.local.

The script keeps running until every participant has answered (or skipped) every
question, the host ends the room, or --duration runs out. Press Ctrl+C to stop.
In host-paced rooms, advance questions from the host room as usual; the mock
participants answer each new question as it appears.
`;

// ---------- args & env ----------

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      // Bare values, e.g. the room code when a shell drops "--room".
      args._.push(token);
      continue;
    }
    const eq = token.indexOf("=");
    if (eq > 2) {
      args[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function loadEnvFile() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [
    resolve(here, ".env.local"),
    resolve(here, "..", ".env.local"),
  ]) {
    if (!existsSync(candidate)) continue;
    for (const line of readFileSync(candidate, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(HELP);
  process.exit(0);
}

loadEnvFile();

const roomCode = String(args.room ?? args._[0] ?? "").trim().toUpperCase();
if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
  console.error("Pass a six-character room code with --room. See --help.");
  process.exit(1);
}

const numberArg = (name, fallback) => {
  const value = args[name] === undefined ? fallback : Number(args[name]);
  if (!Number.isFinite(value) || value < 0) {
    console.error(`--${name} must be a non-negative number.`);
    process.exit(1);
  }
  return value;
};

const config = {
  count: Math.max(1, Math.floor(numberArg("count", 50))),
  skipRate: Math.min(1, numberArg("skip-rate", 0.05)),
  minDelay: numberArg("min-delay", 1500),
  maxDelay: numberArg("max-delay", 12000),
  pollMs: Math.max(500, numberArg("poll", 3000)),
  joinWindow: numberArg("join-window", 8000),
  durationMs: numberArg("duration", 60) * 60_000,
};
if (config.maxDelay < config.minDelay) config.maxDelay = config.minDelay;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!supabaseUrl || !supabaseKey) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Set them in .env.local.",
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ---------- randomness ----------

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seed =
  args.seed === undefined
    ? Math.floor(Math.random() * 2 ** 31)
    : Number(args.seed);
const random = mulberry32(seed);
const randInt = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (items) => items[Math.floor(random() * items.length)];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Each participant gets a slight personality so answers aren't uniform noise.
function makePersona() {
  return {
    // -1 = pessimistic, +1 = optimistic; shifts ratings.
    mood: random() * 2 - 1,
    // Some people write a lot, some a little.
    verbosity: pick(["short", "short", "medium", "medium", "long"]),
  };
}

// ---------- answer generation ----------

function stringOptions(options) {
  return Array.isArray(options)
    ? options.filter((option) => typeof option === "string")
    : [];
}

function ratingAnswer(activity, persona) {
  const opts = activity.options_json ?? {};
  const min = Math.max(1, Number.isInteger(opts.min) ? opts.min : 1);
  const max = Math.min(5, Number.isInteger(opts.max) ? opts.max : 5);
  // Bell-ish curve centred slightly above the middle, nudged by mood.
  const centre = (min + max) / 2 + 0.3 + persona.mood * 0.9;
  const noise = (random() + random() + random()) / 3 - 0.5; // ~[-0.5, 0.5]
  const value = Math.round(centre + noise * (max - min + 1));
  return { value: Math.min(max, Math.max(min, value)) };
}

function pollAnswer(activity) {
  const options = stringOptions(activity.options_json);
  if (options.length === 0) return null;
  // Weight earlier options a little higher so results aren't perfectly flat,
  // and make "Other" less common.
  const weights = options.map((option, index) =>
    /^other$/i.test(option) ? 0.4 : 1 + (options.length - index) * 0.25,
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = random() * total;
  for (let i = 0; i < options.length; i += 1) {
    roll -= weights[i];
    if (roll <= 0) return { choice: options[i] };
  }
  return { choice: options[options.length - 1] };
}

function rankingAnswer(activity) {
  const options = stringOptions(activity.options_json);
  if (options.length === 0) return null;
  // Partial shuffle: keep some consensus so averages are meaningful.
  const scored = options.map((option, index) => ({
    option,
    score: index + (random() - 0.5) * options.length * 1.2,
  }));
  scored.sort((a, b) => a.score - b.score);
  return { order: scored.map((entry) => entry.option) };
}

function buildAnswer(activity, persona) {
  switch (activity.type) {
    case "rating":
      return ratingAnswer(activity, persona);
    case "poll":
      return pollAnswer(activity);
    case "ranking":
      return rankingAnswer(activity);
    case "open_text":
      return {
        text: pickOpenTextAnswer({
          category: activity.category,
          prompt: activity.prompt_text,
          verbosity: persona.verbosity,
          random,
        }).slice(0, 1000),
      };
    default:
      return null;
  }
}

// ---------- RPC helpers ----------

async function rpc(name, params, attempts = 3) {
  for (let attempt = 1; ; attempt += 1) {
    const { data, error } = await supabase.rpc(name, params);
    if (!error) return data;
    const transient =
      /fetch failed|timeout|ECONN|503|502|429/i.test(error.message ?? "") ||
      error.code === "" ||
      error.code === undefined;
    if (!transient || attempt >= attempts) throw error;
    await sleep(400 * attempt + randInt(0, 400));
  }
}

function visibleActivities(state) {
  if (Array.isArray(state?.activities)) return state.activities;
  return state?.activity ? [state.activity] : [];
}

// ---------- simulation ----------

const stats = {
  joined: 0,
  joinFailed: 0,
  submitted: 0,
  skipped: 0,
  failed: 0,
  done: 0,
  byType: {},
};
const errors = new Map();
let roomEnded = false;
const deadline = Date.now() + config.durationMs;

function recordError(error) {
  const key = error?.message ?? String(error);
  errors.set(key, (errors.get(key) ?? 0) + 1);
}

async function runParticipant(index) {
  const token = randomUUID();
  const persona = makePersona();
  const handled = new Set(); // answered or skipped activity ids
  const label = `P${String(index + 1).padStart(2, "0")}`;

  await sleep(randInt(0, config.joinWindow));

  let state;
  try {
    state = await rpc("join_activity_room", {
      p_room_code: roomCode,
      p_anon_token: token,
    });
    stats.joined += 1;
  } catch (error) {
    stats.joinFailed += 1;
    recordError(error);
    if (index === 0) console.error(`${label} could not join: ${error.message}`);
    return;
  }

  // Responses already stored for this token (none for a fresh token, but harmless).
  for (const response of state?.responses ?? []) handled.add(response.activity_id);

  while (!roomEnded && Date.now() < deadline) {
    if (state?.status === "ended") {
      roomEnded = true;
      break;
    }

    const pending = visibleActivities(state).filter(
      (activity) => !handled.has(activity.id),
    );

    for (const activity of pending) {
      handled.add(activity.id);

      if (random() < config.skipRate) {
        stats.skipped += 1;
        continue;
      }

      const payload = buildAnswer(activity, persona);
      if (!payload) {
        stats.skipped += 1;
        continue;
      }

      await sleep(randInt(config.minDelay, config.maxDelay));
      if (roomEnded) break;

      try {
        await rpc("submit_activity_response", {
          p_room_code: roomCode,
          p_anon_token: token,
          p_activity_id: activity.id,
          p_payload_json: payload,
        });
        stats.submitted += 1;
        stats.byType[activity.type] = (stats.byType[activity.type] ?? 0) + 1;
      } catch (error) {
        stats.failed += 1;
        recordError(error);
      }
    }

    const total = Number(state?.total_activity_count ?? 0);
    if (total > 0 && handled.size >= total) {
      stats.done += 1;
      return;
    }

    await sleep(config.pollMs + randInt(-500, 500));
    try {
      state = await rpc("get_activity_room_state", {
        p_room_code: roomCode,
        p_anon_token: token,
      });
    } catch (error) {
      recordError(error);
      if (/Room not found/i.test(error.message ?? "")) {
        roomEnded = true;
      }
    }
  }
}

function printProgress() {
  process.stdout.write(
    `\r  joined ${stats.joined}/${config.count} · answers ${stats.submitted} · skipped ${stats.skipped} · errors ${stats.failed + stats.joinFailed} · finished ${stats.done}   `,
  );
}

function printSummary() {
  console.log("\n\nSummary");
  console.log(`  Participants joined: ${stats.joined}/${config.count}`);
  console.log(`  Answers submitted:   ${stats.submitted}`);
  for (const [type, count] of Object.entries(stats.byType)) {
    console.log(`    ${type.padEnd(10)} ${count}`);
  }
  console.log(`  Questions skipped:   ${stats.skipped}`);
  console.log(`  Failed submissions:  ${stats.failed}`);
  if (errors.size > 0) {
    console.log("  Errors:");
    for (const [message, count] of errors) {
      console.log(`    ${count}× ${message}`);
    }
  }
  if (roomEnded) console.log("  The room was ended by the host.");
}

console.log(
  `Simulating ${config.count} participants in room ${roomCode} (seed ${seed}).`,
);
console.log(
  "In host-paced rooms, advance questions from the host room; Ctrl+C to stop.\n",
);

const ticker = setInterval(printProgress, 1000);
process.on("SIGINT", () => {
  clearInterval(ticker);
  printSummary();
  process.exit(130);
});

await Promise.all(
  Array.from({ length: config.count }, (_, index) => runParticipant(index)),
);

clearInterval(ticker);
printProgress();
printSummary();
process.exit(stats.joined === 0 ? 1 : 0);
