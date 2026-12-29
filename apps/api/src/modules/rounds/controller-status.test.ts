import { createDb, rounds } from "db";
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

describe("round status transitions", () => {
  beforeEach(async () => {
    await truncateAll(db);
  });

  afterAll(async () => {
    await db.$client.end();
  });

  it("PATCH opens a round with at least one curated food item", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id });
    await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: foodItem!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "open" }),
      },
      testEnv,
    );

    expect(res.status).toBe(200);
    const updated = (await res.json()) as Round;
    expect(updated.status).toBe("open");
  });

  it("PATCH opening a round with zero curated food items returns 400", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "open" }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
  });

  it("PATCH opening a round while another round is open returns 409", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItemA = await seedMenuItem(db, { restaurantId: food!.id, name: "Item A" });
    const foodItemB = await seedMenuItem(db, { restaurantId: food!.id, name: "Item B" });
    const openRound = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });
    await seedRoundMenuItem(db, { roundId: openRound!.id, menuItemId: foodItemA!.id });
    const draftRound = await seedRound(db, { foodRestaurantId: food!.id, label: "Round 2" });
    await seedRoundMenuItem(db, { roundId: draftRound!.id, menuItemId: foodItemB!.id });

    const res = await app.request(
      `/api/rounds/${draftRound!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "open" }),
      },
      testEnv,
    );

    expect(res.status).toBe(409);
  });

  it("PATCH closes an open round", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });

    const res = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "closed" }),
      },
      testEnv,
    );

    expect(res.status).toBe(200);
    const updated = (await res.json()) as Round;
    expect(updated.status).toBe("closed");
  });

  it("PATCH closing a draft round returns 400", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "closed" }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
  });

  it("PATCH reverts an open round to draft", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });

    const res = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "draft" }),
      },
      testEnv,
    );

    expect(res.status).toBe(200);
    const updated = (await res.json()) as Round;
    expect(updated.status).toBe("draft");
  });

  it("PATCH reverting a draft round to draft returns 400", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "draft" }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
  });

  it("PATCH reverting a closed round to draft returns 400", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "closed" });

    const res = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "draft" }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
  });

  it("reverting and reopening still enforces roundOpenNoFoodItems if curation was emptied out", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });
    const roundMenuItem = await seedRoundMenuItem(db, {
      roundId: round!.id,
      menuItemId: foodItem!.id,
    });

    const revertRes = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "draft" }),
      },
      testEnv,
    );
    expect(revertRes.status).toBe(200);

    await app.request(
      `/api/rounds/${round!.id}/menu-items/${roundMenuItem!.id}`,
      { method: "DELETE" },
      testEnv,
    );

    const reopenRes = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "open" }),
      },
      testEnv,
    );

    expect(reopenRes.status).toBe(400);
  });

  it("PATCH with an invalid status value returns 400", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "bogus" }),
      },
      testEnv,
    );

    expect(res.status).toBe(400);
  });

  it("PATCH status for a nonexistent round returns 404", async () => {
    const res = await app.request(
      "/api/rounds/999999/status",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "open" }),
      },
      testEnv,
    );

    expect(res.status).toBe(404);
  });
});
