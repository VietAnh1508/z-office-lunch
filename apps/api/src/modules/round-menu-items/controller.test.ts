import { eq } from "drizzle-orm";
import { roundMenuItems, submissions } from "db";
import {
  seedEmployee,
  seedMenuItem,
  seedRestaurant,
  seedRound,
  seedRoundMenuItem,
  seedSubmission,
} from "db/testing";
import { describe, expect, it } from "vitest";
import app from "../../index";
import { ERROR_MESSAGES } from "../../lib/errors";
import { expectStructured500 } from "../../test/assertions";
import { useTestDb } from "../../test/db";
import { testEnv, unreachableEnv } from "../../test/env";
import { del, get, post } from "../../test/request";

type RoundMenuItem = typeof roundMenuItems.$inferSelect;

const db = useTestDb();

describe("round menu items", () => {
  it("POST adds a food menu item to the round", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho Bo" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: foodItem!.id }),
      },
      testEnv,
    );

    expect(res.status).toBe(201);
    const created = (await res.json()) as RoundMenuItem;
    expect(created.roundId).toBe(round!.id);
    expect(created.menuItemId).toBe(foodItem!.id);
  });

  it("POST adds a drink menu item to the round", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
    const round = await seedRound(db, {
      foodRestaurantId: food!.id,
      drinkRestaurantId: drink!.id,
    });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: drinkItem!.id }),
      },
      testEnv,
    );

    expect(res.status).toBe(201);
  });

  it("POST rejects a menu item whose restaurant doesn't match the round's restaurants", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const otherFood = await seedRestaurant(db, { name: "Other Food", type: "food" });
    const otherItem = await seedMenuItem(db, { restaurantId: otherFood!.id, name: "Bun Cha" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: otherItem!.id }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
  });

  it("POST for a nonexistent round returns 404", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });

    const res = await app.request(
      "/api/rounds/999999/menu-items",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: foodItem!.id }),
      },
      testEnv,
    );

    expect(res.status).toBe(404);
  });

  it("POST with a nonexistent menuItemId returns 404", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: 999999 }),
      },
      testEnv,
    );

    expect(res.status).toBe(404);
  });

  it("POST for an already-curated menu item returns 409", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id });
    await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: foodItem!.id }),
      },
      testEnv,
    );

    expect(res.status).toBe(409);
  });

  it("GET lists curated menu items for a round", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id });
    await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

    const res = await app.request(`/api/rounds/${round!.id}/menu-items`, {}, testEnv);

    expect(res.status).toBe(200);
    const list = (await res.json()) as RoundMenuItem[];
    expect(list).toHaveLength(1);
    expect(list[0]?.menuItemId).toBe(foodItem!.id);
  });

  it("DELETE removes a curated menu item", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id });
    const curated = await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items/${curated!.id}`,
      { method: "DELETE" },
      testEnv,
    );

    expect(res.status).toBe(200);

    const listRes = await app.request(`/api/rounds/${round!.id}/menu-items`, {}, testEnv);
    const list = (await listRes.json()) as RoundMenuItem[];
    expect(list).toHaveLength(0);
  });

  it("DELETE nulls foodRoundMenuItemId/foodNote on a referencing submission, leaves drink side untouched", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho Bo" });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
    const round = await seedRound(db, {
      foodRestaurantId: food!.id,
      drinkRestaurantId: drink!.id,
    });
    const curatedFood = await seedRoundMenuItem(db, {
      roundId: round!.id,
      menuItemId: foodItem!.id,
    });
    const curatedDrink = await seedRoundMenuItem(db, {
      roundId: round!.id,
      menuItemId: drinkItem!.id,
    });
    const employee = await seedEmployee(db);
    const submission = await seedSubmission(db, {
      roundId: round!.id,
      employeeId: employee!.id,
      foodRoundMenuItemId: curatedFood!.id,
      foodNote: "extra spicy",
      drinkRoundMenuItemId: curatedDrink!.id,
      drinkNote: "less ice",
    });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items/${curatedFood!.id}`,
      { method: "DELETE" },
      testEnv,
    );

    expect(res.status).toBe(200);

    const [updatedSubmission] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, submission!.id));
    expect(updatedSubmission!.foodRoundMenuItemId).toBeNull();
    expect(updatedSubmission!.foodNote).toBeNull();
    expect(updatedSubmission!.drinkRoundMenuItemId).toBe(curatedDrink!.id);
    expect(updatedSubmission!.drinkNote).toBe("less ice");
  });

  it("DELETE nulls drinkRoundMenuItemId/drinkNote on a referencing submission, leaves food side untouched", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho Bo" });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
    const round = await seedRound(db, {
      foodRestaurantId: food!.id,
      drinkRestaurantId: drink!.id,
    });
    const curatedFood = await seedRoundMenuItem(db, {
      roundId: round!.id,
      menuItemId: foodItem!.id,
    });
    const curatedDrink = await seedRoundMenuItem(db, {
      roundId: round!.id,
      menuItemId: drinkItem!.id,
    });
    const employee = await seedEmployee(db);
    const submission = await seedSubmission(db, {
      roundId: round!.id,
      employeeId: employee!.id,
      foodRoundMenuItemId: curatedFood!.id,
      foodNote: "extra spicy",
      drinkRoundMenuItemId: curatedDrink!.id,
      drinkNote: "less ice",
    });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items/${curatedDrink!.id}`,
      { method: "DELETE" },
      testEnv,
    );

    expect(res.status).toBe(200);

    const [updatedSubmission] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, submission!.id));
    expect(updatedSubmission!.drinkRoundMenuItemId).toBeNull();
    expect(updatedSubmission!.drinkNote).toBeNull();
    expect(updatedSubmission!.foodRoundMenuItemId).toBe(curatedFood!.id);
    expect(updatedSubmission!.foodNote).toBe("extra spicy");
  });

  it("DELETE with no referencing submission returns the deleted row unchanged", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id });
    const curated = await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items/${curated!.id}`,
      { method: "DELETE" },
      testEnv,
    );

    expect(res.status).toBe(200);
    const deleted = (await res.json()) as RoundMenuItem;
    expect(deleted).toEqual(curated);
  });

  it("DELETE for a nonexistent curated item returns 404", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items/999999`,
      { method: "DELETE" },
      testEnv,
    );

    expect(res.status).toBe(404);
  });

  it("POST on an open round returns 400 roundEditNotDraft", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: foodItem!.id }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(ERROR_MESSAGES.roundEditNotDraft);
  });

  it("POST on a closed round returns 400 roundEditNotDraft", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "closed" });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: foodItem!.id }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(ERROR_MESSAGES.roundEditNotDraft);
  });

  it("POST on a closed round with a mismatched-restaurant menuItemId still returns roundEditNotDraft, not roundMenuItemMismatch", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const otherFood = await seedRestaurant(db, { name: "Other Food", type: "food" });
    const otherItem = await seedMenuItem(db, { restaurantId: otherFood!.id, name: "Bun Cha" });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "closed" });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menuItemId: otherItem!.id }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(ERROR_MESSAGES.roundEditNotDraft);
  });

  it("DELETE on an open round returns 400 roundEditNotDraft, leaving the item curated", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });
    const curated = await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items/${curated!.id}`,
      { method: "DELETE" },
      testEnv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(ERROR_MESSAGES.roundEditNotDraft);

    const listRes = await app.request(`/api/rounds/${round!.id}/menu-items`, {}, testEnv);
    const list = (await listRes.json()) as RoundMenuItem[];
    expect(list).toHaveLength(1);
  });

  it("DELETE on a closed round returns 400 roundEditNotDraft, leaving the item curated", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "closed" });
    const curated = await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items/${curated!.id}`,
      { method: "DELETE" },
      testEnv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(ERROR_MESSAGES.roundEditNotDraft);

    const listRes = await app.request(`/api/rounds/${round!.id}/menu-items`, {}, testEnv);
    const list = (await listRes.json()) as RoundMenuItem[];
    expect(list).toHaveLength(1);
  });

  it("DELETE on a closed round with a nonexistent itemId still returns 404 roundMenuItemNotFound", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "closed" });

    const res = await app.request(
      `/api/rounds/${round!.id}/menu-items/999999`,
      { method: "DELETE" },
      testEnv,
    );

    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(ERROR_MESSAGES.roundMenuItemNotFound);
  });
});

describe("round-menu-items controller validation and error handling", () => {
  it("GET returns [] for a non-integer round id, not 404", async () => {
    const res = await get("/api/rounds/not-a-number/menu-items");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("POST with a non-integer round id returns 404 roundNotFound", async () => {
    const res = await post("/api/rounds/not-a-number/menu-items", { menuItemId: 1 });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: ERROR_MESSAGES.roundNotFound });
  });

  it("POST with a missing or non-integer menuItemId returns 400 menuItemIdRequired", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    for (const payload of [{}, { menuItemId: "abc" }, { menuItemId: 1.5 }]) {
      const res = await post(`/api/rounds/${round!.id}/menu-items`, payload);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: ERROR_MESSAGES.menuItemIdRequired });
    }
  });

  it("DELETE with non-integer roundId or itemId returns 404 roundMenuItemNotFound", async () => {
    const badRound = await del("/api/rounds/not-a-number/menu-items/1");
    expect(badRound.status).toBe(404);
    expect(await badRound.json()).toEqual({ error: ERROR_MESSAGES.roundMenuItemNotFound });

    const badItem = await del("/api/rounds/1/menu-items/not-a-number");
    expect(badItem.status).toBe(404);
    expect(await badItem.json()).toEqual({ error: ERROR_MESSAGES.roundMenuItemNotFound });
  });

  it("returns structured 500 when the database is unreachable", async () => {
    await expectStructured500(
      await post("/api/rounds/1/menu-items", { menuItemId: 1 }, unreachableEnv),
    );
    await expectStructured500(await get("/api/rounds/1/menu-items", unreachableEnv));
    await expectStructured500(await del("/api/rounds/1/menu-items/1", unreachableEnv));
  });
});
