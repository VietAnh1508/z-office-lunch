import type { Db } from "../../lib/db-types";
import type { Result } from "../../lib/result";
import type { RoundMenuItemRow } from "./repository";

export async function listRoundMenuItems(_db: Db, _roundId: number): Promise<RoundMenuItemRow[]> {
  throw new Error("not implemented");
}

export async function addRoundMenuItem(
  _db: Db,
  _roundId: number,
  _menuItemId: number,
): Promise<Result<RoundMenuItemRow, number>> {
  throw new Error("not implemented");
}

export async function removeRoundMenuItem(
  _db: Db,
  _roundId: number,
  _itemId: number,
): Promise<Result<RoundMenuItemRow, number>> {
  throw new Error("not implemented");
}
