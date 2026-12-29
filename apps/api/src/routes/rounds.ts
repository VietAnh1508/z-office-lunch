import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  employees,
  menuItemSizes,
  menuItems,
  restaurants,
  roundMenuItems,
  rounds,
  sizeOptions,
  submissions,
} from "db";
import { Hono } from "hono";
import type { Bindings } from "../bindings";
import { ERROR_MESSAGES } from "../lib/errors";
import { getDb } from "../lib/get-db";
import { fail, ok, type Result } from "../lib/result";

export const roundsRoute = new Hono<{ Bindings: Bindings }>();

const foodRestaurantAlias = alias(restaurants, "food_restaurant");
const drinkRestaurantAlias = alias(restaurants, "drink_restaurant");
const foodRoundMenuItemAlias = alias(roundMenuItems, "food_round_menu_item");
const drinkRoundMenuItemAlias = alias(roundMenuItems, "drink_round_menu_item");
const foodMenuItemAlias = alias(menuItems, "food_menu_item");
const drinkMenuItemAlias = alias(menuItems, "drink_menu_item");
const drinkSizeOptionAlias = alias(sizeOptions, "drink_size_option");

roundsRoute.get("/public", async (c) => {
  const db = getDb(c);
  try {
    const rows = await db
      .select({
        id: rounds.id,
        label: rounds.label,
        status: rounds.status,
        deadline: rounds.deadline,
        foodRestaurantName: foodRestaurantAlias.name,
        drinkRestaurantName: drinkRestaurantAlias.name,
      })
      .from(rounds)
      .leftJoin(foodRestaurantAlias, eq(rounds.foodRestaurantId, foodRestaurantAlias.id))
      .leftJoin(drinkRestaurantAlias, eq(rounds.drinkRestaurantId, drinkRestaurantAlias.id))
      .where(inArray(rounds.status, ["open", "closed"]))
      .orderBy(rounds.deadline);
    return c.json(rows);
  } catch (e) {
    console.error(JSON.stringify({ message: "failed to list public rounds", error: String(e) }));
    return c.json({ error: ERROR_MESSAGES.internal }, 500);
  } finally {
    await db.$client.end();
  }
});

