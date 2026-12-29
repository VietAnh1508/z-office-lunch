import { eq } from "drizzle-orm";
import { createDb, roundMenuItems, rounds } from "db";
import {
  TEST_DATABASE_URL,
  seedMenuItem,
  seedRestaurant,
  seedRound,
  seedRoundMenuItem,
  truncateAll,
} from "db/testing";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../index";
import { testEnv } from "../../test/env";

type Round = typeof rounds.$inferSelect;

const db = createDb(TEST_DATABASE_URL);

describe("rounds delete & update validation routes", () => {
  beforeEach(async () => {
    await truncateAll(db);
  });

  afterAll(async () => {
    await db.$client.end();
  });

  describe("round deletion", () => {
    it("DELETE removes a draft round", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id });

      const res = await app.request(`/api/rounds/${round!.id}`, { method: "DELETE" }, testEnv);

      expect(res.status).toBe(200);
      const deleted = (await res.json()) as Round;
      expect(deleted.id).toBe(round!.id);

      const listRes = await app.request("/api/rounds", {}, testEnv);
      const list = (await listRes.json()) as Round[];
      expect(list).toHaveLength(0);
    });

    it("DELETE removes curated menu items for the round along with it", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
      const round = await seedRound(db, { foodRestaurantId: food!.id });
      await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

      const res = await app.request(`/api/rounds/${round!.id}`, { method: "DELETE" }, testEnv);

      expect(res.status).toBe(200);

      const [orphan] = await db
        .select()
        .from(roundMenuItems)
        .where(eq(roundMenuItems.roundId, round!.id));
      expect(orphan).toBeUndefined();
    });

    it("DELETE an open round returns 400", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });

      const res = await app.request(`/api/rounds/${round!.id}`, { method: "DELETE" }, testEnv);

      expect(res.status).toBe(400);
    });

    it("DELETE a closed round returns 400", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id, status: "closed" });

      const res = await app.request(`/api/rounds/${round!.id}`, { method: "DELETE" }, testEnv);

      expect(res.status).toBe(400);
    });

    it("DELETE for a nonexistent round returns 404", async () => {
      const res = await app.request("/api/rounds/999999", { method: "DELETE" }, testEnv);

      expect(res.status).toBe(404);
    });

    it("DELETE with a non-integer id returns 404", async () => {
      const res = await app.request("/api/rounds/abc", { method: "DELETE" }, testEnv);

      expect(res.status).toBe(404);
    });
  });

  describe("round update validation", () => {
    it("PATCH on an open round returns 400 and leaves the row unchanged", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });

      const res = await app.request(
        `/api/rounds/${round!.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deadline: "2026-09-01T12:00:00.000Z",
            foodRestaurantId: food!.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);

      const [unchanged] = await db.select().from(rounds).where(eq(rounds.id, round!.id));
      expect(unchanged!.deadline).toEqual(round!.deadline);
    });

    it("PATCH on a closed round returns 400", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id, status: "closed" });

      const res = await app.request(
        `/api/rounds/${round!.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deadline: "2026-09-01T12:00:00.000Z",
            foodRestaurantId: food!.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
    });

    it("PATCH for a nonexistent round returns 404", async () => {
      const food = await seedRestaurant(db, { type: "food" });

      const res = await app.request(
        "/api/rounds/999999",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deadline: "2026-09-01T12:00:00.000Z",
            foodRestaurantId: food!.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(404);
    });

    it("PATCH with a non-integer id returns 404", async () => {
      const res = await app.request(
        "/api/rounds/abc",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deadline: "2026-09-01T12:00:00.000Z", foodRestaurantId: 1 }),
        },
        testEnv,
      );

      expect(res.status).toBe(404);
    });

    it("PATCH with an invalid deadline returns 400", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id });

      const res = await app.request(
        `/api/rounds/${round!.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ foodRestaurantId: food!.id }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
    });

    it("PATCH with a non-integer foodRestaurantId returns 400", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id });

      const res = await app.request(
        `/api/rounds/${round!.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deadline: "2026-09-01T12:00:00.000Z" }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
    });

    it("PATCH with a foodRestaurantId referencing a missing restaurant returns 404", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id });

      const res = await app.request(
        `/api/rounds/${round!.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deadline: "2026-09-01T12:00:00.000Z",
            foodRestaurantId: 999999,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(404);
    });

    it("PATCH with a foodRestaurantId pointing at a drink restaurant returns 400", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const drink = await seedRestaurant(db, { type: "drink" });
      const round = await seedRound(db, { foodRestaurantId: food!.id });

      const res = await app.request(
        `/api/rounds/${round!.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deadline: "2026-09-01T12:00:00.000Z",
            foodRestaurantId: drink!.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
    });

    it("PATCH with a non-integer drinkRestaurantId returns 400", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id });

      const res = await app.request(
        `/api/rounds/${round!.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deadline: "2026-09-01T12:00:00.000Z",
            foodRestaurantId: food!.id,
            drinkRestaurantId: "abc",
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
    });

    it("PATCH with a drinkRestaurantId pointing at a food restaurant returns 400", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const otherFood = await seedRestaurant(db, { name: "Other Food", type: "food" });
      const round = await seedRound(db, { foodRestaurantId: food!.id });

      const res = await app.request(
        `/api/rounds/${round!.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deadline: "2026-09-01T12:00:00.000Z",
            foodRestaurantId: food!.id,
            drinkRestaurantId: otherFood!.id,
          }),
        },
        testEnv,
      );

      expect(res.status).toBe(400);
    });
  });
});
