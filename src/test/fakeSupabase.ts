/* eslint-disable @typescript-eslint/no-explicit-any */
// A small in-memory stand-in for the Supabase client, for tests that need saves to behave like the real
// database: rows are stored, filters are applied, and the unique rules of company_microsites (one address
// across everyone, one page per company name for each entrepreneur) are enforced with the same error code
// and constraint names Postgres reports. Row level security is NOT emulated: put in a table only the rows
// the signed-in (or signed-out) viewer would be allowed to see.
//
// Use it from a vi.mock factory:
//   const fake = vi.hoisted(() => ({ db: null as any }));
//   vi.mock("@/integrations/supabase/client", async () => {
//     const { createFakeSupabase } = await import("./fakeSupabase");
//     fake.db = createFakeSupabase();
//     return { supabase: fake.db.client };
//   });

type Row = Record<string, any>;
type Filter = ["eq" | "in", string, any];
export type FakeCall = { table: string; kind: "select" | "insert" | "update" | "upsert" | "delete"; columns?: string; payload?: any; filters: Filter[] };

const key = (name: unknown) => String(name ?? "").trim().toLowerCase();

export const createFakeSupabase = () => {
  const tables: Record<string, Row[]> = {};
  const calls: FakeCall[] = [];
  // Addresses that belong to other entrepreneurs' company pages (not readable, but still taken).
  const takenSlugs = new Set<string>();
  // Errors to return from the next write on a table, for failure tests.
  const failNext: Record<string, { code?: string; message: string } | undefined> = {};
  let nextId = 1;

  const rowsOf = (table: string) => (tables[table] ??= []);

  const uniqueProblem = (table: string, row: Row, self: Row | null) => {
    if (table !== "company_microsites") return null;
    const others = rowsOf(table).filter(r => r !== self);
    if (takenSlugs.has(row.slug) || others.some(r => r.slug === row.slug)) {
      return { code: "23505", message: 'duplicate key value violates unique constraint "company_microsite_slug_unique"' };
    }
    if (others.some(r => r.user_id === row.user_id && key(r.company_name) === key(row.company_name))) {
      return { code: "23505", message: 'duplicate key value violates unique constraint "company_microsites_owner_name"' };
    }
    return null;
  };

  const query = (table: string, kind: FakeCall["kind"], payload?: any, columns?: string): any => {
    const call: FakeCall = { table, kind, payload, columns, filters: [] };
    calls.push(call);
    let single = false;
    const matches = (row: Row) => call.filters.every(([op, col, value]) => (op === "eq" ? row[col] === value : (value as any[]).includes(row[col])));

    const execute = () => {
      const failure = kind !== "select" ? failNext[table] : undefined;
      if (failure) { failNext[table] = undefined; return { data: null, error: failure }; }
      const rows = rowsOf(table);
      if (kind === "select") {
        const found = rows.filter(matches).map(r => ({ ...r }));
        return { data: single ? found[0] ?? null : found, error: null };
      }
      if (kind === "insert") {
        const row = { id: `${table}-${nextId++}`, ...payload };
        const problem = uniqueProblem(table, row, null);
        if (problem) return { data: null, error: problem };
        rows.push(row);
        return { data: single ? { ...row } : [{ ...row }], error: null };
      }
      if (kind === "update") {
        const targets = rows.filter(matches);
        for (const target of targets) {
          const problem = uniqueProblem(table, { ...target, ...payload }, target);
          if (problem) return { data: null, error: problem };
        }
        targets.forEach(t => Object.assign(t, payload));
        if (single && targets.length !== 1) return { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } };
        return { data: single ? { ...targets[0] } : targets.map(t => ({ ...t })), error: null };
      }
      if (kind === "delete") {
        tables[table] = rows.filter(r => !matches(r));
        return { data: null, error: null };
      }
      // upsert: replace by primary key column guess (id, user_id or idea_id), else insert
      const pk = ["id", "idea_id", "user_id"].find(k => payload?.[k] !== undefined);
      const existing = pk ? rows.find(r => r[pk] === payload[pk]) : undefined;
      if (existing) Object.assign(existing, payload); else rows.push({ ...payload });
      return { data: null, error: null };
    };

    const q: any = {
      eq: (col: string, value: any) => { call.filters.push(["eq", col, value]); return q; },
      in: (col: string, values: any[]) => { call.filters.push(["in", col, values]); return q; },
      order: () => q,
      limit: () => q,
      select: () => q,
      maybeSingle: () => { single = true; return q; },
      single: () => { single = true; return q; },
      then: (resolve: any, reject: any) => Promise.resolve().then(execute).then(resolve, reject),
    };
    return q;
  };

  const channel: any = { on: () => channel, subscribe: () => channel };
  const client = {
    from: (table: string) => ({
      select: (columns = "*") => query(table, "select", undefined, columns),
      insert: (payload: any) => query(table, "insert", payload),
      update: (payload: any) => query(table, "update", payload),
      upsert: (payload: any) => query(table, "upsert", payload),
      delete: () => query(table, "delete"),
    }),
    rpc: () => Promise.resolve({ data: null, error: null }),
    channel: () => channel,
    removeChannel: () => {},
    storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
  };

  const reset = () => {
    for (const t of Object.keys(tables)) delete tables[t];
    calls.length = 0;
    takenSlugs.clear();
    for (const t of Object.keys(failNext)) delete failNext[t];
    nextId = 1;
  };

  return { client, tables, calls, takenSlugs, failNext, rowsOf, reset };
};

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;
