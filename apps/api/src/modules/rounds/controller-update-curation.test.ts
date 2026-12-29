import { eq } from "drizzle-orm";
import { createDb, roundMenuItems } from "db";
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

const db = createDb(TEST_DATABASE_URL);

describe("auto-curation on restaurant change", () => {
  beforeEach(async () => {
    await truncateAll(db);
  });

  afterAll(async () => {
    await db.$client.end();
  });

  it("PATCH changing foodRestaurantId auto-curates the new restaurant's active items", async () => {
    const food = await seedRestaurant(db, { name: "Pho 24", type: "food" });
    const otherFood = await seedRestaurant(db, { name: "Bun Cha", type: "food" });
    const otherFoodItem = await seedMenuItem(db, {
      restaurantId: otherFood!.id,
      name: "Bun Cha",
    });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deadline: round!.deadline.toISOString(),
          foodRestaurantId: otherFood!.id,
        }),
      },
      testEnv,
    );

    expect(res.status).toBe(200);
    const curated = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, round!.id));
    expect(curated).toHaveLength(1);
    expect(curated[0]?.menuItemId).toBe(otherFoodItem!.id);
  });

  it("PATCH changing drinkRestaurantId auto-curates the new restaurant's active items", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
    const otherDrink = await seedRestaurant(db, { name: "Coconut Coffee", type: "drink" });
    const otherDrinkItem = await seedMenuItem(db, {
      restaurantId: otherDrink!.id,
      name: "Coconut Coffee",
    });
    const round = await seedRound(db, {
      foodRestaurantId: food!.id,
      drinkRestaurantId: drink!.id,
    });

    const res = await app.request(
      `/api/rounds/${round!.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deadline: round!.deadline.toISOString(),
          foodRestaurantId: food!.id,
          drinkRestaurantId: otherDrink!.id,
        }),
      },
      testEnv,
    );

    expect(res.status).toBe(200);
    const curated = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, round!.id));
    expect(curated).toHaveLength(1);
    expect(curated[0]?.menuItemId).toBe(otherDrinkItem!.id);
  });

  it("PATCH clearing drinkRestaurantId (value→null) purges and curates nothing", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
    const round = await seedRound(db, {
      foodRestaurantId: food!.id,
      drinkRestaurantId: drink!.id,
    });
    await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: drinkItem!.id });

    const res = await app.request(
      `/api/rounds/${round!.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deadline: round!.deadline.toISOString(),
          foodRestaurantId: food!.id,
        }),
      },
      testEnv,
    );

    expect(res.status).toBe(200);
    const curated = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, round!.id));
    expect(curated).toHaveLength(0);
  });

  it("PATCH setting drinkRestaurantId for the first time (null→value) auto-curates its active items, leaving food untouched", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho Bo" });
    const drink = await seedRestaurant(db, { name: "Tra Da Corner", type: "drink" });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tra Da" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });
    const curatedFood = await seedRoundMenuItem(db, {
      roundId: round!.id,
      menuItemId: foodItem!.id,
    });

    const res = await app.request(
      `/api/rounds/${round!.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deadline: round!.deadline.toISOString(),
          foodRestaurantId: food!.id,
          drinkRestaurantId: drink!.id,
        }),
      },
      testEnv,
    );

    expect(res.status).toBe(200);
    const curated = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, round!.id));
    expect(curated.map((c) => c.menuItemId).sort((a, b) => a - b)).toEqual(
      [foodItem!.id, drinkItem!.id].sort((a, b) => a - b),
    );
    expect(curated.some((c) => c.id === curatedFood!.id)).toBe(true);
  });

  it("PATCH with a deadline-only change auto-curates nothing on either side", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    // Added to the restaurant after round creation -- auto-curation only
    // fires on round create or a restaurant change, not when a restaurant's
    // menu items change later, so a deadline-only PATCH must not pick it up.
    await seedMenuItem(db, { restaurantId: food!.id, name: "New Item" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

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

    expect(res.status).toBe(200);
    const curated = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, round!.id));
    expect(curated).toHaveLength(0);
  });

  it("PATCH A→B then B→A re-triggers full auto-curation, re-inserting a previously unchecked item", async () => {
    const foodA = await seedRestaurant(db, { name: "Pho 24", type: "food" });
    const itemA1 = await seedMenuItem(db, { restaurantId: foodA!.id, name: "Pho Bo" });
    const itemA2 = await seedMenuItem(db, { restaurantId: foodA!.id, name: "Pho Ga" });
    const foodB = await seedRestaurant(db, { name: "Bun Cha", type: "food" });
    const round = await seedRound(db, { foodRestaurantId: foodA!.id });
    // Simulates the state right after round creation auto-curated both A
    // items and the admin then manually opted itemA2 back out, before the
    // restaurant is ever changed.
    await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: itemA1!.id });

    await app.request(
      `/api/rounds/${round!.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deadline: round!.deadline.toISOString(),
          foodRestaurantId: foodB!.id,
        }),
      },
      testEnv,
    );
    const res = await app.request(
      `/api/rounds/${round!.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deadline: round!.deadline.toISOString(),
          foodRestaurantId: foodA!.id,
        }),
      },
      testEnv,
    );

    expect(res.status).toBe(200);
    const curated = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, round!.id));
    expect(curated.map((c) => c.menuItemId).sort((a, b) => a - b)).toEqual(
      [itemA1!.id, itemA2!.id].sort((a, b) => a - b),
    );
  });
});
