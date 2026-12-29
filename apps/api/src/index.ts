import { Hono } from "hono";
import { Client } from "pg";
import type { Bindings } from "./bindings";
import { adminRoute } from "./modules/admin/controller";
import { employeesRoute } from "./modules/employees/controller";
import { sizePresetsRoute } from "./modules/size-presets/controller";
import { menuItemsRoute } from "./modules/menu-items/controller";
import { restaurantsRoute } from "./modules/restaurants/controller";
import { roundMenuItemsRoute } from "./modules/round-menu-items/controller";
import { roundsControllerRoute } from "./modules/rounds/controller";
import { roundsRoute } from "./routes/rounds";

const app = new Hono<{ Bindings: Bindings }>();

app.route("/api/admin", adminRoute);
app.route("/api/restaurants", restaurantsRoute);
app.route("/api/restaurants", menuItemsRoute);
app.route("/api/employees", employeesRoute);
// Mount the legacy rounds router before the new controller so `GET /public`
// (still in routes/rounds.ts) is not swallowed by `GET /:id`.
app.route("/api/rounds", roundsRoute);
app.route("/api/rounds", roundsControllerRoute);
app.route("/api/rounds", roundMenuItemsRoute);
app.route("/api/size-presets", sizePresetsRoute);

app.get("/api/health", async (c) => {
  const client = new Client({ connectionString: c.env.HYPERDRIVE.connectionString });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return c.json({ status: "ok", db: "ok" });
  } catch (e) {
    console.error(JSON.stringify({ message: "db health check failed", error: String(e) }));
    return c.json({ status: "ok", db: "error" }, 500);
  } finally {
    c.executionCtx.waitUntil(client.end());
  }
});

export default app;
