import { expect, test, type Page } from "@playwright/test";

type TestWorkshop = {
  id: string;
  title: string;
  room_code: string;
  status: "draft" | "live" | "ended";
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
) {
  const state: MockState = {
    workshops: [...initialWorkshops],
    activities: [...initialActivities],
    reorderCalls: [],
    createdWorkshopId: null,
  };
  let nextId = 100;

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
        const created: TestWorkshop = { ...body, id: makeId(nextId++) };
        state.workshops.unshift(created);
        state.createdWorkshopId = created.id;
        await route.fulfill({ status: 201, json: { id: created.id } });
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

  await page.getByLabel("Create a new workshop").fill("New Manager Lab");
  await page.getByRole("button", { name: "Create workshop" }).click();
  await expect(page.getByRole("heading", { name: "Activity plan" })).toBeVisible();
  expect(state.createdWorkshopId).not.toBeNull();
  await expect(page).toHaveURL(
    new RegExp(`/host/${state.createdWorkshopId}$`),
  );

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Host sign in" })).toBeVisible();
});

test("host can add, edit, reorder, and delete questions and choices", async ({
  page,
}) => {
  const workshop: TestWorkshop = {
    id: workshopId,
    title: "Demo workshop",
    room_code: "DEMO01",
    status: "draft",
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

test("dragging highlights drop positions and auto-scrolls the activity plan", async ({
  page,
}) => {
  const workshop: TestWorkshop = {
    id: workshopId,
    title: "Long workshop",
    room_code: "LONG01",
    status: "draft",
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
