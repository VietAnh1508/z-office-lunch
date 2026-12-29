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
import { ERROR_MESSAGES } from "../../lib/errors";
import { useTestDb } from "../../test/db";
import {
  createRound,
  deleteRound,
  getRound,
  listRounds,
  updateRound,
  updateRoundStatus,
} from "./service";

const failure = (error: string, status: number) => ({ ok: false, error, status });

describe("rounds service", () => {
  const db = useTestDb();

  it("listRounds and getRound return rounds or 404", async () => {
    const food = await seedRestaurant(db, { type: "food" });
    const round = await seedRound(db, { foodRestaurantId: food!.id, label: "Week 1" });

    expect((await listRounds(db)).map((r) => r.id)).toEqual([round!.id]);
    expect(await getRound(db, round!.id)).toMatchObject({ ok: true, id: round!.id });
    expect(await getRound(db, 999999)).toEqual(failure(ERROR_MESSAGES.roundNotFound, 404));
  });

  describe("createRound", () => {
    it("validates restaurant existence and type", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const drink = await seedRestaurant(db, { type: "drink" });
      const deadline = new Date("2026-08-10T12:00:00.000Z");

      expect(
        await createRound(db, {
          label: "W1",
          foodRestaurantId: 999999,
          drinkRestaurantId: null,
          deadline,
        }),
      ).toEqual(failure(ERROR_MESSAGES.restaurantNotFound, 404));

      expect(
        await createRound(db, {
          label: "W1",
          foodRestaurantId: drink!.id,
          drinkRestaurantId: null,
          deadline,
        }),
      ).toEqual(failure(ERROR_MESSAGES.foodRestaurantTypeInvalid, 400));

      expect(
        await createRound(db, {
          label: "W1",
          foodRestaurantId: food!.id,
          drinkRestaurantId: 999999,
          deadline,
        }),
      ).toEqual(failure(ERROR_MESSAGES.restaurantNotFound, 404));

      expect(
        await createRound(db, {
          label: "W1",
          foodRestaurantId: food!.id,
          drinkRestaurantId: food!.id,
          deadline,
        }),
      ).toEqual(failure(ERROR_MESSAGES.drinkRestaurantTypeInvalid, 400));
    });

    it("creates a draft round and auto-curates active items on both sides", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const drink = await seedRestaurant(db, { type: "drink" });
      const activeFood = await seedMenuItem(db, { restaurantId: food!.id, name: "Pho" });
      await seedMenuItem(db, { restaurantId: food!.id, name: "Old", active: false });
      const activeDrink = await seedMenuItem(db, { restaurantId: drink!.id, name: "Tea" });

      const res = await createRound(db, {
        label: "Week 1",
        foodRestaurantId: food!.id,
        drinkRestaurantId: drink!.id,
        deadline: new Date("2026-08-10T12:00:00.000Z"),
      });

      expect(res).toMatchObject({ ok: true, label: "Week 1", status: "draft" });
      if (res.ok) {
        const curated = await db
          .select()
          .from(roundMenuItems)
          .where(eq(roundMenuItems.roundId, res.id));
        expect(curated.map((c) => c.menuItemId).sort((a, b) => a - b)).toEqual(
          [activeFood!.id, activeDrink!.id].sort((a, b) => a - b),
        );
      }
    });
  });

  describe("updateRound", () => {
    it("404s when missing and 400s when not draft", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const openRound = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });
      const deadline = new Date("2026-09-01T12:00:00.000Z");

      expect(
        await updateRound(db, 999999, {
          foodRestaurantId: food!.id,
          drinkRestaurantId: null,
          deadline,
        }),
      ).toEqual(failure(ERROR_MESSAGES.roundNotFound, 404));

      expect(
        await updateRound(db, openRound!.id, {
          foodRestaurantId: food!.id,
          drinkRestaurantId: null,
          deadline,
        }),
      ).toEqual(failure(ERROR_MESSAGES.roundEditNotDraft, 400));
    });

    it("clears stale submissions, purges stale items, and auto-curates new restaurant in one tx", async () => {
      const foodA = await seedRestaurant(db, { name: "A", type: "food" });
      const foodB = await seedRestaurant(db, { name: "B", type: "food" });
      const itemA = await seedMenuItem(db, { restaurantId: foodA!.id, name: "Item A" });
      const itemB = await seedMenuItem(db, { restaurantId: foodB!.id, name: "Item B" });
      const round = await seedRound(db, { foodRestaurantId: foodA!.id });
      const curatedA = await seedRoundMenuItem(db, {
        roundId: round!.id,
        menuItemId: itemA!.id,
      });
      const emp = await seedEmployee(db);
      const sub = await seedSubmission(db, {
        roundId: round!.id,
        employeeId: emp!.id,
        foodRoundMenuItemId: curatedA!.id,
        foodNote: "hot",
      });

      const res = await updateRound(db, round!.id, {
        foodRestaurantId: foodB!.id,
        drinkRestaurantId: null,
        deadline: new Date("2026-09-01T12:00:00.000Z"),
      });

      expect(res).toMatchObject({ ok: true, foodRestaurantId: foodB!.id });
      const curated = await db
        .select()
        .from(roundMenuItems)
        .where(eq(roundMenuItems.roundId, round!.id));
      expect(curated.map((c) => c.menuItemId)).toEqual([itemB!.id]);
      const [updatedSub] = await db.select().from(submissions).where(eq(submissions.id, sub!.id));
      expect(updatedSub!.foodRoundMenuItemId).toBeNull();
      expect(updatedSub!.foodNote).toBeNull();
    });
  });

  describe("deleteRound", () => {
    it("enforces existence and draft-only deletion", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const draft = await seedRound(db, { foodRestaurantId: food!.id });
      const open = await seedRound(db, { foodRestaurantId: food!.id, status: "open" });

      expect(await deleteRound(db, 999999)).toEqual(failure(ERROR_MESSAGES.roundNotFound, 404));
      expect(await deleteRound(db, open!.id)).toEqual(
        failure(ERROR_MESSAGES.roundDeleteNotDraft, 400),
      );
      expect(await deleteRound(db, draft!.id)).toMatchObject({ ok: true, id: draft!.id });
    });
  });

  describe("updateRoundStatus", () => {
    it("enforces state machine, open preconditions (food & drink-only), and single open round", async () => {
      const food = await seedRestaurant(db, { type: "food" });
      const drink = await seedRestaurant(db, { type: "drink" });
      const foodItem = await seedMenuItem(db, { restaurantId: food!.id });
      const drinkItem = await seedMenuItem(db, { restaurantId: drink!.id });
      const foodRound = await seedRound(db, { foodRestaurantId: food!.id });
      const drinkOnlyRound = await seedRound(db, {
        foodRestaurantId: null,
        drinkRestaurantId: drink!.id,
      });

      expect(await updateRoundStatus(db, 999999, "open")).toEqual(
        failure(ERROR_MESSAGES.roundNotFound, 404),
      );
      expect(await updateRoundStatus(db, foodRound!.id, "open")).toEqual(
        failure(ERROR_MESSAGES.roundOpenNoFoodItems, 400),
      );
      expect(await updateRoundStatus(db, drinkOnlyRound!.id, "open")).toEqual(
        failure(ERROR_MESSAGES.roundOpenNoDrinkItems, 400),
      );
      expect(await updateRoundStatus(db, foodRound!.id, "closed")).toEqual(
        failure(ERROR_MESSAGES.roundCloseNotOpen, 400),
      );
      expect(await updateRoundStatus(db, foodRound!.id, "draft")).toEqual(
        failure(ERROR_MESSAGES.roundRevertNotOpen, 400),
      );

      await seedRoundMenuItem(db, { roundId: foodRound!.id, menuItemId: foodItem!.id });
      await seedRoundMenuItem(db, { roundId: drinkOnlyRound!.id, menuItemId: drinkItem!.id });

      expect(await updateRoundStatus(db, foodRound!.id, "open")).toMatchObject({
        ok: true,
        status: "open",
      });
      expect(await updateRoundStatus(db, drinkOnlyRound!.id, "open")).toEqual(
        failure(ERROR_MESSAGES.roundOpenAnotherOpen, 409),
      );
      expect(await updateRoundStatus(db, foodRound!.id, "closed")).toMatchObject({
        ok: true,
        status: "closed",
      });
      expect(await updateRoundStatus(db, foodRound!.id, "draft")).toEqual(
        failure(ERROR_MESSAGES.roundRevertNotOpen, 400),
      );
    });
  });
});