roundsRoute.get("/:id/public", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) {
    return c.json({ error: ERROR_MESSAGES.roundNotFound }, 404);
  }

  const db = getDb(c);
  try {
    const [round] = await db.select().from(rounds).where(eq(rounds.id, id));
    // A draft round returns the same 404 as a nonexistent one — no partial
    // signal that it exists before the admin opens it.
    if (!round || round.status === "draft") {
      return c.json({ error: ERROR_MESSAGES.roundNotFound }, 404);
    }

    const selectCuratedItems = (restaurantId: number) =>
      db
        .select({ id: roundMenuItems.id, name: menuItems.name, menuItemId: menuItems.id })
        .from(roundMenuItems)
        .innerJoin(menuItems, eq(roundMenuItems.menuItemId, menuItems.id))
        .where(and(eq(roundMenuItems.roundId, round.id), eq(menuItems.restaurantId, restaurantId)))
        .orderBy(menuItems.name);

    const selectRestaurantMenu = (restaurantId: number) =>
      db
        .select({
          id: restaurants.id,
          name: restaurants.name,
          menuUrl: restaurants.menuUrl,
          menuImage: restaurants.menuImage,
          note: restaurants.note,
        })
        .from(restaurants)
        .where(eq(restaurants.id, restaurantId));

    const stripMenuItemId = ({ id, name }: { id: number; name: string }) => ({ id, name });
    const foodItems =
      round.foodRestaurantId !== null
        ? (await selectCuratedItems(round.foodRestaurantId)).map(stripMenuItemId)
        : null;
    const curatedDrinks =
      round.drinkRestaurantId !== null ? await selectCuratedItems(round.drinkRestaurantId) : null;
    let drinkItems: { id: number; name: string; sizes: { id: number; label: string }[] }[] | null =
      null;
    if (curatedDrinks !== null) {
      const sizeRows =
        curatedDrinks.length > 0
          ? await db
              .select({
                menuItemId: menuItemSizes.menuItemId,
                id: sizeOptions.id,
                label: sizeOptions.label,
              })
              .from(menuItemSizes)
              .innerJoin(sizeOptions, eq(sizeOptions.id, menuItemSizes.sizeOptionId))
              .where(
                inArray(
                  menuItemSizes.menuItemId,
                  curatedDrinks.map((i) => i.menuItemId),
                ),
              )
              .orderBy(asc(sizeOptions.sortOrder), asc(sizeOptions.id))
          : [];
      drinkItems = curatedDrinks.map((item) => ({
        ...stripMenuItemId(item),
        sizes: sizeRows
          .filter((r) => r.menuItemId === item.menuItemId)
          .map(({ id, label }) => ({ id, label })),
      }));
    }

    const foodRestaurant =
      round.foodRestaurantId !== null
        ? (await selectRestaurantMenu(round.foodRestaurantId))[0]
        : null;
    const drinkRestaurant =
      round.drinkRestaurantId !== null
        ? (await selectRestaurantMenu(round.drinkRestaurantId))[0]
        : null;

    return c.json({
      label: round.label,
      deadline: round.deadline,
      status: round.status,
      ...(foodItems !== null ? { foodItems } : {}),
      ...(drinkItems !== null ? { drinkItems } : {}),
      ...(foodRestaurant ? { foodRestaurant } : {}),
      ...(drinkRestaurant ? { drinkRestaurant } : {}),
    });
  } catch (e) {
    console.error(JSON.stringify({ message: "failed to fetch public round", error: String(e) }));
    return c.json({ error: ERROR_MESSAGES.internal }, 500);
  } finally {
    await db.$client.end();
  }
});

roundsRoute.post("/:id/menu-items", async (c) => {
  const roundId = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => ({}));
  const menuItemId = Number(body.menuItemId);

  if (!Number.isInteger(roundId)) {
    return c.json({ error: ERROR_MESSAGES.roundNotFound }, 404);
  }
  if (!Number.isInteger(menuItemId)) {
    return c.json({ error: ERROR_MESSAGES.menuItemIdRequired }, 400);
  }

  const db = getDb(c);
  try {
    const [round] = await db.select().from(rounds).where(eq(rounds.id, roundId));
    if (!round) {
      return c.json({ error: ERROR_MESSAGES.roundNotFound }, 404);
    }
    if (round.status !== "draft") {
      return c.json({ error: ERROR_MESSAGES.roundEditNotDraft }, 400);
    }

    const [menuItem] = await db.select().from(menuItems).where(eq(menuItems.id, menuItemId));
    if (!menuItem) {
      return c.json({ error: ERROR_MESSAGES.menuItemNotFound }, 404);
    }
    if (
      menuItem.restaurantId !== round.foodRestaurantId &&
      menuItem.restaurantId !== round.drinkRestaurantId
    ) {
      return c.json({ error: ERROR_MESSAGES.roundMenuItemMismatch }, 400);
    }

    const [existing] = await db
      .select()
      .from(roundMenuItems)
      .where(and(eq(roundMenuItems.roundId, roundId), eq(roundMenuItems.menuItemId, menuItemId)));
    if (existing) {
      return c.json({ error: ERROR_MESSAGES.roundMenuItemAlreadyCurated }, 409);
    }

    const [row] = await db.insert(roundMenuItems).values({ roundId, menuItemId }).returning();
    return c.json(row, 201);
  } catch (e) {
    console.error(JSON.stringify({ message: "failed to add round menu item", error: String(e) }));
    return c.json({ error: ERROR_MESSAGES.internal }, 500);
  } finally {
    await db.$client.end();
  }
});

