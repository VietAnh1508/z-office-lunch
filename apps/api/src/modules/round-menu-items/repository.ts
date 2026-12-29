import { and, eq } from "drizzle-orm";
import { roundMenuItems } from "db";
import type { DbOrTx } from "../../lib/db-types";

export type RoundMenuItemRow = typeof roundMenuItems.$inferSelect;

export async function listByRound(db: DbOrTx, roundId: number): Promise<RoundMenuItemRow[]> {
  return db
    .select()
    .from(roundMenuItems)
    .where(eq(roundMenuItems.roundId, roundId))
    .orderBy(roundMenuItems.id);
}

export async function findByRoundAndMenuItem(
  db: DbOrTx,
  roundId: number,
  menuItemId: number,
): Promise<RoundMenuItemRow | null> {
  const [row] = await db
    .select()
    .from(roundMenuItems)
    .where(and(eq(roundMenuItems.roundId, roundId), eq(roundMenuItems.menuItemId, menuItemId)));
  return row ?? null;
}

export async function findByIdInRound(
  db: DbOrTx,
  roundId: number,
  itemId: number,
): Promise<RoundMenuItemRow | null> {
  const [row] = await db
    .select()
    .from(roundMenuItems)
    .where(and(eq(roundMenuItems.id, itemId), eq(roundMenuItems.roundId, roundId)));
  return row ?? null;
}

export async function insert(
  db: DbOrTx,
  roundId: number,
  menuItemId: number,
): Promise<RoundMenuItemRow> {
  const [row] = await db.insert(roundMenuItems).values({ roundId, menuItemId }).returning();
  return row!;
}

export async function deleteById(db: DbOrTx, itemId: number): Promise<RoundMenuItemRow> {
  const [row] = await db.delete(roundMenuItems).where(eq(roundMenuItems.id, itemId)).returning();
  return row!;
}
