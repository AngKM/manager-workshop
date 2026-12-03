import { expect, test, type Page } from "@playwright/test";

type TestWorkshop = {
  id: string;
  title: string;
  room_code: string;
  status: "draft" | "live" | "ended";
  question_mode: "host_paced" | "self_paced";
  current_activity_id: string | null;
  current_room_run_id: string | null;
};

type TestRoomRun = {
  id: string;
  session_id: string;
  room_code: string;
  status: "live" | "ended";
  question_mode: "host_paced" | "self_paced";
  current_activity_id: string | null;
  opened_at: string;
  ended_at: string | null;
};

type TestActivity = {
  id: string;
  session_id: string;
  order_index: number;
  type: "rating" | "poll" | "ranking" | "open_text";
  prompt_text: string;
  category: "strength" | "weakness" | "blocker";
  options_json: unknown;
};

type MockState = {
  workshops: TestWorkshop[];
  activities: TestActivity[];
  reorderCalls: string[][];
  createdWorkshopId: string | null;
  participantTokens: string[];
  runs: TestRoomRun[];
  responses: Record<string, unknown>;
};

const workshopId = "10000000-0000-4000-8000-000000000001";
const hostId = "20000000-0000-4000-8000-000000000001";

function makeId(counter: number) {
  return `30000000-0000-4000-8000-${counter.toString().padStart(12, "0")}`;
}

function activity(
  id: string,
  order_index: number,
  prompt_text: string,
  type: TestActivity["type"] = "open_text",
  options_json: unknown = [],
): TestActivity {
  return {
    id,
    session_id: workshopId,
    order_index,
    prompt_text,
    type,
    category: "weakness",
    options_json,
  };
}

