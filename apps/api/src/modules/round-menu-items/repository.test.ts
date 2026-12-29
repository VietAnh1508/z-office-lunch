import { eq } from "drizzle-orm";
import { roundMenuItems, rounds, submissions } from "db";
import {
  seedEmployee,
  seedMenuItem,
  seedRestaurant,
  seedRound,
  seedRoundMenuItem,
  seedSubmission,
} from "db/testing";
import { describe, expect, it } from "vitest";
import { useTestDb } from "../../test/db";
import {
  deleteById,
  findByIdInRound,
  findByRoundAndMenuItem,
  insert,
  listByRound,
} from "./repository";

describe("round-menu-items repository", () => {
  const db = useTestDb();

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

  it("listByRound returns curated items ordered by id and [] when none exist", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const itemA = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho" });
    const itemB = await seedMenuItem(db, { restaurantId: food!.id, name: "Bun" });
    const round = await seedRound(db, { foodRestaurantId: food!.id });
    const otherRound = await seedRound(db, { foodRestaurantId: food!.id, label: "Other" });

    expect(await listByRound(db, round!.id)).toEqual([]);

    const rmi1 = await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: itemA!.id });
    const rmi2 = await seedRoundMenuItem(db, { roundId: round!.id, menuItemId: itemB!.id });
    await seedRoundMenuItem(db, { roundId: otherRound!.id, menuItemId: itemA!.id });

    const rows = await listByRound(db, round!.id);
    expect(rows.map((r) => r.id)).toEqual([rmi1!.id, rmi2!.id]);
  });

  it("findByRoundAndMenuItem matches only when both roundId and menuItemId match", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const item = await seedMenuItem(db, { restaurantId: food!.id });
    const round1 = await seedRound(db, { foodRestaurantId: food!.id, label: "R1" });
    const round2 = await seedRound(db, { foodRestaurantId: food!.id, label: "R2" });
    const curated = await seedRoundMenuItem(db, { roundId: round1!.id, menuItemId: item!.id });

    expect(await findByRoundAndMenuItem(db, round1!.id, item!.id)).toEqual(curated);
    expect(await findByRoundAndMenuItem(db, round2!.id, item!.id)).toBeNull();
    expect(await findByRoundAndMenuItem(db, round1!.id, 999999)).toBeNull();
  });

  it("findByIdInRound matches only when both id and roundId match", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const item = await seedMenuItem(db, { restaurantId: food!.id });
    const round1 = await seedRound(db, { foodRestaurantId: food!.id, label: "R1" });
    const round2 = await seedRound(db, { foodRestaurantId: food!.id, label: "R2" });
    const curated = await seedRoundMenuItem(db, { roundId: round1!.id, menuItemId: item!.id });

    expect(await findByIdInRound(db, round1!.id, curated!.id)).toEqual(curated);
    expect(await findByIdInRound(db, round2!.id, curated!.id)).toBeNull();
    expect(await findByIdInRound(db, round1!.id, 999999)).toBeNull();
  });

  it("insert and deleteById persist and remove rows (including inside a transaction)", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const item = await seedMenuItem(db, { restaurantId: food!.id });
    const round = await seedRound(db, { foodRestaurantId: food!.id });

    const inserted = await insert(db, round!.id, item!.id);
    expect(inserted).toMatchObject({ roundId: round!.id, menuItemId: item!.id });

    const deleted = await db.transaction((tx) => deleteById(tx, inserted.id));
    expect(deleted).toEqual(inserted);
    expect(await findByIdInRound(db, round!.id, inserted.id)).toBeNull();
  });
});
