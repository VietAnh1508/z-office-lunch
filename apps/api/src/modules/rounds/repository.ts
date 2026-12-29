import { rounds } from "db";
import type { DbOrTx, Tx } from "../../lib/db-types";

export type RoundRow = typeof rounds.$inferSelect;
export type RoundStatus = RoundRow["status"];

export type NewRound = {
  label: string;
  foodRestaurantId: number | null;
  drinkRestaurantId: number | null;
  deadline: Date;
  status: "draft";
};

export type UpdateRoundFields = {
  foodRestaurantId: number | null;
  drinkRestaurantId: number | null;
  deadline: Date;
};

export async function findById(_db: DbOrTx, _id: number): Promise<RoundRow | null> {
  throw new Error("not implemented");
}

export async function list(_db: DbOrTx): Promise<RoundRow[]> {
  throw new Error("not implemented");
}

export async function insert(_db: DbOrTx, _values: NewRound): Promise<RoundRow> {
  throw new Error("not implemented");
}

export async function update(
  _db: DbOrTx,
  _id: number,
  _values: UpdateRoundFields,
): Promise<RoundRow> {
  throw new Error("not implemented");
}

export async function updateStatus(
  _db: DbOrTx,
  _id: number,
  _status: RoundStatus,
): Promise<RoundRow> {
  throw new Error("not implemented");
}

export async function deleteById(_db: DbOrTx, _id: number): Promise<RoundRow> {
  throw new Error("not implemented");
}

export async function findOtherOpenRound(
  _db: DbOrTx,
  _excludeRoundId: number,
): Promise<RoundRow | null> {
  throw new Error("not implemented");
}

export async function countCuratedItemsForRestaurant(
  _db: DbOrTx,
  _roundId: number,
  _restaurantId: number,
): Promise<number> {
  throw new Error("not implemented");
}

export async function findCuratedItemIdsForRestaurant(
  _db: DbOrTx,
  _roundId: number,
  _restaurantId: number,
): Promise<number[]> {
  throw new Error("not implemented");
}

export async function insertCuratedItems(
  _tx: Tx,
  _roundId: number,
  _menuItemIds: number[],
): Promise<void> {
  throw new Error("not implemented");
}

export async function deleteCuratedItemsByIds(_tx: Tx, _ids: number[]): Promise<void> {
  throw new Error("not implemented");
}