async function mockSupabase(
  page: Page,
  initialWorkshops: TestWorkshop[] = [],
  initialActivities: TestActivity[] = [],
  sharedState?: MockState,
) {
  const state: MockState =
    sharedState ?? {
      workshops: [...initialWorkshops],
      activities: [...initialActivities],
      reorderCalls: [],
      createdWorkshopId: null,
      participantTokens: [],
      runs: [],
      responses: {},
    };
  let nextId = 100;
  let nextRoomCode = 0;

  const user = {
    id: hostId,
    aud: "authenticated",
    role: "authenticated",
    email: "host@example.com",
    email_confirmed_at: "2026-01-01T00:00:00.000Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    created_at: "2026-01-01T00:00:00.000Z",
  };

  function getParticipantRoomState(room: TestWorkshop, token: string) {
    const roomRun = state.runs.find(
      (run) => run.id === room.current_room_run_id,
    );
    const allActivities = state.activities
      .filter((item) => item.session_id === room.id)
      .sort((left, right) => left.order_index - right.order_index);
    const currentActivity = allActivities.find(
      (item) => item.id === room.current_activity_id,
    );
    const availableActivities =
      roomRun?.question_mode === "self_paced"
        ? allActivities
        : currentActivity
          ? allActivities.filter(
              (item) => item.order_index <= currentActivity.order_index,
            )
          : [];
    const responses = availableActivities.flatMap((item) => {
      const payload_json =
        state.responses[
          `${room.current_room_run_id}:${item.id}:${token}`
        ];
      return payload_json === undefined
        ? []
        : [{ activity_id: item.id, payload_json }];
    });

    return {
      session_id: room.id,
      title: room.title,
      status: room.status,
      question_mode: roomRun?.question_mode ?? room.question_mode,
      current_activity_id: room.current_activity_id,
      total_activity_count: allActivities.length,
      activities: availableActivities,
      responses,
      activity: currentActivity ?? null,
      response: currentActivity
        ? state.responses[
            `${room.current_room_run_id}:${currentActivity.id}:${token}`
          ] ?? null
        : null,
    };
  }

  await page.route(/\/(?:auth|rest)\/v1\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path.endsWith("/auth/v1/signup")) {
      await route.fulfill({
        status: 200,
        json: { user, session: null },
      });
      return;
    }

    if (path.endsWith("/auth/v1/token")) {
      await route.fulfill({
        status: 200,
        json: {
          access_token: "mock-access-token",
          token_type: "bearer",
          expires_in: 3600,
          refresh_token: "mock-refresh-token",
          user,
        },
      });
      return;
    }

    if (path.endsWith("/auth/v1/logout")) {
      await route.fulfill({ status: 204 });
      return;
    }

    if (path.endsWith("/auth/v1/user")) {
      await route.fulfill({ status: 200, json: user });
      return;
    }

    if (path.endsWith("/rest/v1/rpc/open_activity_room")) {
      const body = (await request.postDataJSON()) as {
        p_session_id: string;
      };
      const room = state.workshops.find(
        (item) => item.id === body.p_session_id,
      );
      if (!room) {
        await route.fulfill({ status: 404, json: { message: "Not found" } });
        return;
      }
      room.status = "live";
      room.current_activity_id =
        room.question_mode === "self_paced"
          ? (state.activities.find(
              (item) => item.session_id === room.id && item.order_index === 1,
            )?.id ?? null)
          : null;
      room.current_room_run_id = makeId(900 + state.runs.length);
      room.room_code = nextRoomCode++ === 0 ? "AB12CD" : "EF34GH";
      state.runs.push({
        id: room.current_room_run_id,
        session_id: room.id,
        room_code: room.room_code,
        status: "live",
        question_mode: room.question_mode,
        current_activity_id: room.current_activity_id,
        opened_at: new Date().toISOString(),
        ended_at: null,
      });
      await route.fulfill({
        status: 200,
        json: {
          room_run_id: room.current_room_run_id,
          room_code: room.room_code,
        },
      });
      return;
    }

    if (path.endsWith("/rest/v1/rpc/start_room_activity")) {
      const body = (await request.postDataJSON()) as {
        p_session_id: string;
        p_activity_id: string;
      };
      const room = state.workshops.find(
        (item) => item.id === body.p_session_id,
      );
      if (!room || !state.activities.some((item) => item.id === body.p_activity_id)) {
        await route.fulfill({ status: 404, json: { message: "Not found" } });
        return;
      }
      room.current_activity_id = body.p_activity_id;
      const currentRun = state.runs.find(
        (run) => run.id === room.current_room_run_id,
      );
      if (currentRun) {
        currentRun.current_activity_id = body.p_activity_id;
      }
      await route.fulfill({ status: 204 });
      return;
    }

    if (path.endsWith("/rest/v1/rpc/end_activity_room")) {
      const body = (await request.postDataJSON()) as { p_session_id: string };
      const room = state.workshops.find(
        (item) => item.id === body.p_session_id,
      );
      if (!room) {
        await route.fulfill({ status: 404, json: { message: "Not found" } });
        return;
      }
      room.status = "ended";
      room.current_activity_id = null;
      const currentRun = state.runs.find(
        (run) => run.id === room.current_room_run_id,
      );
      if (currentRun) {
        currentRun.status = "ended";
        currentRun.current_activity_id = null;
        currentRun.ended_at = new Date().toISOString();
      }
      await route.fulfill({ status: 204 });
      return;
    }

    if (path.endsWith("/rest/v1/rpc/join_activity_room")) {
      const body = (await request.postDataJSON()) as {
        p_room_code: string;
        p_anon_token: string;
      };
      const room = state.workshops.find(
        (item) => item.room_code === body.p_room_code,
      );
      if (!room || room.status !== "live") {
        await route.fulfill({
          status: 400,
          json: { message: "Room not found or is not open" },
        });
        return;
      }
      const tokenKey = `${room.current_room_run_id}:${body.p_anon_token}`;
      if (!state.participantTokens.includes(tokenKey)) {
        state.participantTokens.push(tokenKey);
      }
      await route.fulfill({
        status: 200,
        json: getParticipantRoomState(room, body.p_anon_token),
      });
      return;
    }

    if (path.endsWith("/rest/v1/rpc/get_activity_room_state")) {
      const body = (await request.postDataJSON()) as {
        p_room_code: string;
        p_anon_token: string;
      };
      const room = state.workshops.find(
        (item) => item.room_code === body.p_room_code,
      );
      if (
        !room ||
        !state.participantTokens.includes(
          `${room.current_room_run_id}:${body.p_anon_token}`,
        )
      ) {
        await route.fulfill({
          status: 400,
          json: { message: "Participant has not joined this room" },
        });
        return;
      }
      await route.fulfill({
        status: 200,
        json: getParticipantRoomState(room, body.p_anon_token),
      });
      return;
    }

    if (path.endsWith("/rest/v1/rpc/submit_activity_response")) {
      const body = (await request.postDataJSON()) as {
        p_room_code: string;
        p_anon_token: string;
        p_activity_id: string;
        p_payload_json: unknown;
      };
      const room = state.workshops.find(
        (item) => item.room_code === body.p_room_code,
      );
      if (!room?.current_room_run_id) {
        await route.fulfill({ status: 404, json: { message: "Room not found" } });
        return;
      }
      state.responses[
        `${room.current_room_run_id}:${body.p_activity_id}:${body.p_anon_token}`
      ] = body.p_payload_json;
      await route.fulfill({ status: 204 });
      return;
    }

    if (path.endsWith("/rest/v1/rpc/reorder_activities")) {
      const body = (await request.postDataJSON()) as {
        p_activity_ids: string[];
      };
      state.reorderCalls.push(body.p_activity_ids);
      state.activities = body.p_activity_ids.map((id, index) => {
        const found = state.activities.find((item) => item.id === id);
        if (!found) {
          throw new Error(`Unknown activity in reorder request: ${id}`);
        }
        return { ...found, order_index: index + 1 };
      });
      await route.fulfill({ status: 204 });
      return;
    }

    if (path.endsWith("/rest/v1/participants") && method === "HEAD") {
      const filter = url.searchParams.get("room_run_id");
      const roomRunId = filter?.slice(3);
      const count = state.participantTokens.filter((tokenKey) =>
        roomRunId ? tokenKey.startsWith(`${roomRunId}:`) : true,
      ).length;
      await route.fulfill({
        status: 206,
        headers: {
          "access-control-expose-headers": "content-range",
          "content-range":
            count === 0 ? "*/0" : `0-${count - 1}/${count}`,
        },
      });
      return;
    }

    if (path.endsWith("/rest/v1/responses") && method === "GET") {
      const filter = url.searchParams.get("room_run_id");
      const roomRunId = filter?.slice(3);
      const rows = Object.entries(state.responses)
        .map(([key, payload_json]) => {
          const [runId, activityId] = key.split(":");
          return {
            id: key,
            room_run_id: runId,
            activity_id: activityId,
            payload_json,
            submitted_at: new Date().toISOString(),
          };
        })
        .filter((response) => !roomRunId || response.room_run_id === roomRunId);
      await route.fulfill({ status: 200, json: rows });
      return;
    }

    if (
      path.endsWith("/rest/v1/activity_room_runs") &&
      method === "GET"
    ) {
      const filter = url.searchParams.get("session_id");
      const sessionId = filter?.slice(3);
      const idFilter = url.searchParams.get("id");
      const roomRunId = idFilter?.slice(3);
      const rows = state.runs.filter(
        (run) =>
          (!sessionId || run.session_id === sessionId) &&
          (!roomRunId || run.id === roomRunId),
      );
      await route.fulfill({ status: 200, json: rows });
      return;
    }

    if (path.endsWith("/rest/v1/sessions")) {
      if (method === "GET") {
        const filter = url.searchParams.get("id");
        const records = filter
          ? state.workshops.filter((item) => item.id === filter.slice(3))
          : state.workshops;
        await route.fulfill({ status: 200, json: records });
        return;
      }

      if (method === "POST") {
        const body = (await request.postDataJSON()) as Omit<TestWorkshop, "id">;
        const created: TestWorkshop = {
          ...body,
          id: makeId(nextId++),
          room_code: "CD34EF",
          question_mode: "host_paced",
          current_activity_id: null,
          current_room_run_id: null,
        };
        state.workshops.unshift(created);
        state.createdWorkshopId = created.id;
        await route.fulfill({ status: 201, json: { id: created.id } });
        return;
      }

      if (method === "PATCH") {
        const filter = url.searchParams.get("id");
        const id = filter?.slice(3);
        const found = state.workshops.find((item) => item.id === id);
        if (!found) {
          await route.fulfill({ status: 404, json: { message: "Not found" } });
          return;
        }
        const body = (await request.postDataJSON()) as Partial<TestWorkshop>;
        Object.assign(found, body);
        await route.fulfill({ status: 204 });
        return;
      }
    }

    if (path.endsWith("/rest/v1/activities")) {
      if (method === "GET") {
        const filter = url.searchParams.get("session_id");
        const records = state.activities
          .filter((item) => !filter || item.session_id === filter.slice(3))
          .sort((left, right) => left.order_index - right.order_index);
        await route.fulfill({ status: 200, json: records });
        return;
      }

      if (method === "POST") {
        const body = (await request.postDataJSON()) as Omit<
          TestActivity,
          "id" | "order_index"
        >;
        const order_index =
          state.activities.filter(
            (item) => item.session_id === body.session_id,
          ).length + 1;
        const created: TestActivity = {
          ...body,
          id: makeId(nextId++),
          order_index,
        };
        state.activities.push(created);
        await route.fulfill({ status: 201, json: created });
        return;
      }

      const filter = url.searchParams.get("id");
      const id = filter?.slice(3);

      if (method === "PATCH" && id) {
        const body = (await request.postDataJSON()) as Partial<TestActivity>;
        const found = state.activities.find((item) => item.id === id);
        if (!found) {
          await route.fulfill({ status: 404, json: { message: "Not found" } });
          return;
        }
        Object.assign(found, body);
        await route.fulfill({ status: 200, json: found });
        return;
      }

      if (method === "DELETE" && id) {
        state.activities = state.activities.filter((item) => item.id !== id);
        await route.fulfill({ status: 204 });
        return;
      }
    }

    await route.fulfill({
      status: 501,
      json: { message: `Unhandled mock request: ${method} ${path}` },
    });
  });

  return state;
}

