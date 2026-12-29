import { eq } from "drizzle-orm";
import { roundMenuItems } from "db";
import { seedMenuItem, seedRestaurant, seedRound, seedRoundMenuItem } from "db/testing";
import { describe, expect, it } from "vitest";
import { useTestDb } from "../../test/db";
import {
  countCuratedItemsForRestaurant,
  deleteById,
  deleteCuratedItemsByIds,
  findById,
  findCuratedItemIdsForRestaurant,
  findOtherOpenRound,
  insert,
  insertCuratedItems,
  list,
  update,
  updateStatus,
} from "./repository";

describe("rounds repository", () => {
  const db = useTestDb();

  it("findById returns the round or null", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id, label: "Week 1" });

    expect(await findById(db, round!.id)).toMatchObject({ id: round!.id, label: "Week 1" });
    expect(await findById(db, 999999)).toBeNull();
  });

  it("list returns rounds ordered by id", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const r1 = await seedRound(db, { foodRestaurantId: food!.id, label: "First" });
    const r2 = await seedRound(db, { foodRestaurantId: food!.id, label: "Second" });

    const rows = await list(db);
    expect(rows.map((r) => r.id)).toEqual([r1!.id, r2!.id]);
  });

  it("insert, update, updateStatus, and deleteById persist round mutations", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { type: "drink" });
    const deadline1 = new Date("2026-08-10T12:00:00.000Z");
    const deadline2 = new Date("2026-09-01T12:00:00.000Z");

    const created = await insert(db, {
      label: "Week 1",
      foodRestaurantId: food!.id,
      drinkRestaurantId: null,
      deadline: deadline1,
      status: "draft",
    });
    expect(created).toMatchObject({
      label: "Week 1",
      foodRestaurantId: food!.id,
      drinkRestaurantId: null,
      status: "draft",
    });

    const updated = await update(db, created.id, {
      foodRestaurantId: food!.id,
      drinkRestaurantId: drink!.id,
      deadline: deadline2,
    });
    expect(updated.drinkRestaurantId).toBe(drink!.id);
    expect(updated.deadline).toEqual(deadline2);

    const opened = await updateStatus(db, created.id, "open");
    expect(opened.status).toBe("open");

    const deleted = await deleteById(db, created.id);
    expect(deleted.id).toBe(created.id);
    expect(await findById(db, created.id)).toBeNull();
  });

  it("findOtherOpenRound excludes the target round id", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const open = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });
    const draft = await seedRound(db, { foodRestaurantId: food!.id, label: "Draft" });

    expect(await findOtherOpenRound(db, open!.id)).toBeNull();
    expect(await findOtherOpenRound(db, draft!.id)).toMatchObject({ id: open!.id });
  });

  it("curated item helpers count, find, insert (idempotently), and delete by restaurant", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { type: "drink" });
    const f1 = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho" });
    const f2 = await seedMenuItem(db, { restaurantId: food!.id, name: "Bun" });
    const d1 = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tea" });
    const round = await seedRound(db, {
      foodRestaurantId: food!.id,
      drinkRestaurantId: drink!.id,
    });

    await db.transaction(async (tx) => {
      await insertCuratedItems(tx, round!.id, []);
      await insertCuratedItems(tx, round!.id, [f1!.id, f2!.id, d1!.id]);
      await insertCuratedItems(tx, round!.id, [f1!.id]);
    });

    expect(await countCuratedItemsForRestaurant(db, round!.id, food!.id)).toBe(2);
    expect(await countCuratedItemsForRestaurant(db, round!.id, drink!.id)).toBe(1);

    const foodIds = await findCuratedItemIdsForRestaurant(db, round!.id, food!.id);
    expect(foodIds).toHaveLength(2);

    await db.transaction((tx) => deleteCuratedItemsByIds(tx, foodIds));
    expect(await countCuratedItemsForRestaurant(db, round!.id, food!.id)).toBe(0);
    expect(await countCuratedItemsForRestaurant(db, round!.id, drink!.id)).toBe(1);

    const remaining = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, round!.id));
    expect(remaining.map((r) => r.menuItemId)).toEqual([d1!.id]);
  });
});