roundsRoute.get("/:id/menu-items", async (c) => {
  const roundId = Number(c.req.param("id"));
  if (!Number.isInteger(roundId)) {
    return c.json([]);
  }

  const db = getDb(c);
  try {
    const rows = await db
      .select()
      .from(roundMenuItems)
      .where(eq(roundMenuItems.roundId, roundId))
      .orderBy(roundMenuItems.id);
    return c.json(rows);
  } catch (e) {
    console.error(JSON.stringify({ message: "failed to list round menu items", error: String(e) }));
    return c.json({ error: ERROR_MESSAGES.internal }, 500);
  } finally {
    await db.$client.end();
  }
});

roundsRoute.delete("/:id/menu-items/:itemId", async (c) => {
  const roundId = Number(c.req.param("id"));
  const itemId = Number(c.req.param("itemId"));

  if (!Number.isInteger(roundId) || !Number.isInteger(itemId)) {
    return c.json({ error: ERROR_MESSAGES.roundMenuItemNotFound }, 404);
  }

  const db = getDb(c);
  try {
    const [existing] = await db
      .select()
      .from(roundMenuItems)
      .where(and(eq(roundMenuItems.id, itemId), eq(roundMenuItems.roundId, roundId)));
    if (!existing) {
      return c.json({ error: ERROR_MESSAGES.roundMenuItemNotFound }, 404);
    }

    const [round] = await db.select().from(rounds).where(eq(rounds.id, roundId));
    if (round!.status !== "draft") {
      return c.json({ error: ERROR_MESSAGES.roundEditNotDraft }, 400);
    }

    const [row] = await db.transaction(async (tx) => {
      await tx
        .update(submissions)
        .set({ foodRoundMenuItemId: null, foodNote: null })
        .where(eq(submissions.foodRoundMenuItemId, itemId));
      await tx
        .update(submissions)
        .set({ drinkRoundMenuItemId: null, drinkNote: null, drinkSizeOptionId: null })
        .where(eq(submissions.drinkRoundMenuItemId, itemId));
      return tx.delete(roundMenuItems).where(eq(roundMenuItems.id, itemId)).returning();
    });
    return c.json(row);
  } catch (e) {
    console.error(
      JSON.stringify({ message: "failed to remove round menu item", error: String(e) }),
    );
    return c.json({ error: ERROR_MESSAGES.internal }, 500);
  } finally {
    await db.$client.end();
  }
});

type SubmissionFieldsResult = Result<
  {
    foodRoundMenuItemId: number | null;
    foodNote: string | null;
    drinkRoundMenuItemId: number | null;
    drinkNote: string | null;
    drinkSizeOptionId: number | null;
  },
  400 | 404
>;

