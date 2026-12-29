import { Hono } from "hono";
import type { Bindings } from "../../bindings";
import { respond, withDb } from "../../lib/controller";
import { ERROR_MESSAGES } from "../../lib/errors";
import { fail } from "../../lib/result";
import { parseId } from "../../lib/utils";
import { addRoundMenuItem, listRoundMenuItems, removeRoundMenuItem } from "./service";

export const roundMenuItemsRoute = new Hono<{ Bindings: Bindings }>();

roundMenuItemsRoute.post("/:id/menu-items", async (c) => {
  const roundId = parseId(c.req.param("id"));
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const menuItemId = Number(body.menuItemId);

  if (roundId === null) {
    return respond(c, fail(ERROR_MESSAGES.roundNotFound, 404));
  }
  if (!Number.isInteger(menuItemId)) {
    return respond(c, fail(ERROR_MESSAGES.menuItemIdRequired));
  }

  return withDb(c, "add round menu item", async (db) =>
    respond(c, await addRoundMenuItem(db, roundId, menuItemId), 201),
  );
});

roundMenuItemsRoute.get("/:id/menu-items", async (c) => {
  const roundId = parseId(c.req.param("id"));
  if (roundId === null) {
    return c.json([]);
  }

  return withDb(c, "list round menu items", async (db) =>
    c.json(await listRoundMenuItems(db, roundId)),
  );
});

roundMenuItemsRoute.delete("/:id/menu-items/:itemId", async (c) => {
  const roundId = parseId(c.req.param("id"));
  const itemId = parseId(c.req.param("itemId"));

  if (roundId === null || itemId === null) {
    return respond(c, fail(ERROR_MESSAGES.roundMenuItemNotFound, 404));
  }

  return withDb(c, "remove round menu item", async (db) =>
    respond(c, await removeRoundMenuItem(db, roundId, itemId)),
  );
});
