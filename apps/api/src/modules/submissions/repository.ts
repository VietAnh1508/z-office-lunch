import { inArray } from "drizzle-orm";
import { submissions } from "db";
import type { Tx } from "../../lib/db-types";

// Clears submission references and paired notes/sizes for the given curated
// round menu items before those round_menu_items rows are deleted.
export async function clearSubmissionRefs(
  tx: Tx,
  side: "food" | "drink",
  roundMenuItemIds: number[],
): Promise<void> {
  if (roundMenuItemIds.length === 0) {
    return;
  }
  await tx
    .update(submissions)
    .set(
      side === "food"
        ? { foodRoundMenuItemId: null, foodNote: null }
        : { drinkRoundMenuItemId: null, drinkNote: null, drinkSizeOptionId: null },
    )
    .where(
      inArray(
        side === "food" ? submissions.foodRoundMenuItemId : submissions.drinkRoundMenuItemId,
        roundMenuItemIds,
      ),
    );
}