// Shared by POST (self-service submit) and PATCH (admin edit): parses and
// validates foodRoundMenuItemId/drinkRoundMenuItemId/notes against the given
// round's curated items. Callers own everything status/deadline/ownership
// related -- this only knows about field shape and restaurant ownership.
async function parseSubmissionFields(
  db: ReturnType<typeof getDb>,
  round: typeof rounds.$inferSelect,
  body: Record<string, unknown>,
): Promise<SubmissionFieldsResult> {
  const hasFood = round.foodRestaurantId !== null;
  const foodGiven =
    body.foodRoundMenuItemId !== undefined &&
    body.foodRoundMenuItemId !== null &&
    body.foodRoundMenuItemId !== "";
  if (!hasFood && foodGiven) {
    return fail(ERROR_MESSAGES.submissionNoFoodRestaurant);
  }
  let foodRoundMenuItemId: number | null = null;
  if (hasFood) {
    const parsed = Number(body.foodRoundMenuItemId);
    if (!Number.isInteger(parsed)) {
      return fail(ERROR_MESSAGES.foodRoundMenuItemIdRequired);
    }
    foodRoundMenuItemId = parsed;
  }
  const foodNote =
    foodRoundMenuItemId !== null && typeof body.foodNote === "string" && body.foodNote.trim()
      ? body.foodNote.trim()
      : null;

  let drinkRoundMenuItemId: number | null = null;
  if (
    body.drinkRoundMenuItemId !== undefined &&
    body.drinkRoundMenuItemId !== null &&
    body.drinkRoundMenuItemId !== ""
  ) {
    const parsed = Number(body.drinkRoundMenuItemId);
    if (!Number.isInteger(parsed)) {
      return fail(ERROR_MESSAGES.drinkRoundMenuItemIdInvalid);
    }
    drinkRoundMenuItemId = parsed;
  }
  // A drink-only round has nothing else to order, so the drink pick is required.
  if (!hasFood && drinkRoundMenuItemId === null) {
    return fail(ERROR_MESSAGES.drinkRoundMenuItemIdRequired);
  }
  let drinkSizeOptionId: number | null = null;
  if (
    body.drinkSizeOptionId !== undefined &&
    body.drinkSizeOptionId !== null &&
    body.drinkSizeOptionId !== ""
  ) {
    const parsed = Number(body.drinkSizeOptionId);
    if (!Number.isInteger(parsed)) {
      return fail(ERROR_MESSAGES.drinkSizeOptionInvalid);
    }
    // Only meaningful alongside a drink item; otherwise it is dropped.
    if (drinkRoundMenuItemId !== null) {
      drinkSizeOptionId = parsed;
    }
  }
  const drinkNote =
    drinkRoundMenuItemId !== null && typeof body.drinkNote === "string" && body.drinkNote.trim()
      ? body.drinkNote.trim()
      : null;

  const selectRoundMenuItem = (id: number) =>
    db
      .select({
        id: roundMenuItems.id,
        restaurantId: menuItems.restaurantId,
        menuItemId: roundMenuItems.menuItemId,
      })
      .from(roundMenuItems)
      .innerJoin(menuItems, eq(roundMenuItems.menuItemId, menuItems.id))
      .where(and(eq(roundMenuItems.id, id), eq(roundMenuItems.roundId, round.id)));

  if (foodRoundMenuItemId !== null) {
    const [foodItem] = await selectRoundMenuItem(foodRoundMenuItemId);
    if (!foodItem) {
      return fail(ERROR_MESSAGES.roundMenuItemNotFound, 404);
    }
    if (foodItem.restaurantId !== round.foodRestaurantId) {
      return fail(ERROR_MESSAGES.foodRoundMenuItemInvalid);
    }
  }

  if (drinkRoundMenuItemId !== null) {
    if (round.drinkRestaurantId === null) {
      return fail(ERROR_MESSAGES.submissionNoDrinkRestaurant);
    }
    const [drinkItem] = await selectRoundMenuItem(drinkRoundMenuItemId);
    if (!drinkItem) {
      return fail(ERROR_MESSAGES.roundMenuItemNotFound, 404);
    }
    if (drinkItem.restaurantId !== round.drinkRestaurantId) {
      return fail(ERROR_MESSAGES.drinkRoundMenuItemInvalid);
    }
    const itemSizes = await db
      .select({ sizeOptionId: menuItemSizes.sizeOptionId })
      .from(menuItemSizes)
      .where(eq(menuItemSizes.menuItemId, drinkItem.menuItemId));
    if (drinkSizeOptionId === null) {
      // An item with any sizes must be ordered in one; an item with none never asks.
      if (itemSizes.length > 0) {
        return fail(ERROR_MESSAGES.drinkSizeRequired);
      }
    } else if (!itemSizes.some((size) => size.sizeOptionId === drinkSizeOptionId)) {
      return fail(ERROR_MESSAGES.drinkSizeNotAvailable);
    }
  }

  return ok({
    foodRoundMenuItemId,
    foodNote,
    drinkRoundMenuItemId,
    drinkNote,
    drinkSizeOptionId,
  });
}

