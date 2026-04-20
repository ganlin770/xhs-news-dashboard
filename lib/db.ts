import postgres from "postgres";

let _sql: ReturnType<typeof postgres> | null = null;

export function getSql() {
  if (_sql) return _sql;
  const url =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_URL_NON_POOLING;
  if (!url) throw new Error("DATABASE_URL / POSTGRES_URL not set");
  _sql = postgres(url, {
    ssl: url.includes("sslmode=disable") ? false : "require",
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  return _sql;
}

export function hasDb(): boolean {
  return Boolean(
    process.env.DATABASE_URL ||
      process.env.POSTGRES_URL ||
      process.env.POSTGRES_URL_NON_POOLING
  );
}

export async function pingDb(): Promise<boolean> {
  if (!hasDb()) return false;
  try {
    const sql = getSql();
    await sql`select 1`;
    return true;
  } catch {
    return false;
  }
}
