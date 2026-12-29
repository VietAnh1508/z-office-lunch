import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { menuItems, roundMenuItems, rounds } from "db";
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

export async function findById(db: DbOrTx, id: number): Promise<RoundRow | null> {
  const [row] = await db.select().from(rounds).where(eq(rounds.id, id));
  return row ?? null;
}

export async function list(db: DbOrTx): Promise<RoundRow[]> {
  return db.select().from(rounds).orderBy(rounds.id);
}

export async function insert(db: DbOrTx, values: NewRound): Promise<RoundRow> {
  const [row] = await db.insert(rounds).values(values).returning();
  return row!;
}

export async function update(db: DbOrTx, id: number, values: UpdateRoundFields): Promise<RoundRow> {
  const [row] = await db.update(rounds).set(values).where(eq(rounds.id, id)).returning();
  return row!;
}

export async function updateStatus(db: DbOrTx, id: number, status: RoundStatus): Promise<RoundRow> {
  const [row] = await db.update(rounds).set({ status }).where(eq(rounds.id, id)).returning();
  return row!;
}

export async function deleteById(db: DbOrTx, id: number): Promise<RoundRow> {
  const [row] = await db.delete(rounds).where(eq(rounds.id, id)).returning();
  return row!;
}

export async function findOtherOpenRound(
  db: DbOrTx,
  excludeRoundId: number,
): Promise<RoundRow | null> {
  const [row] = await db
    .select()
    .from(rounds)
    .where(and(eq(rounds.status, "open"), ne(rounds.id, excludeRoundId)));
  return row ?? null;
}

export async function countCuratedItemsForRestaurant(
  db: DbOrTx,
  roundId: number,
  restaurantId: number,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(roundMenuItems)
    .innerJoin(menuItems, eq(roundMenuItems.menuItemId, menuItems.id))
    .where(and(eq(roundMenuItems.roundId, roundId), eq(menuItems.restaurantId, restaurantId)));
  return row?.count ?? 0;
}

export async function findCuratedItemIdsForRestaurant(
  db: DbOrTx,
  roundId: number,
  restaurantId: number,
): Promise<number[]> {
  const rows = await db
    .select({ id: roundMenuItems.id })
    .from(roundMenuItems)
    .innerJoin(menuItems, eq(roundMenuItems.menuItemId, menuItems.id))
    .where(and(eq(roundMenuItems.roundId, roundId), eq(menuItems.restaurantId, restaurantId)));
  return rows.map((r) => r.id);
}

// `.insert().values([])` throws in Drizzle, so the empty case is guarded.
export async function insertCuratedItems(
  tx: Tx,
  roundId: number,
  menuItemIds: number[],
): Promise<void> {
  if (menuItemIds.length === 0) {
    return;
  }
  await tx
    .insert(roundMenuItems)
    .values(menuItemIds.map((menuItemId) => ({ roundId, menuItemId })))
    .onConflictDoNothing();
}

export async function deleteCuratedItemsByIds(tx: Tx, ids: number[]): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  await tx.delete(roundMenuItems).where(inArray(roundMenuItems.id, ids));
}