roundsRoute.post("/:id/submissions", async (c) => {
  const roundId = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => ({}));
  const employeeId = Number(body.employeeId);

  if (!Number.isInteger(roundId)) {
    return c.json({ error: ERROR_MESSAGES.roundNotFound }, 404);
  }
  if (!Number.isInteger(employeeId)) {
    return c.json({ error: ERROR_MESSAGES.employeeIdRequired }, 400);
  }

  const db = getDb(c);
  try {
    const [round] = await db.select().from(rounds).where(eq(rounds.id, roundId));
    if (!round) {
      return c.json({ error: ERROR_MESSAGES.roundNotFound }, 404);
    }
    if (round.status !== "open") {
      return c.json({ error: ERROR_MESSAGES.roundNotOpenForSubmission }, 400);
    }
    // Checked independently of `status` — closing a round is a separate admin
    // action from the deadline, so a round left open past its deadline must
    // still reject submissions.
    if (new Date() > round.deadline) {
      return c.json({ error: ERROR_MESSAGES.roundDeadlinePassed }, 400);
    }

    const [employee] = await db.select().from(employees).where(eq(employees.id, employeeId));
    if (!employee) {
      return c.json({ error: ERROR_MESSAGES.employeeNotFound }, 404);
    }

    const fields = await parseSubmissionFields(db, round, body);
    if (!fields.ok) {
      return c.json({ error: fields.error }, fields.status);
    }
    const { foodRoundMenuItemId, foodNote, drinkRoundMenuItemId, drinkNote, drinkSizeOptionId } =
      fields;

    const [existing] = await db
      .select()
      .from(submissions)
      .where(and(eq(submissions.roundId, roundId), eq(submissions.employeeId, employeeId)));

    if (existing) {
      const [row] = await db
        .update(submissions)
        .set({
          foodRoundMenuItemId,
          foodNote,
          drinkRoundMenuItemId,
          drinkNote,
          drinkSizeOptionId,
          updatedAt: new Date(),
        })
        .where(eq(submissions.id, existing.id))
        .returning();
      return c.json(row);
    }

    const [row] = await db
      .insert(submissions)
      .values({
        roundId,
        employeeId,
        foodRoundMenuItemId,
        foodNote,
        drinkRoundMenuItemId,
        drinkNote,
        drinkSizeOptionId,
      })
      .returning();
    return c.json(row, 201);
  } catch (e) {
    console.error(JSON.stringify({ message: "failed to create submission", error: String(e) }));
    return c.json({ error: ERROR_MESSAGES.internal }, 500);
  } finally {
    await db.$client.end();
  }
});

// Admin data-correction action: no round-status or deadline gate (unlike
// POST above, which is the self-service submission path) -- the round can be
// draft/open/closed and past its deadline. The target row is found by
// (id, roundId) ownership instead of (roundId, employeeId), since the admin
// is editing a specific table row, not upserting for "the current employee".
roundsRoute.patch("/:id/submissions/:submissionId", async (c) => {
  const roundId = Number(c.req.param("id"));
  const submissionId = Number(c.req.param("submissionId"));
  const body = await c.req.json().catch(() => ({}));

  if (!Number.isInteger(roundId)) {
    return c.json({ error: ERROR_MESSAGES.roundNotFound }, 404);
  }
  if (!Number.isInteger(submissionId)) {
    return c.json({ error: ERROR_MESSAGES.submissionNotFound }, 404);
  }

  const db = getDb(c);
  try {
    const [round] = await db.select().from(rounds).where(eq(rounds.id, roundId));
    if (!round) {
      return c.json({ error: ERROR_MESSAGES.roundNotFound }, 404);
    }

    const [submission] = await db
      .select()
      .from(submissions)
      .where(and(eq(submissions.id, submissionId), eq(submissions.roundId, roundId)));
    if (!submission) {
      return c.json({ error: ERROR_MESSAGES.submissionNotFound }, 404);
    }

    const fields = await parseSubmissionFields(db, round, body);
    if (!fields.ok) {
      return c.json({ error: fields.error }, fields.status);
    }
    const { foodRoundMenuItemId, foodNote, drinkRoundMenuItemId, drinkNote, drinkSizeOptionId } =
      fields;

    const [row] = await db
      .update(submissions)
      .set({
        foodRoundMenuItemId,
        foodNote,
        drinkRoundMenuItemId,
        drinkNote,
        drinkSizeOptionId,
        updatedAt: new Date(),
      })
      .where(eq(submissions.id, submissionId))
      .returning();
    return c.json(row);
  } catch (e) {
    console.error(JSON.stringify({ message: "failed to update submission", error: String(e) }));
    return c.json({ error: ERROR_MESSAGES.internal }, 500);
  } finally {
    await db.$client.end();
  }
});

