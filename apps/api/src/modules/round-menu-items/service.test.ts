import { eq } from "drizzle-orm";
import { roundMenuItems, submissions } from "db";
import {
  seedEmployee,
  seedMenuItem,
  seedRestaurant,
  seedRound,
  seedRoundMenuItem,
  seedSizePreset,
  seedSubmission,
} from "db/testing";
import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES } from "../../lib/errors";
import { useTestDb } from "../../test/db";
import { addRoundMenuItem, listRoundMenuItems, removeRoundMenuItem } from "./service";

const failure = (error: string, status: number) => ({ ok: false, error, status });

describe("round-menu-items service", () => {
  const db = useTestDb();

  it("listRoundMenuItems returns curated items for a round", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const item = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id });
    const curated = await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: item!.id });

    const rows = await listRoundMenuItems(db, round!.id);
    expect(rows).toEqual([curated]);
    expect(await listRoundMenuItems(db, 999999)).toEqual([]);
  });

  it("addRoundMenuItem enforces round existence, draft-only check (before menu item checks), menu item existence, restaurant match, and duplicate 409", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const otherFood = await seedRestaurant(db, { name: "Other Food", type: "food" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho" });
    const otherItem = await seedMenuItem(db, { restaurantId: otherFood!.id, name: "Bun" });
    const draftRound = await seedRound(db, { foodRestaurantId: food!.id });
    const closedRound = await seedRound(db, { foodRestaurantId: food!.id, status: "closed" });

    expect(await addRoundMenuItem(db, 999999, foodItem!.id)).toEqual(
      failure(ERROR_MESSAGES.roundNotFound, 404),
    );
    expect(await addRoundMenuItem(db, closedRound!.id, otherItem!.id)).toEqual(
      failure(ERROR_MESSAGES.roundEditNotDraft, 400),
    );
    expect(await addRoundMenuItem(db, draftRound!.id, 999999)).toEqual(
      failure(ERROR_MESSAGES.menuItemNotFound, 404),
    );
    expect(await addRoundMenuItem(db, draftRound!.id, otherItem!.id)).toEqual(
      failure(ERROR_MESSAGES.roundMenuItemMismatch, 400),
    );

    await seedRoundMenuItem(db, { roundId: draftRound!.id, menuItemId: foodItem!.id });
    expect(await addRoundMenuItem(db, draftRound!.id, foodItem!.id)).toEqual(
      failure(ERROR_MESSAGES.roundMenuItemAlreadyCurated, 409),
    );
  });

  it("addRoundMenuItem inserts a valid food or drink item on a draft round", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { type: "drink" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho" });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tea" });
    const round = await seedRound(db, {
      foodRestaurantId: food!.id,
      drinkRestaurantId: drink!.id,
    });

    const foodRes = await addRoundMenuItem(db, round!.id, foodItem!.id);
    expect(foodRes).toMatchObject({ ok: true, roundId: round!.id, menuItemId: foodItem!.id });

    const drinkRes = await addRoundMenuItem(db, round!.id, drinkItem!.id);
    expect(drinkRes).toMatchObject({ ok: true, roundId: round!.id, menuItemId: drinkItem!.id });
  });

  it("removeRoundMenuItem checks item existence before draft status, rejects non-draft rounds, and deletes when draft", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const item = await seedMenuItem(db, { restaurantId: food!.id });
    const draftRound = await seedRound(db, { foodRestaurantId: food!.id });
    const openRound = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });
    const openCurated = await seedRoundMenuItem(db, {
      roundId: openRound!.id,
      menuItemId: item!.id,
    });
    const draftCurated = await seedRoundMenuItem(db, {
      roundId: draftRound!.id,
      menuItemId: item!.id,
    });

    expect(await removeRoundMenuItem(db, openRound!.id, 999999)).toEqual(
      failure(ERROR_MESSAGES.roundMenuItemNotFound, 404),
    );
    expect(await removeRoundMenuItem(db, openRound!.id, draftCurated!.id)).toEqual(
      failure(ERROR_MESSAGES.roundMenuItemNotFound, 404),
    );
    expect(await removeRoundMenuItem(db, openRound!.id, openCurated!.id)).toEqual(
      failure(ERROR_MESSAGES.roundEditNotDraft, 400),
    );

    const deleted = await removeRoundMenuItem(db, draftRound!.id, draftCurated!.id);
    expect(deleted).toMatchObject({ ok: true, id: draftCurated!.id });
  });

  it("removeRoundMenuItem clears referencing food and drink submissions (including notes and drinkSizeOptionId) and deletes the item in one transaction", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { type: "drink" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho" });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tea" });
    const { options } = await seedSizePreset(db, { labels: ["L"] });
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
    const emp = await seedEmployee(db);
    const sub = await seedSubmission(db, {
      roundId: round!.id,
      employeeId: emp!.id,
      foodRoundMenuItemId: curatedFood!.id,
      foodNote: "no onion",
      drinkRoundMenuItemId: curatedDrink!.id,
      drinkNote: "less ice",
      drinkSizeOptionId: options[0]!.id,
    });

    const delDrink = await removeRoundMenuItem(db, round!.id, curatedDrink!.id);
    expect(delDrink).toMatchObject({ ok: true, id: curatedDrink!.id });

    const [afterDrink] = await db.select().from(submissions).where(eq(submissions.id, sub!.id));
    expect(afterDrink!.drinkRoundMenuItemId).toBeNull();
    expect(afterDrink!.drinkNote).toBeNull();
    expect(afterDrink!.drinkSizeOptionId).toBeNull();
    expect(afterDrink!.foodRoundMenuItemId).toBe(curatedFood!.id);
    expect(afterDrink!.foodNote).toBe("no onion");

    const delFood = await removeRoundMenuItem(db, round!.id, curatedFood!.id);
    expect(delFood).toMatchObject({ ok: true, id: curatedFood!.id });

    const [afterFood] = await db.select().from(submissions).where(eq(submissions.id, sub!.id));
    expect(afterFood!.foodRoundMenuItemId).toBeNull();
    expect(afterFood!.foodNote).toBeNull();

    const remaining = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, round!.id));
    expect(remaining).toEqual([]);
  });
});
