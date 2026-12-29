import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { as, createTestDb, IDS } from "./helpers/db.ts";

let db: PGlite;
const refresh = async () =>
  (await db.query<{ n: number }>("select public.refresh_demo_data() n")).rows[0].n;

beforeAll(async () => {
  db = await createTestDb();
});

describe("refresh_demo_data", () => {
  it("fills the coming days inside working hours, without reminders, and is idempotent", async () => {
    await db.exec("delete from bookings");
    expect(await refresh()).toBeGreaterThan(50);

    const { rows } = await db.query<{ future: number; outside: number; reminders: number; open_past: number }>(`
      select
        (select count(*)::int from bookings where starts_at > now()) future,
        (select count(*)::int from reminders) reminders,
        (select count(*)::int from bookings where status = 'confirmed' and ends_at < now()) open_past,
        (select count(*)::int from bookings b join businesses z on z.id = b.business_id
          where not exists (
            select 1 from working_hours w where w.staff_id = b.staff_id
              and w.weekday = extract(dow from b.starts_at at time zone z.timezone)
              and (b.starts_at at time zone z.timezone)::time >= w.start_time
              and (b.ends_at at time zone z.timezone)::time <= w.end_time)) outside`);
    expect(rows[0].future).toBeGreaterThan(10);
    expect(rows[0]).toMatchObject({ outside: 0, reminders: 0, open_past: 0 });

    expect(await refresh()).toBe(0);
  });

  it("cannot be called by app users", async () => {
    await as(db, { role: "authenticated", sub: IDS.ownerDonPepe }, async (q) => {
      await expect(q("select public.refresh_demo_data()")).rejects.toThrow(/permission denied/);
    });
  });
});
