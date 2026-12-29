import { eq } from "drizzle-orm";
import { submissions } from "db";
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
import { useTestDb } from "../../test/db";
import { clearSubmissionRefs } from "./repository";

describe("submissions repository", () => {
  const db = useTestDb();

  it("clearSubmissionRefs nulls food refs and notes without touching drink side", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { type: "drink" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id });
    const { options } = await seedSizePreset(db, { labels: ["M"] });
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

    await db.transaction((tx) => clearSubmissionRefs(tx, "food", [curatedFood!.id]));

    const [updated] = await db.select().from(submissions).where(eq(submissions.id, sub!.id));
    expect(updated!.foodRoundMenuItemId).toBeNull();
    expect(updated!.foodNote).toBeNull();
    expect(updated!.drinkRoundMenuItemId).toBe(curatedDrink!.id);
    expect(updated!.drinkNote).toBe("less ice");
    expect(updated!.drinkSizeOptionId).toBe(options[0]!.id);
  });

  it("clearSubmissionRefs nulls drink refs, notes, and size option without touching food side", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const drink = await seedRestaurant(db, { type: "drink" });
    const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
    const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id });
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
      foodNote: "extra spicy",
      drinkRoundMenuItemId: curatedDrink!.id,
      drinkNote: "less sugar",
      drinkSizeOptionId: options[0]!.id,
    });

    await db.transaction((tx) => clearSubmissionRefs(tx, "drink", [curatedDrink!.id]));

    const [updated] = await db.select().from(submissions).where(eq(submissions.id, sub!.id));
    expect(updated!.drinkRoundMenuItemId).toBeNull();
    expect(updated!.drinkNote).toBeNull();
    expect(updated!.drinkSizeOptionId).toBeNull();
    expect(updated!.foodRoundMenuItemId).toBe(curatedFood!.id);
    expect(updated!.foodNote).toBe("extra spicy");
  });

  it("clearSubmissionRefs is a no-op when given an empty id list", async () => {
    await expect(
      db.transaction((tx) => clearSubmissionRefs(tx, "food", [])),
    ).resolves.toBeUndefined();
  });
});
