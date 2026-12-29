import type { Tx } from "../../lib/db-types";

export async function clearSubmissionRefs(
  _tx: Tx,
  _side: "food" | "drink",
  _roundMenuItemIds: number[],
): Promise<void> {
  throw new Error("not implemented");
}