async function signInAsHost(page: Page) {
  await page.goto("/host");
  await page.getByLabel("Email").fill("host@example.com");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Your workshops" })).toBeVisible();
}

test("host can sign up, sign in, create a workshop, and sign out", async ({
  page,
}) => {
  const state = await mockSupabase(page);

  await page.goto("/host");
  await page.getByRole("button", { name: /New host/ }).click();
  await page.getByLabel("Email").fill("host@example.com");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByText("Account created. Check your email to confirm it, then sign in."),
  ).toBeVisible();

  await page.getByRole("button", { name: /Already have an account/ }).click();
  await page.getByLabel("Email").fill("host@example.com");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Your workshops" })).toBeVisible();

  await page.getByRole("button", { name: "New workshop" }).first().click();
  await page.getByLabel("Workshop name").fill("New Manager Lab");
  await page.getByRole("button", { name: "Create workshop" }).click();
  await expect(page.getByRole("heading", { name: "Activity plan" })).toBeVisible();
  expect(state.createdWorkshopId).not.toBeNull();
  await expect(page).toHaveURL(
    new RegExp(`/host/${state.createdWorkshopId}$`),
  );

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Host sign in" })).toBeVisible();
});

test("anonymous participants join by code and answer activities when started", async ({
  page,
  browser,
}) => {
  const workshop: TestWorkshop = {
    id: workshopId,
    title: "Anonymous workshop",
    room_code: "OLD001",
    status: "draft",
    question_mode: "host_paced",
    current_activity_id: null,
    current_room_run_id: null,
  };
  const activities = [
    activity(makeId(1), 1, "What support would help?", "poll", [
      "More coaching",
      "Clear priorities",
    ]),
    activity(makeId(2), 2, "How confident do you feel?", "rating"),
    activity(makeId(3), 3, "Rank these supports", "ranking", [
      "Coaching",
      "Resources",
    ]),
    activity(makeId(4), 4, "What should change?", "open_text"),
  ];
  activities[0].category = "strength";
  activities[2].category = "blocker";
  const state = await mockSupabase(page, [workshop], activities);

  await signInAsHost(page);
  await page.getByRole("button", { name: "Start room" }).click();

  const roomCode = "AB12CD";
  const joinPageUrl = new URL(`/join?code=${roomCode}`, page.url()).toString();
  await expect(page).toHaveURL(`/host/${workshopId}/room`);
  await expect(page.getByRole("heading", { name: "Waiting room" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit activities" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("link", { name: "Analysis dashboard" }),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      "To join this room, scan the QR code, or join the link below, or enter the JOIN CODE inside the main page.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("What support would help?", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Waiting room" }).getByText(roomCode, {
      exact: true,
    }),
  ).toBeVisible();
  expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);
  await expect(
    page.getByRole("img", { name: "Scan to join the workshop" }),
  ).toBeVisible();
  const joinLink = page.getByRole("link", { name: joinPageUrl });
  await expect(joinLink).toHaveAttribute("href", joinPageUrl);
  const roomCodeBox = await page
    .getByRole("region", { name: "Waiting room" })
    .getByText(roomCode, { exact: true })
    .boundingBox();
  const joinLinkBox = await joinLink.boundingBox();
  if (!roomCodeBox || !joinLinkBox) {
    throw new Error("Could not locate the room code and join link.");
  }
  expect(joinLinkBox.y).toBeGreaterThanOrEqual(
    roomCodeBox.y + roomCodeBox.height,
  );
  await expect(page.getByText("0 people joined")).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy join link" }).click();
  await expect(page.getByText("Join link copied.")).toBeVisible();
  expect(
    await page.evaluate(() => navigator.clipboard.readText()),
  ).toBe(joinPageUrl);

  const participantContext = await browser.newContext();
  try {
    const participantPage = await participantContext.newPage();
    await mockSupabase(participantPage, [], [], state);
    await participantPage.goto(`/join?code=${roomCode}`);
    await expect(participantPage.getByLabel("Room code")).toHaveValue(roomCode);
    await participantPage.getByRole("button", { name: "Join room" }).click();
    await expect(
      participantPage.getByText(
        "Waiting for the host to start the first activity.",
      ),
    ).toBeVisible();
    await expect(page.getByText("1 person joined")).toBeVisible({
      timeout: 5000,
    });

    await page.getByRole("button", { name: "Start first activity" }).click();
    await expect(
      page.getByRole("heading", { name: "What support would help?" }),
    ).toBeVisible();
    await expect(
      page.locator("footer").getByText(roomCode, { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .locator("footer")
        .getByRole("link", { name: joinPageUrl }),
    ).toHaveAttribute("href", joinPageUrl);
    await expect(
      participantPage.getByRole("heading", {
        name: "What support would help?",
      }),
    ).toBeVisible({ timeout: 5000 });
    const firstQuestionTab = participantPage.getByRole("button", {
      name: "Question 1, not answered, selected",
    });
    await expect(firstQuestionTab).toHaveClass(/bg-gray-100/);
    await expect(firstQuestionTab).toHaveClass(/border-yellow-500/);
    await expect(
      participantPage.getByRole("button", { name: "Submit response" }),
    ).toHaveCount(0);
    await participantPage.getByRole("radio", { name: "More coaching" }).check();
    await expect(
      participantPage.getByText("Response saved automatically."),
    ).toBeVisible();
    await expect(
      participantPage.getByRole("button", {
        name: "Question 1, answered, selected",
      }),
    ).toHaveClass(/bg-green-100/);
    await expect(page.getByText("1 response", { exact: true })).toBeVisible({
      timeout: 5000,
    });

    await page.getByRole("button", { name: "Next question" }).click();
    await expect(
      participantPage.getByRole("heading", {
        name: "How confident do you feel?",
      }),
    ).toBeVisible({ timeout: 5000 });
    await participantPage.getByRole("button", { name: "4", exact: true }).click();
    await expect(
      participantPage.getByText("Response saved automatically."),
    ).toBeVisible();

    await participantPage
      .getByRole("button", { name: "Question 1, answered" })
      .click();
    await expect(
      participantPage.getByRole("heading", {
        name: "What support would help?",
      }),
    ).toBeVisible();
    await expect(
      participantPage.getByRole("radio", { name: "More coaching" }),
    ).toBeChecked();

    await page.getByRole("button", { name: "Next question" }).click();
    await expect(
      participantPage.getByRole("heading", { name: "Rank these supports" }),
    ).toBeVisible({ timeout: 5000 });
    const rankDragHandle = participantPage.getByRole("button", {
      name: "Drag Coaching to reorder",
    });
    const targetRankRow = participantPage.locator('[data-ranking-index="1"]');
    const dragStart = await rankDragHandle.boundingBox();
    const dragTarget = await targetRankRow.boundingBox();
    if (!dragStart || !dragTarget) {
      throw new Error("Could not locate ranking drag targets.");
    }
    await participantPage.mouse.move(
      dragStart.x + dragStart.width / 2,
      dragStart.y + dragStart.height / 2,
    );
    await participantPage.mouse.down();
    await participantPage.mouse.move(
      dragTarget.x + dragTarget.width / 2,
      dragTarget.y + dragTarget.height / 2,
      { steps: 6 },
    );
    await participantPage.mouse.up();
    await expect(
      participantPage.getByText("Response saved automatically."),
    ).toBeVisible();

    await page.getByRole("button", { name: "Next question" }).click();
    await expect(
      participantPage.getByRole("heading", { name: "What should change?" }),
    ).toBeVisible({ timeout: 5000 });
    await participantPage
      .getByPlaceholder("Share what you think...")
      .fill("Give managers more coaching time.");
    await expect(
      participantPage.getByText("Response saved automatically."),
    ).toBeVisible();

    const firstRunId = state.runs[0].id;
    const token = state.participantTokens[0].split(":")[1];
    expect(
      state.responses[`${firstRunId}:${makeId(1)}:${token}`],
    ).toEqual({
      choice: "More coaching",
    });
    expect(
      state.responses[`${firstRunId}:${makeId(2)}:${token}`],
    ).toEqual({ value: 4 });
    expect(
      state.responses[`${firstRunId}:${makeId(3)}:${token}`],
    ).toEqual({
      order: ["Resources", "Coaching"],
    });
    expect(
      state.responses[`${firstRunId}:${makeId(4)}:${token}`],
    ).toEqual({
      text: "Give managers more coaching time.",
    });

    const endRoomDialogPromise = page.waitForEvent("dialog").then(async (dialog) => {
      expect(dialog.message()).toBe(
        "Participants will no longer be able to submit or modify responses. Are you sure you want to proceed?",
      );
      await dialog.accept();
    });
    await page.getByRole("button", { name: "End room" }).click();
    await endRoomDialogPromise;
    await expect(
      participantPage.getByRole("heading", {
        name: "This workshop has ended",
      }),
    ).toBeVisible({ timeout: 5000 });

    await page.getByRole("link", { name: "Analysis dashboard" }).click();
    await expect(
      page.getByRole("heading", { name: "Anonymous workshop" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Strengths" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Challenges and gaps" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Organizational blockers" }),
    ).toBeVisible();
    await expect(page.getByText("Average rating: 4.0 / 5")).toBeVisible();
    await expect(page.getByText("1 · 100%")).toBeVisible();
    await expect(
      page.getByText("Average rank 1.0 · 1 first-place"),
    ).toBeVisible();
    await expect(
      page.getByText("Give managers more coaching time."),
    ).toBeVisible();
    await expect(
      page.getByText("Responses submitted").locator(".."),
    ).toContainText("4");

    await page.getByRole("link", { name: "← All workshops" }).click();
    await page.getByRole("button", { name: "Start new room" }).click();
    const nextRoomCode = "EF34GH";
    await expect(
      page.getByRole("region", { name: "Waiting room" }).getByText(
        nextRoomCode,
        { exact: true },
      ),
    ).toBeVisible();
    expect(state.runs).toHaveLength(2);
    expect(state.runs[1].id).not.toBe(firstRunId);

    await participantPage.goto(`/room/${nextRoomCode}`);
    await expect(
      participantPage.getByText(
        "Waiting for the host to start the first activity.",
      ),
    ).toBeVisible();
    await expect(page.getByText("1 person joined")).toBeVisible({
      timeout: 5000,
    });
    await page.getByRole("button", { name: "Start first activity" }).click();
    await expect(
      participantPage.getByRole("heading", {
        name: "What support would help?",
      }),
    ).toBeVisible({ timeout: 5000 });
    await participantPage.getByRole("radio", { name: "Clear priorities" }).check();
    await expect(
      participantPage.getByText("Response saved automatically."),
    ).toBeVisible();
    expect(
      state.responses[`${firstRunId}:${makeId(1)}:${token}`],
    ).toEqual({ choice: "More coaching" });
    expect(
      state.responses[`${state.runs[1].id}:${makeId(1)}:${token}`],
    ).toEqual({ choice: "Clear priorities" });
  } finally {
    await participantContext.close();
  }
});

test("host can add, edit, reorder, and delete questions and choices", async ({
  page,
}) => {
  const workshop: TestWorkshop = {
    id: workshopId,
    title: "Demo workshop",
    room_code: "DEMO01",
    status: "draft",
    question_mode: "host_paced",
    current_activity_id: null,
    current_room_run_id: null,
  };
  const state = await mockSupabase(page, [workshop], [
    activity(makeId(1), 1, "What is your biggest challenge?"),
    activity(makeId(2), 2, "What should we prioritize?", "ranking", [
      "Coaching",
      "Clear expectations",
    ]),
  ]);

  await signInAsHost(page);
  await page.getByRole("link", { name: /Demo workshop/ }).click();
  await expect(page.getByRole("heading", { name: "Activity plan" })).toBeVisible();

  const editor = page.getByRole("region", { name: "Workshop editor" });
  await page.getByRole("button", { name: /\+ Add question/ }).click();
  await expect(
    page.getByRole("heading", { name: "Add a question" }),
  ).toBeInViewport();

  await page.getByLabel("Answer format").selectOption("poll");
  await page
    .getByPlaceholder("What feels hardest about leading your team?")
    .fill("What support would help?");
  await page.getByPlaceholder("Choice 1").fill("Clear priorities");
  await page.getByPlaceholder("Choice 2").fill("More coaching");
  await expect(
    editor.locator('fieldset span[aria-hidden="true"].rounded-full'),
  ).toHaveCount(2);
  await page.getByRole("button", { name: "Move choice 2 up" }).click();
  await expect(page.getByPlaceholder("Choice 1")).toHaveValue("More coaching");
  await expect(page.getByPlaceholder("Choice 2")).toHaveValue("Clear priorities");
  await page.getByRole("button", { name: "Add question", exact: true }).click();

  const cards = page.locator('li[draggable="true"]');
  const createdPoll = state.activities.find(
    (item) => item.prompt_text === "What support would help?",
  );
  if (!createdPoll) {
    throw new Error("The new poll question was not saved to the mock backend.");
  }
  const pollCard = page.locator(`[data-activity-id="${createdPoll.id}"]`);
  await expect(pollCard).toContainText("What support would help?");
  await pollCard.scrollIntoViewIfNeeded();
  await expect(pollCard.locator("ol > li > span[aria-hidden='true']")).toHaveCount(
    2,
  );

  const rankingCard = cards.filter({
    hasText: "What should we prioritize?",
  });
  await expect(
    rankingCard.locator("ol > li > span[aria-hidden='true']"),
  ).toHaveCount(2);

  await pollCard.getByRole("button", { name: "Edit" }).click();
  await pollCard
    .getByPlaceholder("What feels hardest about leading your team?")
    .fill("What support would help most?");
  await pollCard.getByRole("button", { name: "Save changes" }).click();
  await expect(pollCard).toContainText("What support would help most?");

  await page.getByRole("button", { name: "Move question 3 up" }).click();
  await expect.poll(() => state.reorderCalls.length).toBe(1);
  expect(state.reorderCalls[0]).toEqual([
    makeId(1),
    createdPoll.id,
    makeId(2),
  ]);
  await expect(cards.nth(1)).toContainText("What support would help most?");

  const editedPollCard = cards.filter({
    hasText: "What support would help most?",
  });
  page.once("dialog", (dialog) => dialog.accept());
  await editedPollCard.getByRole("button", { name: "Delete" }).click();
  await expect(editedPollCard).toHaveCount(0);
  expect(state.activities.map((item) => item.id)).toEqual([
    makeId(1),
    makeId(2),
  ]);
});

test("self-paced workshop participants can answer questions in any order", async ({
  page,
  browser,
}) => {
  const workshop: TestWorkshop = {
    id: workshopId,
    title: "Self-paced workshop",
    room_code: "OLD002",
    status: "draft",
    question_mode: "host_paced",
    current_activity_id: null,
    current_room_run_id: null,
  };
  const state = await mockSupabase(page, [workshop], [
    activity(makeId(1), 1, "What support do you need?", "poll", [
      "More coaching",
      "Clear priorities",
    ]),
    activity(makeId(2), 2, "What should change?", "open_text"),
  ]);

  await signInAsHost(page);
  await page.getByRole("link", { name: "Manage activities" }).click();
  await page
    .getByLabel("Default for new rooms")
    .selectOption("self_paced");
  await expect(
    page.getByText("Pacing preference saved for future rooms."),
  ).toBeVisible();
  expect(state.workshops[0].question_mode).toBe("self_paced");

  await page.getByRole("link", { name: "← All workshops" }).click();
  await page.getByRole("button", { name: "Start room" }).click();
  await expect(page.getByText("All questions are open")).toBeVisible();
  await expect(page.getByRole("button", { name: "End room" })).toBeVisible();

  const participantContext = await browser.newContext();
  try {
    const participantPage = await participantContext.newPage();
    await mockSupabase(participantPage, [], [], state);
    await participantPage.goto("/join?code=AB12CD");
    await expect(participantPage.getByLabel("Room code")).toHaveValue("AB12CD");
    await participantPage.getByRole("button", { name: "Join room" }).click();
    await expect(
      participantPage.getByRole("heading", {
        name: "What support do you need?",
      }),
    ).toBeVisible();

    await participantPage
      .getByRole("button", { name: "Question 2, not answered" })
      .click();
    await expect(
      participantPage.getByRole("heading", { name: "What should change?" }),
    ).toBeVisible();
    await participantPage
      .getByPlaceholder("Share what you think...")
      .fill("More time for coaching.");
    await participantPage
      .getByPlaceholder("Share what you think...")
      .fill("More time for coaching every week.");

    const token = state.participantTokens[0].split(":")[1];
    await participantPage
      .getByRole("button", { name: "Question 1, not answered" })
      .click();
    await expect(
      participantPage.getByRole("heading", {
        name: "What support do you need?",
      }),
    ).toBeVisible();
    await expect
      .poll(
        () =>
          state.responses[
            `${state.runs[0].id}:${makeId(2)}:${token}`
          ],
      )
      .toEqual({ text: "More time for coaching every week." });
    await expect(
      participantPage.getByRole("button", {
        name: "Question 2, answered",
      }),
    ).toHaveClass(/bg-green-100/);
    await participantPage.getByRole("radio", { name: "More coaching" }).check();
    await expect(
      participantPage.getByText("Response saved automatically."),
    ).toBeVisible();
    await expect(
      participantPage.getByRole("button", {
        name: "Question 1, answered, selected",
      }),
    ).toHaveClass(/bg-green-100/);

    expect(
      state.responses[`${state.runs[0].id}:${makeId(1)}:${token}`],
    ).toEqual({ choice: "More coaching" });
    expect(
      state.responses[`${state.runs[0].id}:${makeId(2)}:${token}`],
    ).toEqual({ text: "More time for coaching every week." });
  } finally {
    await participantContext.close();
  }
});

test("dragging highlights drop positions and auto-scrolls the activity plan", async ({
  page,
}) => {
  const workshop: TestWorkshop = {
    id: workshopId,
    title: "Long workshop",
    room_code: "LONG01",
    status: "draft",
    question_mode: "host_paced",
    current_activity_id: null,
    current_room_run_id: null,
  };
  const initialActivities = Array.from({ length: 12 }, (_, index) =>
    activity(makeId(index + 1), index + 1, `Question ${index + 1}`),
  );
  const state = await mockSupabase(page, [workshop], initialActivities);

  await signInAsHost(page);
  await page.getByRole("link", { name: /Long workshop/ }).click();

  const editor = page.getByRole("region", { name: "Workshop editor" });
  const firstCard = page.locator('li[draggable="true"]').first();
  await firstCard.evaluate((element) => {
    element.dispatchEvent(
      new DragEvent("dragstart", {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
      }),
    );
  });

  const dropSlots = page.locator('li[aria-hidden="true"]');
  await expect(dropSlots).toHaveCount(initialActivities.length + 1);
  const firstSlot = dropSlots.first();
  await firstSlot.evaluate((element) => {
    element.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
      }),
    );
  });
  await expect(firstSlot.locator("div.bg-blue-600")).toBeVisible();
  await firstSlot.evaluate((element) => {
    element.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
      }),
    );
  });
  await expect.poll(() => state.reorderCalls.length).toBe(0);

  await firstCard.evaluate((element) => {
    element.dispatchEvent(
      new DragEvent("dragstart", {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
      }),
    );
  });
  await expect(dropSlots).toHaveCount(initialActivities.length + 1);
  await editor.evaluate((element) => {
    element.scrollTop = 0;
    const bounds = element.getBoundingClientRect();
    element.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        clientY: bounds.bottom - 1,
        dataTransfer: new DataTransfer(),
      }),
    );
  });
  await expect.poll(() => editor.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  const lastSlot = dropSlots.last();
  await lastSlot.evaluate((element) => {
    element.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
      }),
    );
  });
  await expect(lastSlot.locator("div.bg-blue-600")).toBeVisible();
  await lastSlot.evaluate((element) => {
    element.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
      }),
    );
  });

  await expect.poll(() => state.reorderCalls.length).toBe(1);
  expect(state.reorderCalls[0]).toEqual([
    ...initialActivities.slice(1).map((item) => item.id),
    initialActivities[0].id,
  ]);
  await expect(page.locator('li[draggable="true"]').first()).toContainText(
    "Question 2",
  );
});
