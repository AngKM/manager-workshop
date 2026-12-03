# Mock participants

Simulates a room full of anonymous participants (50 by default) who join a live
room and answer each question with random — but plausible — responses. It uses
the same Supabase RPCs as the real participant page, so the host room and the
analysis dashboard fill up exactly as they would in a real workshop.

## Run it

1. Start a room from `/host` and note the six-character room code.
2. From the project root:

   ```bash
   npm run simulate ABC123
   # with options (works in PowerShell, cmd and bash)
   node mock-participants/simulate.mjs --room ABC123 --count 50
   ```

3. **Host-paced rooms:** advance questions from the host room as normal. The mock
   participants check every few seconds and answer each new question after a
   random "thinking" delay.
   **Self-paced rooms:** they answer every question straight away.

The script stops when everyone has answered every question, the host ends the
room, or `--duration` (default 60 minutes) runs out. Ctrl+C prints a summary.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `--room <CODE>` | — | Room code (required) |
| `--count <n>` | 50 | Number of participants |
| `--skip-rate <0-1>` | 0.05 | Chance a participant skips a question |
| `--min-delay <ms>` / `--max-delay <ms>` | 1500 / 12000 | Thinking time before each answer |
| `--poll <ms>` | 3000 | How often each participant checks for new questions |
| `--join-window <ms>` | 8000 | Spread joins over this period |
| `--duration <min>` | 60 | Hard stop |
| `--seed <n>` | random | Repeat the same run |

For a quick burst: `--min-delay 0 --max-delay 500 --join-window 0`.

## What the answers look like

- **Rating:** bell-shaped around 3–4; each participant has a "mood" that nudges
  them higher or lower.
- **Poll:** weighted towards earlier options, "Other" picked less often.
- **Ranking:** loosely follows the listed order with lots of noise, so averages
  show a real signal.
- **Open text:** drawn from `answer-bank.mjs`, grouped by question category
  (strength / challenge / blocker) around recurring themes, in short, medium
  and long lengths. Edit that file to change the tone or themes.

Configuration is read from `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the environment or in `.env.local`.

> Each simulated participant is a real row in `participants`/`responses` for
> that room run. Use a dedicated test room so mock data doesn't mix with a real
> workshop's results.
