import { roundMenuItems } from "db";
import type { DbOrTx } from "../../lib/db-types";

export type RoundMenuItemRow = typeof roundMenuItems.$inferSelect;

export async function listByRound(_db: DbOrTx, _roundId: number): Promise<RoundMenuItemRow[]> {
  throw new Error("not implemented");
}

export async function findByRoundAndMenuItem(
  _db: DbOrTx,
  _roundId: number,
  _menuItemId: number,
): Promise<RoundMenuItemRow | null> {
  throw new Error("not implemented");
}

export async function findByIdInRound(
  _db: DbOrTx,
  _roundId: number,
  _itemId: number,
): Promise<RoundMenuItemRow | null> {
  throw new Error("not implemented");
}

export async function insert(
  _db: DbOrTx,
  _roundId: number,
  _menuItemId: number,
): Promise<RoundMenuItemRow> {
  throw new Error("not implemented");
}

export async function deleteById(_db: DbOrTx, _itemId: number): Promise<RoundMenuItemRow> {
  throw new Error("not implemented");
}
