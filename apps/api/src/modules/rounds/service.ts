import type { Db, Tx } from "../../lib/db-types";
import { ERROR_MESSAGES } from "../../lib/errors";
import { fail, ok, type Result } from "../../lib/result";
import { listByRestaurant as listMenuItemsByRestaurant } from "../menu-items/repository";
import { findById as findRestaurantById } from "../restaurants/repository";
import { clearSubmissionRefs } from "../submissions/repository";
import * as repo from "./repository";
import type { RoundRow, RoundStatus } from "./repository";

export type CreateRoundInput = {
  label: string;
  foodRestaurantId: number | null;
  drinkRestaurantId: number | null;
  deadline: Date;
};

export type UpdateRoundInput = {
  foodRestaurantId: number | null;
  drinkRestaurantId: number | null;
  deadline: Date;
};

const roundNotFound = () => fail(ERROR_MESSAGES.roundNotFound, 404);

async function validateRestaurantSide(
  db: Db,
  restaurantId: number | null,
  expectedType: "food" | "drink",
  typeError: string,
): Promise<Result<Record<string, never>, number>> {
  if (restaurantId === null) {
    return ok({});
  }
  const restaurant = await findRestaurantById(db, restaurantId);
  if (!restaurant) {
    return fail(ERROR_MESSAGES.restaurantNotFound, 404);
  }
  if (restaurant.type !== expectedType) {
    return fail(typeError, 400);
  }
  return ok({});
}

async function validateRestaurants(
  db: Db,
  foodRestaurantId: number | null,
  drinkRestaurantId: number | null,
): Promise<Result<Record<string, never>, number>> {
  const foodCheck = await validateRestaurantSide(
    db,
    foodRestaurantId,
    "food",
    ERROR_MESSAGES.foodRestaurantTypeInvalid,
  );
  if (!foodCheck.ok) {
    return foodCheck;
  }
  return validateRestaurantSide(
    db,
    drinkRestaurantId,
    "drink",
    ERROR_MESSAGES.drinkRestaurantTypeInvalid,
  );
}

// Auto-curates a restaurant's currently active menu items into a round.
// Fires at round create and at a restaurant change on a draft round's PATCH.
async function autoCurateRestaurant(tx: Tx, roundId: number, restaurantId: number): Promise<void> {
  const activeItems = await listMenuItemsByRestaurant(tx, restaurantId, true);
  await repo.insertCuratedItems(
    tx,
    roundId,
    activeItems.map((item) => item.id),
  );
}

// Clears affected submissions, purges stale curated items for the previous
// restaurant, and auto-curates the new restaurant's active items.
async function replaceSideCuration(
  tx: Tx,
  roundId: number,
  side: "food" | "drink",
  oldRestaurantId: number | null,
  newRestaurantId: number | null,
): Promise<void> {
  if (oldRestaurantId !== null) {
    const staleIds = await repo.findCuratedItemIdsForRestaurant(tx, roundId, oldRestaurantId);
    await clearSubmissionRefs(tx, side, staleIds);
    await repo.deleteCuratedItemsByIds(tx, staleIds);
  }
  if (newRestaurantId !== null) {
    await autoCurateRestaurant(tx, roundId, newRestaurantId);
  }
}

export async function listRounds(db: Db): Promise<RoundRow[]> {
  return repo.list(db);
}

export async function getRound(db: Db, id: number): Promise<Result<RoundRow, number>> {
  const row = await repo.findById(db, id);
  return row ? ok(row) : roundNotFound();
}

export async function createRound(
  db: Db,
  input: CreateRoundInput,
): Promise<Result<RoundRow, number>> {
  const check = await validateRestaurants(db, input.foodRestaurantId, input.drinkRestaurantId);
  if (!check.ok) {
    return check;
  }

  const row = await db.transaction(async (tx) => {
    const inserted = await repo.insert(tx, {
      label: input.label,
      foodRestaurantId: input.foodRestaurantId,
      drinkRestaurantId: input.drinkRestaurantId,
      deadline: input.deadline,
      status: "draft",
    });

    if (input.foodRestaurantId !== null) {
      await autoCurateRestaurant(tx, inserted.id, input.foodRestaurantId);
    }
    if (input.drinkRestaurantId !== null) {
      await autoCurateRestaurant(tx, inserted.id, input.drinkRestaurantId);
    }

    return inserted;
  });

  return ok(row);
}

export async function updateRound(
  db: Db,
  id: number,
  input: UpdateRoundInput,
): Promise<Result<RoundRow, number>> {
  const round = await repo.findById(db, id);
  if (!round) {
    return roundNotFound();
  }
  if (round.status !== "draft") {
    return fail(ERROR_MESSAGES.roundEditNotDraft);
  }

  const check = await validateRestaurants(db, input.foodRestaurantId, input.drinkRestaurantId);
  if (!check.ok) {
    return check;
  }

  const foodChanged = input.foodRestaurantId !== round.foodRestaurantId;
  const drinkChanged = input.drinkRestaurantId !== round.drinkRestaurantId;

  const row = await db.transaction(async (tx) => {
    if (foodChanged) {
      await replaceSideCuration(tx, id, "food", round.foodRestaurantId, input.foodRestaurantId);
    }
    if (drinkChanged) {
      await replaceSideCuration(tx, id, "drink", round.drinkRestaurantId, input.drinkRestaurantId);
    }
    return repo.update(tx, id, {
      foodRestaurantId: input.foodRestaurantId,
      drinkRestaurantId: input.drinkRestaurantId,
      deadline: input.deadline,
    });
  });

  return ok(row);
}

export async function deleteRound(db: Db, id: number): Promise<Result<RoundRow, number>> {
  const round = await repo.findById(db, id);
  if (!round) {
    return roundNotFound();
  }
  if (round.status !== "draft") {
    return fail(ERROR_MESSAGES.roundDeleteNotDraft);
  }
  return ok(await repo.deleteById(db, id));
}

export async function updateRoundStatus(
  db: Db,
  id: number,
  status: RoundStatus,
): Promise<Result<RoundRow, number>> {
  const round = await repo.findById(db, id);
  if (!round) {
    return roundNotFound();
  }

  if (status === "open") {
    // The required side is food when the round has one, otherwise drink
    // (a drink-only round) -- a food+drink round still only needs food items.
    const requiredRestaurantId = round.foodRestaurantId ?? round.drinkRestaurantId;
    const count =
      requiredRestaurantId !== null
        ? await repo.countCuratedItemsForRestaurant(db, id, requiredRestaurantId)
        : 0;
    if (count === 0) {
      return fail(
        round.foodRestaurantId !== null
          ? ERROR_MESSAGES.roundOpenNoFoodItems
          : ERROR_MESSAGES.roundOpenNoDrinkItems,
      );
    }
    if (await repo.findOtherOpenRound(db, id)) {
      return fail(ERROR_MESSAGES.roundOpenAnotherOpen, 409);
    }
  } else if (status === "closed") {
    if (round.status !== "open") {
      return fail(ERROR_MESSAGES.roundCloseNotOpen);
    }
  } else if (round.status !== "open") {
    return fail(ERROR_MESSAGES.roundRevertNotOpen);
  }

  return ok(await repo.updateStatus(db, id, status));
}
