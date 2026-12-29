import { eq } from "drizzle-orm";
import { createDb, roundMenuItems, rounds, submissions } from "db";
import {
  TEST_DATABASE_URL,
  seedEmployee,
  seedMenuItem,
  seedRestaurant,
  seedRound,
  seedRoundMenuItem,
  seedSubmission,
  truncateAll,
} from "db/testing";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import app from "../index";
import { ERROR_MESSAGES } from "../lib/errors";
import { testEnv, unreachableEnv } from "../test/env";

type Round = typeof rounds.$inferSelect;
type RoundMenuItem = typeof roundMenuItems.$inferSelect;

const db = createDb(TEST_DATABASE_URL);

describe("rounds routes", () => {
  beforeEach(async () => {
    await truncateAll(db);
  });

  afterAll(async () => {
    await db.$client.end();
  });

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

  describe("public round view", () => {
    it("GET /public for a draft round returns 404", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id });

      const res = await app.request(`/api/rounds/${round!.id}/public`, {}, testEnv);

      expect(res.status).toBe(404);
    });

    it("GET /public for a nonexistent round returns 404", async () => {
      const res = await app.request("/api/rounds/999999/public", {}, testEnv);

      expect(res.status).toBe(404);
    });

    it("a draft round and a nonexistent round return the identical 404 body", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const draftRound = await seedRound(db, { foodRestaurantId: food!.id });

      const draftRes = await app.request(`/api/rounds/${draftRound!.id}/public`, {}, testEnv);
      const missingRes = await app.request("/api/rounds/999999/public", {}, testEnv);

      expect(await draftRes.json()).toEqual(await missingRes.json());
    });

    it("GET /public for an open round with no drinkRestaurantId omits drinkItems and drinkRestaurant entirely", async () => {
      const food = await seedRestaurant(db, {
        type: "food",
        contactInfo: "012-345-6789",
        note: "Cash only",
      });
      const foodItem = await seedMenuItem(db, {
        restaurantId: food!.id,
        name: "Pho Bo",
        price: "50000",
      });
      const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });
      await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

      const res = await app.request(`/api/rounds/${round!.id}/public`, {}, testEnv);

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        label: string;
        foodItems: Array<{ id: number; name: string }>;
        drinkItems?: unknown[];
        foodRestaurant: {
          id: number;
          name: string;
          menuUrl: string | null;
          menuImage: string | null;
          note: string | null;
        };
        drinkRestaurant?: unknown;
      };
      expect(body.label).toBe(round!.label);
      expect(body.foodItems).toHaveLength(1);
      expect(body.foodItems[0]?.name).toBe("Pho Bo");
      expect("drinkItems" in body).toBe(false);
      expect(body.foodRestaurant).toEqual({
        id: food!.id,
        name: food!.name,
        menuUrl: null,
        menuImage: null,
        note: "Cash only",
      });
      expect("drinkRestaurant" in body).toBe(false);
      const json = JSON.stringify(body);
      expect(json).not.toContain("price");
      expect(json).not.toContain("contactInfo");
      expect(json).not.toContain("012-345-6789");
      expect(json).not.toContain("createdAt");
      expect(json).not.toContain('"type"');
    });

    it("GET /public returns note: null for restaurants with no note, on both food and drink", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const drink = await seedRestaurant(db, { type: "drink", note: "No ice after 3pm" });
      const round = await seedRound(db, {
        foodRestaurantId: food!.id,
        drinkRestaurantId: drink!.id,
        status: "open",
      });

      const res = await app.request(`/api/rounds/${round!.id}/public`, {}, testEnv);

      const body = (await res.json()) as {
        foodRestaurant: { note: string | null };
        drinkRestaurant: { note: string | null };
      };
      expect(body.foodRestaurant.note).toBeNull();
      expect(body.drinkRestaurant.note).toBe("No ice after 3pm");
    });

    it("GET /public includes foodRestaurant's menuUrl and menuImage when set on the restaurant", async () => {
      const food = await seedRestaurant(db, {
        type: "food",
        menuUrl: "https://example.com/menu",
        menuImage: "some-r2-key",
      });
      const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho Bo" });
      const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });
      await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

      const res = await app.request(`/api/rounds/${round!.id}/public`, {}, testEnv);

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        foodRestaurant: { menuUrl: string | null; menuImage: string | null };
      };
      expect(body.foodRestaurant.menuUrl).toBe("https://example.com/menu");
      expect(body.foodRestaurant.menuImage).toBe("some-r2-key");
    });

    it("GET /public for an open round with a drinkRestaurantId includes curated drink items and drinkRestaurant", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const drink = await seedRestaurant(db, {
        name: "Tra Da Corner",
        type: "drink",
        menuUrl: "https://tradacorner.example.com",
      });
      const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho Bo" });
      const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
      const round = await seedRound(db, {
        foodRestaurantId: food!.id,
        drinkRestaurantId: drink!.id,
        status: "open",
      });
      await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });
      await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: drinkItem!.id });

      const res = await app.request(`/api/rounds/${round!.id}/public`, {}, testEnv);

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        drinkItems: Array<{ id: number; name: string }>;
        drinkRestaurant: {
          id: number;
          name: string;
          menuUrl: string | null;
          menuImage: string | null;
        };
      };
      expect(body.drinkItems).toHaveLength(1);
      expect(body.drinkItems[0]?.name).toBe("Tra Da");
      expect(body.drinkRestaurant).toEqual({
        id: drink!.id,
        name: "Tra Da Corner",
        menuUrl: "https://tradacorner.example.com",
        menuImage: null,
        note: null,
      });
    });

    it("GET /public for a closed round still returns its items, status, foodRestaurant, and drinkRestaurant", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
      const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho Bo" });
      const round = await seedRound(db, {
        foodRestaurantId: food!.id,
        drinkRestaurantId: drink!.id,
        status: "closed",
      });
      await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

      const res = await app.request(`/api/rounds/${round!.id}/public`, {}, testEnv);

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        status: string;
        foodItems: unknown[];
        foodRestaurant: { id: number };
        drinkRestaurant: { id: number };
      };
      expect(body.status).toBe("closed");
      expect(body.foodItems).toHaveLength(1);
      expect(body.foodRestaurant.id).toBe(food!.id);
      expect(body.drinkRestaurant.id).toBe(drink!.id);
    });
  });

  describe("public rounds list", () => {
    type PublicRound = {
      id: number;
      label: string;
      status: string;
      deadline: string;
      foodRestaurantName: string;
      drinkRestaurantName: string | null;
    };

    it("GET /api/rounds/public returns only open/closed rounds, draft's label absent", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      await seedRound(db, { foodRestaurantId: food!.id, label: "Draft Round" });
      await seedRound(db, { foodRestaurantId: food!.id, label: "Open Round", status: "open" });
      await seedRound(db, { foodRestaurantId: food!.id, label: "Closed Round", status: "closed" });

      const res = await app.request("/api/rounds/public", {}, testEnv);

      expect(res.status).toBe(200);
      const body = (await res.json()) as PublicRound[];
      const labels = body.map((r) => r.label);
      expect(labels).toContain("Open Round");
      expect(labels).toContain("Closed Round");
      expect(labels).not.toContain("Draft Round");
    });

    it("GET /api/rounds/public returns 200 with an array (regression guard against /:id shadowing)", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      await seedRound(db, { foodRestaurantId: food!.id, status: "open" });

      const res = await app.request("/api/rounds/public", {}, testEnv);

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(Array.isArray(body)).toBe(true);
    });

    it("GET /api/rounds/public sorts the response by deadline ascending", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      await seedRound(db, {
        foodRestaurantId: food!.id,
        label: "Later",
        status: "open",
        deadline: new Date("2026-09-01T00:00:00.000Z"),
      });
      await seedRound(db, {
        foodRestaurantId: food!.id,
        label: "Earlier",
        status: "closed",
        deadline: new Date("2026-08-01T00:00:00.000Z"),
      });

      const res = await app.request("/api/rounds/public", {}, testEnv);

      expect(res.status).toBe(200);
      const body = (await res.json()) as PublicRound[];
      expect(body.map((r) => r.label)).toEqual(["Earlier", "Later"]);
    });

    it("GET /api/rounds/public joins restaurant names, not raw ids", async () => {
      const food = await seedRestaurant(db, { name: "Pho 24", type: "food" });
      const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
      await seedRound(db, {
        foodRestaurantId: food!.id,
        drinkRestaurantId: drink!.id,
        status: "open",
      });

      const res = await app.request("/api/rounds/public", {}, testEnv);

      expect(res.status).toBe(200);
      const body = (await res.json()) as PublicRound[];
      expect(body[0]?.foodRestaurantName).toBe("Pho 24");
      expect(body[0]?.drinkRestaurantName).toBe("Tra Da Corner");
      expect(typeof body[0]?.id).toBe("number");
      expect(body[0]?.status).toBe("open");
      expect(body[0]?.deadline).toBeTruthy();
    });

    it("GET /api/rounds/public returns drinkRestaurantName: null when the round has no drink restaurant", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      await seedRound(db, { foodRestaurantId: food!.id, status: "open" });

      const res = await app.request("/api/rounds/public", {}, testEnv);

      expect(res.status).toBe(200);
      const body = (await res.json()) as PublicRound[];
      expect("drinkRestaurantName" in body[0]!).toBe(true);
      expect(body[0]?.drinkRestaurantName).toBeNull();
    });

    it("GET /api/rounds/public returns 200, [] when no rounds match", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      await seedRound(db, { foodRestaurantId: food!.id, label: "Only Draft" });

      const res = await app.request("/api/rounds/public", {}, testEnv);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([]);
    });

    it("GET /api/rounds/public returns a structured 500 when the database is unreachable", async () => {
      const res = await app.request("/api/rounds/public", {}, unreachableEnv);

      expect(res.status).toBe(500);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBeTruthy();
    });
  });

  describe("submissions", () => {
    type Submission = typeof submissions.$inferSelect;

    async function seedOpenFoodRound(overrides: Partial<typeof rounds.$inferInsert> = {}) {
      const food = await seedRestaurant(db, { name: "Pho 24", type: "food" });
      const foodMenuItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho Bo" });
      const round = await seedRound(db, {
        foodRestaurantId: food!.id,
        status: "open",
        deadline: new Date("2999-01-01T00:00:00.000Z"),
        ...overrides,
      });
      const foodRoundMenuItem = await seedRoundMenuItem(db, {
        roundId: round!.id,
        menuItemId: foodMenuItem!.id,
      });
      return { food, foodMenuItem, round: round!, foodRoundMenuItem: foodRoundMenuItem! };
    }

    it("valid POST creates a submission for the food item only", async () => {
      const { round, foodRoundMenuItem } = await seedOpenFoodRound();
      const employee = await seedEmployee(db, { fullName: "An Nguyen" });

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: employee!.id,
            foodRoundMenuItemId: foodRoundMenuItem.id,
            foodNote: "No cilantro",
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(201);
      const created = (await res.json()) as Submission;
      expect(created.roundId).toBe(round.id);
      expect(created.employeeId).toBe(employee!.id);
      expect(created.foodRoundMenuItemId).toBe(foodRoundMenuItem.id);
      expect(created.foodNote).toBe("No cilantro");
      expect(created.drinkRoundMenuItemId).toBeNull();
    });

    describe("round menu item deletion nulls a referencing submission", () => {
      it("nulls foodRoundMenuItemId when the referenced round menu item is deleted", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        await db.delete(roundMenuItems).where(eq(roundMenuItems.id, foodRoundMenuItem.id));

        const [updated] = await db
          .select()
          .from(submissions)
          .where(eq(submissions.id, submission!.id));
        expect(updated?.foodRoundMenuItemId).toBeNull();
      });

      it("nulls drinkRoundMenuItemId when the referenced round menu item is deleted", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
        const drinkMenuItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
        const drinkRoundMenuItem = await seedRoundMenuItem(db, {
          roundId: round.id,
          menuItemId: drinkMenuItem!.id,
        });
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
          drinkRoundMenuItemId: drinkRoundMenuItem!.id,
        });

        await db.delete(roundMenuItems).where(eq(roundMenuItems.id, drinkRoundMenuItem!.id));

        const [updated] = await db
          .select()
          .from(submissions)
          .where(eq(submissions.id, submission!.id));
        expect(updated?.drinkRoundMenuItemId).toBeNull();
      });
    });

    it("valid POST with drink fields persists both food and drink picks", async () => {
      const { round, foodRoundMenuItem } = await seedOpenFoodRound();
      const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
      const drinkMenuItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
      await db.update(rounds).set({ drinkRestaurantId: drink!.id }).where(eq(rounds.id, round.id));
      const drinkRoundMenuItem = await seedRoundMenuItem(db, {
        roundId: round.id,
        menuItemId: drinkMenuItem!.id,
      });
      const employee = await seedEmployee(db);

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: employee!.id,
            foodRoundMenuItemId: foodRoundMenuItem.id,
            drinkRoundMenuItemId: drinkRoundMenuItem!.id,
            drinkNote: "Less ice",
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(201);
      const created = (await res.json()) as Submission;
      expect(created.drinkRoundMenuItemId).toBe(drinkRoundMenuItem!.id);
      expect(created.drinkNote).toBe("Less ice");
    });

    it("POST without employeeId returns 400", async () => {
      const { round, foodRoundMenuItem } = await seedOpenFoodRound();

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ foodRoundMenuItemId: foodRoundMenuItem.id }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.employeeIdRequired);
    });

    it("POST without foodRoundMenuItemId returns 400", async () => {
      const { round } = await seedOpenFoodRound();
      const employee = await seedEmployee(db);

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ employeeId: employee!.id }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.foodRoundMenuItemIdRequired);
    });

    it("POST on a nonexistent round returns 404", async () => {
      const employee = await seedEmployee(db);

      const res = await app.request(
        "/api/rounds/999999/submissions",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ employeeId: employee!.id, foodRoundMenuItemId: 1 }),
        },
        testEnv,
      );

      expect(res.status).toBe(404);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.roundNotFound);
    });

    it("POST with a nonexistent employeeId returns 404", async () => {
      const { round, foodRoundMenuItem } = await seedOpenFoodRound();

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: 999999,
            foodRoundMenuItemId: foodRoundMenuItem.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(404);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.employeeNotFound);
    });

    it("POST rejected with 400 when the round is still draft", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id, status: "draft" });
      const employee = await seedEmployee(db);

      const res = await app.request(
        `/api/rounds/${round!.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ employeeId: employee!.id, foodRoundMenuItemId: 1 }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.roundNotOpenForSubmission);
    });

    it("POST rejected with 400 when the round is closed", async () => {
      const { round, foodRoundMenuItem } = await seedOpenFoodRound({ status: "closed" });
      const employee = await seedEmployee(db);

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: employee!.id,
            foodRoundMenuItemId: foodRoundMenuItem.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.roundNotOpenForSubmission);
    });

    it("POST rejected with 400 when the deadline has passed, even though status is still open", async () => {
      const { round, foodRoundMenuItem } = await seedOpenFoodRound({
        deadline: new Date("2000-01-01T00:00:00.000Z"),
      });
      const employee = await seedEmployee(db);

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: employee!.id,
            foodRoundMenuItemId: foodRoundMenuItem.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.roundDeadlinePassed);
    });

    it("POST for an existing (roundId, employeeId) submission overwrites it", async () => {
      const { round, food, foodRoundMenuItem } = await seedOpenFoodRound();
      const secondFoodMenuItem = await seedMenuItem(db, {
        restaurantId: food!.id,
        name: "Pho Ga",
      });
      const secondFoodRoundMenuItem = await seedRoundMenuItem(db, {
        roundId: round.id,
        menuItemId: secondFoodMenuItem!.id,
      });
      const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
      const drinkMenuItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
      await db.update(rounds).set({ drinkRestaurantId: drink!.id }).where(eq(rounds.id, round.id));
      const drinkRoundMenuItem = await seedRoundMenuItem(db, {
        roundId: round.id,
        menuItemId: drinkMenuItem!.id,
      });
      const employee = await seedEmployee(db);
      await seedSubmission(db, {
        roundId: round.id,
        employeeId: employee!.id,
        foodRoundMenuItemId: foodRoundMenuItem.id,
        foodNote: "No cilantro",
      });

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: employee!.id,
            foodRoundMenuItemId: secondFoodRoundMenuItem!.id,
            foodNote: "Extra spicy",
            drinkRoundMenuItemId: drinkRoundMenuItem!.id,
            drinkNote: "Less ice",
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(200);
      const body = (await res.json()) as Submission;
      expect(body.foodRoundMenuItemId).toBe(secondFoodRoundMenuItem!.id);
      expect(body.foodNote).toBe("Extra spicy");
      expect(body.drinkRoundMenuItemId).toBe(drinkRoundMenuItem!.id);
      expect(body.drinkNote).toBe("Less ice");

      const listRes = await app.request(`/api/rounds/${round.id}/submissions`, {}, testEnv);
      const rows = (await listRes.json()) as { employeeName: string; foodNote: string | null }[];
      const forEmployee = rows.filter((r) => r.employeeName === employee!.fullName);
      expect(forEmployee).toHaveLength(1);
      expect(forEmployee[0]?.foodNote).toBe("Extra spicy");
    });

    it("POST rejected with 400 when drinkRoundMenuItemId is given but the round has no drinkRestaurantId", async () => {
      const { round, foodRoundMenuItem } = await seedOpenFoodRound();
      const employee = await seedEmployee(db);

      const res = await app.request(
        `/api/rounds/${round.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: employee!.id,
            foodRoundMenuItemId: foodRoundMenuItem.id,
            drinkRoundMenuItemId: foodRoundMenuItem.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.submissionNoDrinkRestaurant);
    });

    it("POST rejected with 404 when foodRoundMenuItemId belongs to a different round", async () => {
      const { foodRoundMenuItem } = await seedOpenFoodRound();
      const { round: otherRound } = await seedOpenFoodRound();
      const employee = await seedEmployee(db);

      const res = await app.request(
        `/api/rounds/${otherRound.id}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: employee!.id,
            foodRoundMenuItemId: foodRoundMenuItem.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(404);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.roundMenuItemNotFound);
    });

    it("POST returns a structured 500 when the database is unreachable", async () => {
      const res = await app.request(
        "/api/rounds/1/submissions",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ employeeId: 1, foodRoundMenuItemId: 1 }),
        },
        unreachableEnv,
      );

      expect(res.status).toBe(500);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBeTruthy();
    });

    describe("GET submissions", () => {
      type SubmissionRow = {
        id: number;
        employeeName: string;
        foodName: string | null;
        foodNote: string | null;
        drinkName: string | null;
        drinkNote: string | null;
        foodRoundMenuItemId: number | null;
        drinkRoundMenuItemId: number | null;
      };

      it("GET returns resolved names, excluding price and raw FKs", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const employee = await seedEmployee(db, { fullName: "An Nguyen" });
        await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
          foodNote: "No cilantro",
        });

        const res = await app.request(`/api/rounds/${round.id}/submissions`, {}, testEnv);

        expect(res.status).toBe(200);
        const body = (await res.json()) as SubmissionRow[];
        expect(body).toHaveLength(1);
        expect(body[0]?.employeeName).toBe("An Nguyen");
        expect(body[0]?.foodName).toBe("Pho Bo");
        expect(body[0]?.foodNote).toBe("No cilantro");
        expect(body[0]?.drinkName).toBeNull();
        expect(body[0]?.drinkNote).toBeNull();
        expect(JSON.stringify(body)).not.toContain("price");
        expect(JSON.stringify(body)).not.toContain("employeeId");
      });

      it("GET includes foodRoundMenuItemId/drinkRoundMenuItemId alongside the resolved names", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
        const drinkMenuItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
        await db
          .update(rounds)
          .set({ drinkRestaurantId: drink!.id })
          .where(eq(rounds.id, round.id));
        const drinkRoundMenuItem = await seedRoundMenuItem(db, {
          roundId: round.id,
          menuItemId: drinkMenuItem!.id,
        });
        const employee = await seedEmployee(db);
        await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
          drinkRoundMenuItemId: drinkRoundMenuItem!.id,
        });

        const res = await app.request(`/api/rounds/${round.id}/submissions`, {}, testEnv);

        expect(res.status).toBe(200);
        const body = (await res.json()) as SubmissionRow[];
        expect(body[0]?.foodRoundMenuItemId).toBe(foodRoundMenuItem.id);
        expect(body[0]?.drinkRoundMenuItemId).toBe(drinkRoundMenuItem!.id);
      });

      it("GET includes drinkName and drinkNote when a drink was submitted", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
        const drinkMenuItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
        await db
          .update(rounds)
          .set({ drinkRestaurantId: drink!.id })
          .where(eq(rounds.id, round.id));
        const drinkRoundMenuItem = await seedRoundMenuItem(db, {
          roundId: round.id,
          menuItemId: drinkMenuItem!.id,
        });
        const employee = await seedEmployee(db);
        await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
          drinkRoundMenuItemId: drinkRoundMenuItem!.id,
          drinkNote: "Less ice",
        });

        const res = await app.request(`/api/rounds/${round.id}/submissions`, {}, testEnv);

        expect(res.status).toBe(200);
        const body = (await res.json()) as SubmissionRow[];
        expect(body[0]?.drinkName).toBe("Tra Da");
        expect(body[0]?.drinkNote).toBe("Less ice");
      });

      it("GET still includes a submission whose foodRoundMenuItemId was nulled, with foodName: null", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const employee = await seedEmployee(db, { fullName: "An Nguyen" });
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });
        // Simulates post-cascade state directly -- no route can produce this
        // deletion yet (that's tasks 030/031).
        await db
          .update(submissions)
          .set({ foodRoundMenuItemId: null })
          .where(eq(submissions.id, submission!.id));

        const res = await app.request(`/api/rounds/${round.id}/submissions`, {}, testEnv);

        expect(res.status).toBe(200);
        const body = (await res.json()) as SubmissionRow[];
        expect(body).toHaveLength(1);
        expect(body[0]?.employeeName).toBe("An Nguyen");
        expect(body[0]?.foodName).toBeNull();
      });

      it("GET returns [] for a round with no submissions", async () => {
        const { round } = await seedOpenFoodRound();

        const res = await app.request(`/api/rounds/${round.id}/submissions`, {}, testEnv);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([]);
      });

      it("GET returns [] for a non-integer round id", async () => {
        const res = await app.request("/api/rounds/abc/submissions", {}, testEnv);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([]);
      });

      it("GET returns a structured 500 when the database is unreachable", async () => {
        const res = await app.request("/api/rounds/1/submissions", {}, unreachableEnv);

        expect(res.status).toBe(500);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBeTruthy();
      });

      it("GET ?employeeId= filters to just that employee's row when others exist", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const employee = await seedEmployee(db, { fullName: "An Nguyen" });
        const otherEmployee = await seedEmployee(db, { fullName: "Binh Tran" });
        await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });
        await seedSubmission(db, {
          roundId: round.id,
          employeeId: otherEmployee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        const res = await app.request(
          `/api/rounds/${round.id}/submissions?employeeId=${employee!.id}`,
          {},
          testEnv,
        );

        expect(res.status).toBe(200);
        const body = (await res.json()) as SubmissionRow[];
        expect(body).toHaveLength(1);
        expect(body[0]?.employeeName).toBe("An Nguyen");
        expect(JSON.stringify(body)).not.toContain("employeeId");
        expect(JSON.stringify(body)).not.toContain("price");
      });

      it("GET ?employeeId= returns [] when that employee has no submission", async () => {
        const { round } = await seedOpenFoodRound();
        const employee = await seedEmployee(db);

        const res = await app.request(
          `/api/rounds/${round.id}/submissions?employeeId=${employee!.id}`,
          {},
          testEnv,
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([]);
      });
    });

    describe("PATCH /:id/submissions/:submissionId", () => {
      async function patchSubmission(roundId: number, submissionId: number, body: unknown) {
        return app.request(
          `/api/rounds/${roundId}/submissions/${submissionId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
          testEnv,
        );
      }

      it.each(["draft", "open", "closed"] as const)(
        "edits a submission's food/drink picks and notes when the round is %s",
        async (status) => {
          const { round, food, foodRoundMenuItem } = await seedOpenFoodRound({ status });
          const secondFoodMenuItem = await seedMenuItem(db, {
            restaurantId: food!.id,
            name: "Pho Ga",
          });
          const secondFoodRoundMenuItem = await seedRoundMenuItem(db, {
            roundId: round.id,
            menuItemId: secondFoodMenuItem!.id,
          });
          const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
          const drinkMenuItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
          await db
            .update(rounds)
            .set({ drinkRestaurantId: drink!.id })
            .where(eq(rounds.id, round.id));
          const drinkRoundMenuItem = await seedRoundMenuItem(db, {
            roundId: round.id,
            menuItemId: drinkMenuItem!.id,
          });
          const employee = await seedEmployee(db, { fullName: "An Nguyen" });
          const submission = await seedSubmission(db, {
            roundId: round.id,
            employeeId: employee!.id,
            foodRoundMenuItemId: foodRoundMenuItem.id,
            foodNote: "No cilantro",
          });

          const res = await patchSubmission(round.id, submission!.id, {
            foodRoundMenuItemId: secondFoodRoundMenuItem!.id,
            foodNote: "Extra spicy",
            drinkRoundMenuItemId: drinkRoundMenuItem!.id,
            drinkNote: "Less ice",
          });

          expect(res.status).toBe(200);
          const body = (await res.json()) as Submission;
          expect(body.foodRoundMenuItemId).toBe(secondFoodRoundMenuItem!.id);
          expect(body.foodNote).toBe("Extra spicy");
          expect(body.drinkRoundMenuItemId).toBe(drinkRoundMenuItem!.id);
          expect(body.drinkNote).toBe("Less ice");
        },
      );

      it("edits past the deadline, since an admin edit has no deadline check", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound({
          deadline: new Date("2000-01-01T00:00:00.000Z"),
        });
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        const res = await patchSubmission(round.id, submission!.id, {
          foodRoundMenuItemId: foodRoundMenuItem.id,
          foodNote: "Extra spicy",
        });

        expect(res.status).toBe(200);
      });

      it("clears the drink by omitting drinkRoundMenuItemId", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
        const drinkMenuItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
        await db
          .update(rounds)
          .set({ drinkRestaurantId: drink!.id })
          .where(eq(rounds.id, round.id));
        const drinkRoundMenuItem = await seedRoundMenuItem(db, {
          roundId: round.id,
          menuItemId: drinkMenuItem!.id,
        });
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
          drinkRoundMenuItemId: drinkRoundMenuItem!.id,
          drinkNote: "Less ice",
        });

        const res = await patchSubmission(round.id, submission!.id, {
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        expect(res.status).toBe(200);
        const body = (await res.json()) as Submission;
        expect(body.drinkRoundMenuItemId).toBeNull();
        expect(body.drinkNote).toBeNull();
      });

      it("edits a submission whose foodRoundMenuItemId was previously nulled by a curated-item deletion", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });
        await db
          .update(submissions)
          .set({ foodRoundMenuItemId: null })
          .where(eq(submissions.id, submission!.id));

        const res = await patchSubmission(round.id, submission!.id, {
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        expect(res.status).toBe(200);
        const body = (await res.json()) as Submission;
        expect(body.foodRoundMenuItemId).toBe(foodRoundMenuItem.id);
      });

      it("rejects with 400 when foodRoundMenuItemId is missing", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        const res = await patchSubmission(round.id, submission!.id, {});

        expect(res.status).toBe(400);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBe(ERROR_MESSAGES.foodRoundMenuItemIdRequired);
      });

      it("rejects with 404 when foodRoundMenuItemId belongs to a different round", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const { foodRoundMenuItem: otherFoodRoundMenuItem } = await seedOpenFoodRound();
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        const res = await patchSubmission(round.id, submission!.id, {
          foodRoundMenuItemId: otherFoodRoundMenuItem.id,
        });

        expect(res.status).toBe(404);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBe(ERROR_MESSAGES.roundMenuItemNotFound);
      });

      it("rejects with 400 when drinkRoundMenuItemId is given but the round has no drink restaurant", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        const res = await patchSubmission(round.id, submission!.id, {
          foodRoundMenuItemId: foodRoundMenuItem.id,
          drinkRoundMenuItemId: foodRoundMenuItem.id,
        });

        expect(res.status).toBe(400);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBe(ERROR_MESSAGES.submissionNoDrinkRestaurant);
      });

      it("returns 404 for a nonexistent submissionId", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();

        const res = await patchSubmission(round.id, 999999, {
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        expect(res.status).toBe(404);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBe(ERROR_MESSAGES.submissionNotFound);
      });

      it("returns 404 when the submission exists but belongs to a different round", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const { round: otherRound, foodRoundMenuItem: otherFoodRoundMenuItem } =
          await seedOpenFoodRound();
        const employee = await seedEmployee(db);
        const submission = await seedSubmission(db, {
          roundId: otherRound.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: otherFoodRoundMenuItem.id,
        });

        const res = await patchSubmission(round.id, submission!.id, {
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        expect(res.status).toBe(404);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBe(ERROR_MESSAGES.submissionNotFound);
      });

      it("returns 404 for a non-integer round id", async () => {
        const employee = await seedEmployee(db);
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();
        const submission = await seedSubmission(db, {
          roundId: round.id,
          employeeId: employee!.id,
          foodRoundMenuItemId: foodRoundMenuItem.id,
        });

        const res = await app.request(
          `/api/rounds/abc/submissions/${submission!.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ foodRoundMenuItemId: foodRoundMenuItem.id }),
          },
          testEnv,
        );

        expect(res.status).toBe(404);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBe(ERROR_MESSAGES.roundNotFound);
      });

      it("returns 404 for a non-integer submissionId", async () => {
        const { round, foodRoundMenuItem } = await seedOpenFoodRound();

        const res = await app.request(
          `/api/rounds/${round.id}/submissions/abc`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ foodRoundMenuItemId: foodRoundMenuItem.id }),
          },
          testEnv,
        );

        expect(res.status).toBe(404);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBe(ERROR_MESSAGES.submissionNotFound);
      });

      it("returns a structured 500 when the database is unreachable", async () => {
        const res = await app.request(
          "/api/rounds/1/submissions/1",
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ foodRoundMenuItemId: 1 }),
          },
          unreachableEnv,
        );

        expect(res.status).toBe(500);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBeTruthy();
      });
    });
  });

  describe("drink-only rounds (no food restaurant)", () => {
    type Submission = typeof submissions.$inferSelect;

    function request(method: string, path: string, body?: unknown) {
      return app.request(
        path,
        {
          method,
          headers: { "Content-Type": "application/json" },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        },
        testEnv,
      );
    }

    async function seedOpenDrinkOnlyRound() {
      const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
      const drinkMenuItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Dao" });
      const round = await seedRound(db, {
        drinkRestaurantId: drink!.id,
        status: "open",
        deadline: new Date("2999-01-01T00:00:00.000Z"),
      });
      const drinkRoundMenuItem = await seedRoundMenuItem(db, {
        roundId: round!.id,
        menuItemId: drinkMenuItem!.id,
      });
      return { drink, round: round!, drinkRoundMenuItem: drinkRoundMenuItem! };
    }

    it("POST with only a drinkRestaurantId creates the round and curates the drink items", async () => {
      const drink = await seedRestaurant(db, { type: "drink" });
      await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Dao" });

      const res = await request("POST", "/api/rounds", {
        label: "Drinks only",
        drinkRestaurantId: drink!.id,
        deadline: "2026-08-10T12:00:00.000Z",
      });

      expect(res.status).toBe(201);
      const created = (await res.json()) as Round;
      expect(created.foodRestaurantId).toBeNull();
      expect(created.drinkRestaurantId).toBe(drink!.id);
      const curated = await db
        .select()
        .from(roundMenuItems)
        .where(eq(roundMenuItems.roundId, created.id));
      expect(curated).toHaveLength(1);
    });

    it("POST with neither a food nor a drink restaurant returns 400", async () => {
      const res = await request("POST", "/api/rounds", {
        label: "Nothing",
        foodRestaurantId: null,
        deadline: "2026-08-10T12:00:00.000Z",
      });

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.roundRestaurantRequired);
    });

    it("PATCH clearing food while keeping a drink restaurant nulls it, purges its items and clears affected submissions", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
      const drink = await seedRestaurant(db, { type: "drink" });
      const round = await seedRound(db, {
        foodRestaurantId: food!.id,
        drinkRestaurantId: drink!.id,
      });
      const foodRoundMenuItem = await seedRoundMenuItem(db, {
        roundId: round!.id,
        menuItemId: foodItem!.id,
      });
      const employee = await seedEmployee(db);
      const submission = await seedSubmission(db, {
        roundId: round!.id,
        employeeId: employee!.id,
        foodRoundMenuItemId: foodRoundMenuItem!.id,
        foodNote: "No onion",
      });

      const res = await request("PATCH", `/api/rounds/${round!.id}`, {
        drinkRestaurantId: drink!.id,
        deadline: "2026-09-01T12:00:00.000Z",
      });

      expect(res.status).toBe(200);
      const updated = (await res.json()) as Round;
      expect(updated.foodRestaurantId).toBeNull();
      const remaining = await db
        .select()
        .from(roundMenuItems)
        .where(eq(roundMenuItems.roundId, round!.id));
      expect(remaining).toHaveLength(0);
      const [after] = await db.select().from(submissions).where(eq(submissions.id, submission!.id));
      expect(after!.foodRoundMenuItemId).toBeNull();
      expect(after!.foodNote).toBeNull();
    });

    it("PATCH setting a food restaurant on a drink-only round (null->value) auto-curates its active items", async () => {
      const drink = await seedRestaurant(db, { type: "drink" });
      const round = await seedRound(db, { drinkRestaurantId: drink!.id });
      const food = await seedRestaurant(db, { type: "food" });
      const foodItem = await seedMenuItem(db, { restaurantId: food!.id });

      const res = await request("PATCH", `/api/rounds/${round!.id}`, {
        foodRestaurantId: food!.id,
        drinkRestaurantId: drink!.id,
        deadline: "2026-09-01T12:00:00.000Z",
      });

      expect(res.status).toBe(200);
      const curated = await db
        .select()
        .from(roundMenuItems)
        .where(eq(roundMenuItems.roundId, round!.id));
      expect(curated.map((r) => r.menuItemId)).toEqual([foodItem!.id]);
    });

    it("PATCH with neither a food nor a drink restaurant returns 400 and leaves the round unchanged", async () => {
      const drink = await seedRestaurant(db, { type: "drink" });
      const round = await seedRound(db, { drinkRestaurantId: drink!.id });

      const res = await request("PATCH", `/api/rounds/${round!.id}`, {
        deadline: "2026-09-01T12:00:00.000Z",
      });

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.roundRestaurantRequired);
      const [after] = await db.select().from(rounds).where(eq(rounds.id, round!.id));
      expect(after!.drinkRestaurantId).toBe(drink!.id);
    });

    it("PATCH opens a drink-only round that has a curated drink item", async () => {
      const drink = await seedRestaurant(db, { type: "drink" });
      const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id });
      const round = await seedRound(db, { drinkRestaurantId: drink!.id });
      await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: drinkItem!.id });

      const res = await request("PATCH", `/api/rounds/${round!.id}/status`, { status: "open" });

      expect(res.status).toBe(200);
      expect(((await res.json()) as Round).status).toBe("open");
    });

    it("PATCH opening a drink-only round with zero curated drink items returns 400", async () => {
      const drink = await seedRestaurant(db, { type: "drink" });
      const round = await seedRound(db, { drinkRestaurantId: drink!.id });

      const res = await request("PATCH", `/api/rounds/${round!.id}/status`, { status: "open" });

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.roundOpenNoDrinkItems);
    });

    it("GET /api/rounds/public lists a drink-only round with foodRestaurantName: null", async () => {
      const { drink, round } = await seedOpenDrinkOnlyRound();

      const res = await request("GET", "/api/rounds/public");

      expect(res.status).toBe(200);
      const body = (await res.json()) as Array<{
        id: number;
        foodRestaurantName: string | null;
        drinkRestaurantName: string | null;
      }>;
      const row = body.find((r) => r.id === round.id);
      expect(row?.foodRestaurantName).toBeNull();
      expect(row?.drinkRestaurantName).toBe(drink!.name);
    });

    it("GET /:id/public omits foodItems and foodRestaurant entirely", async () => {
      const { round } = await seedOpenDrinkOnlyRound();

      const res = await request("GET", `/api/rounds/${round.id}/public`);

      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect("foodItems" in body).toBe(false);
      expect("foodRestaurant" in body).toBe(false);
      expect(body.drinkItems).toHaveLength(1);
      expect(body.drinkRestaurant).toBeTruthy();
    });

    it("POST submission with only a drink pick succeeds and stores a null food item", async () => {
      const { round, drinkRoundMenuItem } = await seedOpenDrinkOnlyRound();
      const employee = await seedEmployee(db);

      const res = await request("POST", `/api/rounds/${round.id}/submissions`, {
        employeeId: employee!.id,
        drinkRoundMenuItemId: drinkRoundMenuItem.id,
      });

      expect(res.status).toBe(201);
      const created = (await res.json()) as Submission;
      expect(created.foodRoundMenuItemId).toBeNull();
      expect(created.drinkRoundMenuItemId).toBe(drinkRoundMenuItem.id);
    });

    it("POST submission without a drink pick on a drink-only round returns 400", async () => {
      const { round } = await seedOpenDrinkOnlyRound();
      const employee = await seedEmployee(db);

      const res = await request("POST", `/api/rounds/${round.id}/submissions`, {
        employeeId: employee!.id,
      });

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.drinkRoundMenuItemIdRequired);
    });

    it("POST submission with a food pick on a drink-only round returns 400", async () => {
      const { round, drinkRoundMenuItem } = await seedOpenDrinkOnlyRound();
      const employee = await seedEmployee(db);

      const res = await request("POST", `/api/rounds/${round.id}/submissions`, {
        employeeId: employee!.id,
        foodRoundMenuItemId: drinkRoundMenuItem.id,
        drinkRoundMenuItemId: drinkRoundMenuItem.id,
      });

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe(ERROR_MESSAGES.submissionNoFoodRestaurant);
    });

    it("admin PATCH of a submission on a drink-only round accepts a drink-only body", async () => {
      const { round, drinkRoundMenuItem } = await seedOpenDrinkOnlyRound();
      const employee = await seedEmployee(db);
      const submission = await seedSubmission(db, {
        roundId: round.id,
        employeeId: employee!.id,
        foodRoundMenuItemId: null,
        drinkRoundMenuItemId: drinkRoundMenuItem.id,
      });

      const res = await request("PATCH", `/api/rounds/${round.id}/submissions/${submission!.id}`, {
        drinkRoundMenuItemId: drinkRoundMenuItem.id,
        drinkNote: "Less ice",
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as Submission;
      expect(body.foodRoundMenuItemId).toBeNull();
      expect(body.drinkNote).toBe("Less ice");
    });
  });
});
