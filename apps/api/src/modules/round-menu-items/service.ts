import type { Db } from "../../lib/db-types";
import { ERROR_MESSAGES } from "../../lib/errors";
import { fail, ok, type Result } from "../../lib/result";
import { findById as findMenuItemById } from "../menu-items/repository";
import { findById as findRoundById } from "../rounds/repository";
import { clearSubmissionRefs } from "../submissions/repository";
import * as repo from "./repository";
import type { RoundMenuItemRow } from "./repository";

export async function listRoundMenuItems(db: Db, roundId: number): Promise<RoundMenuItemRow[]> {
  return repo.listByRound(db, roundId);
}

export async function addRoundMenuItem(
  db: Db,
  roundId: number,
  menuItemId: number,
): Promise<Result<RoundMenuItemRow, number>> {
  const round = await findRoundById(db, roundId);
  if (!round) {
    return fail(ERROR_MESSAGES.roundNotFound, 404);
  }
  if (round.status !== "draft") {
    return fail(ERROR_MESSAGES.roundEditNotDraft);
  }

  const menuItem = await findMenuItemById(db, menuItemId);
  if (!menuItem) {
    return fail(ERROR_MESSAGES.menuItemNotFound, 404);
  }
  if (
    menuItem.restaurantId !== round.foodRestaurantId &&
    menuItem.restaurantId !== round.drinkRestaurantId
  ) {
    return fail(ERROR_MESSAGES.roundMenuItemMismatch);
  }

  const existing = await repo.findByRoundAndMenuItem(db, roundId, menuItemId);
  if (existing) {
    return fail(ERROR_MESSAGES.roundMenuItemAlreadyCurated, 409);
  }

  return ok(await repo.insert(db, roundId, menuItemId));
}

export async function removeRoundMenuItem(
  db: Db,
  roundId: number,
  itemId: number,
): Promise<Result<RoundMenuItemRow, number>> {
  const existing = await repo.findByIdInRound(db, roundId, itemId);
  if (!existing) {
    return fail(ERROR_MESSAGES.roundMenuItemNotFound, 404);
  }

  const round = await findRoundById(db, roundId);
  if (!round) {
    return fail(ERROR_MESSAGES.roundMenuItemNotFound, 404);
  }
  if (round.status !== "draft") {
    return fail(ERROR_MESSAGES.roundEditNotDraft);
  }

  const row = await db.transaction(async (tx) => {
    await clearSubmissionRefs(tx, "food", [itemId]);
    await clearSubmissionRefs(tx, "drink", [itemId]);
    return repo.deleteById(tx, itemId);
  });

  return ok(row);
}