roundsRoute.get("/:id/submissions", async (c) => {
  const roundId = Number(c.req.param("id"));
  if (!Number.isInteger(roundId)) {
    return c.json([]);
  }

  const employeeIdParam = c.req.query("employeeId");
  const employeeId = employeeIdParam !== undefined ? Number(employeeIdParam) : undefined;
  const filterByEmployee = employeeId !== undefined && Number.isInteger(employeeId);

  const db = getDb(c);
  try {
    // Explicit column selection (never `price`) so the client gets
    // already-resolved names and never has to re-join itself. The raw
    // *RoundMenuItemId FKs are included alongside the resolved names so the
    // admin edit dialog can pre-select the right `<option>` -- the resolved
    // names alone aren't enough to prefill a form.
    const rows = await db
      .select({
        id: submissions.id,
        employeeName: employees.fullName,
        foodName: foodMenuItemAlias.name,
        foodNote: submissions.foodNote,
        drinkName: drinkMenuItemAlias.name,
        drinkNote: submissions.drinkNote,
        foodRoundMenuItemId: submissions.foodRoundMenuItemId,
        drinkRoundMenuItemId: submissions.drinkRoundMenuItemId,
        drinkSizeOptionId: submissions.drinkSizeOptionId,
        drinkSize: drinkSizeOptionAlias.label,
        // Lets the admin table flag a sized item whose size was cleared
        // (preset reset / un-ticked size) as "Size missing".
        drinkItemHasSizes: sql<boolean>`exists (select 1 from ${menuItemSizes} where ${menuItemSizes.menuItemId} = ${drinkMenuItemAlias.id})`,
      })
      .from(submissions)
      .innerJoin(employees, eq(submissions.employeeId, employees.id))
      .leftJoin(
        foodRoundMenuItemAlias,
        eq(submissions.foodRoundMenuItemId, foodRoundMenuItemAlias.id),
      )
      .leftJoin(foodMenuItemAlias, eq(foodRoundMenuItemAlias.menuItemId, foodMenuItemAlias.id))
      .leftJoin(
        drinkRoundMenuItemAlias,
        eq(submissions.drinkRoundMenuItemId, drinkRoundMenuItemAlias.id),
      )
      .leftJoin(drinkMenuItemAlias, eq(drinkRoundMenuItemAlias.menuItemId, drinkMenuItemAlias.id))
      .leftJoin(drinkSizeOptionAlias, eq(submissions.drinkSizeOptionId, drinkSizeOptionAlias.id))
      .where(
        filterByEmployee
          ? and(eq(submissions.roundId, roundId), eq(submissions.employeeId, employeeId))
          : eq(submissions.roundId, roundId),
      )
      .orderBy(submissions.id);
    return c.json(rows);
  } catch (e) {
    console.error(
      JSON.stringify({ message: "failed to list round submissions", error: String(e) }),
    );
    return c.json({ error: ERROR_MESSAGES.internal }, 500);
  } finally {
    await db.$client.end();
  }
});
