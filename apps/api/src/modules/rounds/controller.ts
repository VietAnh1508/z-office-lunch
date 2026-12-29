import { Hono } from "hono";
import type { Bindings } from "../../bindings";
import { respond, withDb } from "../../lib/controller";
import { ERROR_MESSAGES } from "../../lib/errors";
import { fail, ok, type Result } from "../../lib/result";
import { parseId, trimmed } from "../../lib/utils";
import {
  createRound,
  deleteRound,
  getRound,
  listRounds,
  updateRound,
  updateRoundStatus,
} from "./service";

const roundNotFound = () => fail(ERROR_MESSAGES.roundNotFound, 404);

function parseOptionalRestaurantId(
  value: unknown,
  invalidMessage: string,
): Result<{ id: number | null }> {
  if (value === undefined || value === null || value === "") {
    return ok({ id: null });
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) ? ok({ id: parsed }) : fail(invalidMessage);
}

function parseDeadline(value: unknown): Date | null {
  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Shared by POST and PATCH. Preserves the exact error-check order:
// food parse -> deadline -> drink parse -> "needs a restaurant".
function parseRoundRestaurantsAndDeadline(body: Record<string, unknown>): Result<{
  foodRestaurantId: number | null;
  drinkRestaurantId: number | null;
  deadline: Date;
}> {
  const food = parseOptionalRestaurantId(
    body.foodRestaurantId,
    ERROR_MESSAGES.foodRestaurantIdInvalid,
  );
  if (!food.ok) {
    return food;
  }
  const deadline = parseDeadline(body.deadline);
  if (!deadline) {
    return fail(ERROR_MESSAGES.deadlineInvalid);
  }
  const drink = parseOptionalRestaurantId(
    body.drinkRestaurantId,
    ERROR_MESSAGES.drinkRestaurantIdInvalid,
  );
  if (!drink.ok) {
    return drink;
  }
  if (food.id === null && drink.id === null) {
    return fail(ERROR_MESSAGES.roundRestaurantRequired);
  }
  return ok({
    foodRestaurantId: food.id,
    drinkRestaurantId: drink.id,
    deadline,
  });
}

export const roundsControllerRoute = new Hono<{ Bindings: Bindings }>();

roundsControllerRoute.post("/", async (c) => {
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const label = trimmed(body.label);
  if (!label) {
    return respond(c, fail(ERROR_MESSAGES.labelRequired));
  }
  const parsed = parseRoundRestaurantsAndDeadline(body);
  if (!parsed.ok) {
    return respond(c, parsed);
  }

  return withDb(c, "create round", async (db) =>
    respond(
      c,
      await createRound(db, {
        label,
        foodRestaurantId: parsed.foodRestaurantId,
        drinkRestaurantId: parsed.drinkRestaurantId,
        deadline: parsed.deadline,
      }),
      201,
    ),
  );
});

roundsControllerRoute.get("/", async (c) => {
  return withDb(c, "list rounds", async (db) => c.json(await listRounds(db)));
});

roundsControllerRoute.get("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (id === null) {
    return respond(c, roundNotFound());
  }

  return withDb(c, "fetch round", async (db) => respond(c, await getRound(db, id)));
});

roundsControllerRoute.patch("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (id === null) {
    return respond(c, roundNotFound());
  }
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const parsed = parseRoundRestaurantsAndDeadline(body);
  if (!parsed.ok) {
    return respond(c, parsed);
  }

  return withDb(c, "update round", async (db) =>
    respond(
      c,
      await updateRound(db, id, {
        foodRestaurantId: parsed.foodRestaurantId,
        drinkRestaurantId: parsed.drinkRestaurantId,
        deadline: parsed.deadline,
      }),
    ),
  );
});

roundsControllerRoute.delete("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (id === null) {
    return respond(c, roundNotFound());
  }

  return withDb(c, "delete round", async (db) => respond(c, await deleteRound(db, id)));
});

roundsControllerRoute.patch("/:id/status", async (c) => {
  const id = parseId(c.req.param("id"));
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const status = body.status;

  if (id === null) {
    return respond(c, roundNotFound());
  }
  if (status !== "open" && status !== "closed" && status !== "draft") {
    return respond(c, fail(ERROR_MESSAGES.roundStatusInvalid));
  }

  return withDb(c, "update round status", async (db) =>
    respond(c, await updateRoundStatus(db, id, status)),
  );
});
