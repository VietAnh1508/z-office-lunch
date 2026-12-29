import { eq } from "drizzle-orm";
import { menuItems } from "db";
import { seedMenuItem, seedRestaurant, seedSizePreset } from "db/testing";
import { describe, expect, it } from "vitest";
import { useTestDb } from "../../test/db";
import {
  deactivateActiveForRestaurant,
  findById,
  findByIdInRestaurant,
  findRestaurantById,
  findWithPreset,
  insertMany,
  insertOne,
  listByRestaurant,
  setActive,
  updateDetails,
} from "./repository";

describe("menu-items repository", () => {
  const db = useTestDb();

  it("findById returns the menu item or null", async () => {
    const r = await seedRestaurant(db, { name: "Pho 24" });
    const item = await seedMenuItem(db, { restaurantId: r!.id, name: "Pho" });
    expect(await findById(db, item!.id)).toMatchObject({ id: item!.id, name: "Pho" });
    expect(await findById(db, 999999)).toBeNull();
  });

  it("findRestaurantById returns the restaurant or null", async () => {
    const r = await seedRestaurant(db, { name: "Pho 24" });
    expect(await findRestaurantById(db, r!.id)).toMatchObject({ id: r!.id, name: "Pho 24" });
    expect(await findRestaurantById(db, 999999)).toBeNull();
  });

  it("findByIdInRestaurant matches only when the item belongs to that restaurant", async () => {
    const r1 = await seedRestaurant(db, { name: "R1" });
    const r2 = await seedRestaurant(db, { name: "R2" });
    const item = await seedMenuItem(db, { restaurantId: r1!.id, name: "Pho" });

    expect(await findByIdInRestaurant(db, r1!.id, item!.id)).toMatchObject({ id: item!.id });
    expect(await findByIdInRestaurant(db, r2!.id, item!.id)).toBeNull();
    expect(await findByIdInRestaurant(db, r1!.id, 999999)).toBeNull();
  });

  it("findWithPreset returns item id and restaurant sizePresetId, or null", async () => {
    const { preset } = await seedSizePreset(db);
    const withPreset = await seedRestaurant(db, { type: "drink", sizePresetId: preset.id });
    const withoutPreset = await seedRestaurant(db, { type: "food", name: "Food" });
    const itemA = await seedMenuItem(db, { restaurantId: withPreset!.id });
    const itemB = await seedMenuItem(db, { restaurantId: withoutPreset!.id });

    expect(await findWithPreset(db, withPreset!.id, itemA!.id)).toEqual({
      id: itemA!.id,
      presetId: preset.id,
    });
    expect(await findWithPreset(db, withoutPreset!.id, itemB!.id)).toEqual({
      id: itemB!.id,
      presetId: null,
    });
    expect(await findWithPreset(db, withoutPreset!.id, itemA!.id)).toBeNull();
  });

  it("listByRestaurant orders by name and filters activeOnly", async () => {
    const r = await seedRestaurant(db);
    await seedMenuItem(db, { restaurantId: r!.id, name: "Zebra", active: true });
    await seedMenuItem(db, { restaurantId: r!.id, name: "Alpha", active: false });
    await seedMenuItem(db, { restaurantId: r!.id, name: "Mango", active: true });

    const all = await listByRestaurant(db, r!.id, false);
    expect(all.map((i) => i.name)).toEqual(["Alpha", "Mango", "Zebra"]);

    const active = await listByRestaurant(db, r!.id, true);
    expect(active.map((i) => i.name)).toEqual(["Mango", "Zebra"]);
  });

  it("insertOne and insertMany create active rows", async () => {
    const r = await seedRestaurant(db);
    const one = await db.transaction((tx) => insertOne(tx, r!.id, "Banh Mi", "25000"));
    expect(one).toMatchObject({
      restaurantId: r!.id,
      name: "Banh Mi",
      price: "25000",
      active: true,
    });

    expect(await db.transaction((tx) => insertMany(tx, r!.id, []))).toEqual([]);
    const many = await db.transaction((tx) =>
      insertMany(tx, r!.id, [
        { name: "Pho", price: "45000" },
        { name: "Tra Da", price: null },
      ]),
    );
    expect(many).toHaveLength(2);
    expect(many.map((i) => i.name)).toEqual(["Pho", "Tra Da"]);
  });

  it("deactivateActiveForRestaurant only affects active items in that restaurant", async () => {
    const r1 = await seedRestaurant(db, { name: "R1" });
    const r2 = await seedRestaurant(db, { name: "R2" });
    const a = await seedMenuItem(db, { restaurantId: r1!.id, name: "A", active: true });
    const b = await seedMenuItem(db, { restaurantId: r2!.id, name: "B", active: true });

    await db.transaction((tx) => deactivateActiveForRestaurant(tx, r1!.id));

    const [rowA] = await db.select().from(menuItems).where(eq(menuItems.id, a!.id));
    const [rowB] = await db.select().from(menuItems).where(eq(menuItems.id, b!.id));
    expect(rowA!.active).toBe(false);
    expect(rowB!.active).toBe(true);
  });

  it("setActive and updateDetails update only the targeted fields", async () => {
    const r = await seedRestaurant(db);
    const item = await seedMenuItem(db, {
      restaurantId: r!.id,
      name: "Old",
      price: "10",
      active: true,
    });

    const toggled = await setActive(db, item!.id, false);
    expect(toggled.active).toBe(false);

    const updated = await updateDetails(db, item!.id, "New", null);
    expect(updated).toMatchObject({ id: item!.id, name: "New", price: null, active: false });
  });
});
