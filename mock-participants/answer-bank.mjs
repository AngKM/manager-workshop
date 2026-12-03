// Realistic-sounding free-text answers for first-time managers, grouped by
// question category. Answers cluster around a handful of recurring themes so
// that summaries (human or AI) have real patterns to find.

const bank = {
  strength: [
    {
      core: "I'm good at one-on-ones and actually listening to what people need",
      extra: "My team says they feel heard, even when I can't fix everything.",
    },
    {
      core: "Keeping the team focused on priorities when things get noisy",
      extra: "I shield them from a lot of the back-and-forth with other teams.",
    },
    {
      core: "I know the technical work well, so I can unblock people quickly",
      extra: "The risk is I jump in too fast instead of coaching.",
    },
    {
      core: "Giving recognition and celebrating small wins",
      extra: "I try to call out good work publicly every week.",
    },
    {
      core: "Building trust — people come to me early when something goes wrong",
      extra: "That has saved us from a couple of bigger problems.",
    },
    {
      core: "Running organised meetings with clear outcomes",
      extra: "Every meeting ends with owners and dates now.",
    },
    {
      core: "Staying calm under pressure",
      extra: "When deadlines slip I can reset the plan without panic.",
    },
  ],
  weakness: [
    {
      core: "Having difficult conversations about underperformance",
      extra: "I tend to delay them and hope things improve on their own.",
    },
    {
      core: "Managing people who used to be my peers",
      extra: "It's awkward to give direction to friends I used to complain with.",
    },
    {
      core: "Delegating instead of doing the work myself",
      extra: "It feels faster to do it myself, but then I'm the bottleneck.",
    },
    {
      core: "Giving feedback that is honest but doesn't demotivate",
      extra: "I either soften it too much or it lands harder than I meant.",
    },
    {
      core: "Saying no to stakeholders and protecting the team's time",
      extra: "Requests keep coming from above and I don't push back enough.",
    },
    {
      core: "Handling conflict between two people on my team",
      extra: "I'm not sure when to step in versus let them work it out.",
    },
    {
      core: "Balancing my own deliverables with managing people",
      extra: "I'm still expected to be an individual contributor half the time.",
    },
    {
      core: "Motivating someone who seems disengaged",
      extra: "I don't know if it's the work, me, or something personal.",
    },
  ],
  blocker: [
    {
      core: "Clearer priorities from senior leadership",
      extra: "Priorities change every few weeks and the team gets whiplash.",
    },
    {
      core: "More authority over hiring and budget decisions",
      extra: "I'm accountable for results but can't decide who joins or what we spend.",
    },
    {
      core: "Fewer meetings so managers have time to actually manage",
      extra: "My calendar is full before I even get to my team.",
    },
    {
      core: "Proper onboarding and training for new managers",
      extra: "I was promoted on a Friday and managing on Monday with no guidance.",
    },
    {
      core: "Faster decision-making — approvals take too long",
      extra: "Simple things need three sign-offs, which stalls the team.",
    },
    {
      core: "Better tools and data to see how the team is doing",
      extra: "I piece together workload from spreadsheets and chat threads.",
    },
    {
      core: "Clear career paths so I can have real growth conversations",
      extra: "People ask about promotion and I don't have good answers.",
    },
    {
      core: "A peer group or mentor for new managers",
      extra: "It would help to have someone to ask without it feeling like a performance issue.",
    },
  ],
};

const openers = ["", "", "", "Honestly, ", "For me, ", "Probably ", "I'd say "];

function lowerFirst(text) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function pickOpenTextAnswer({ category, verbosity, random }) {
  const pool = bank[category] ?? [
    ...bank.strength,
    ...bank.weakness,
    ...bank.blocker,
  ];
  const pickFrom = (items) => items[Math.floor(random() * items.length)];
  const primary = pickFrom(pool);
  const opener = pickFrom(openers);
  const core = opener ? opener + lowerFirst(primary.core) : primary.core;

  if (verbosity === "short") {
    return `${core}.`;
  }

  if (verbosity === "medium") {
    return `${core}. ${primary.extra}`;
  }

  // Long answers mention a second theme too.
  let secondary = pickFrom(pool);
  if (secondary === primary && pool.length > 1) {
    secondary = pool[(pool.indexOf(primary) + 1) % pool.length];
  }
  return `${core}. ${primary.extra} Also ${lowerFirst(secondary.core)}.`;
}
