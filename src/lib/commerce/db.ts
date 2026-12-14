import "server-only"
import { Pool, PoolClient, QueryResultRow } from "pg"

type Database = Pick<Pool | PoolClient, "query">

let pool: Pool | undefined

export function database(): Database {
  if (pool) return pool

  const connectionString = process.env.STALUX_DATABASE_URL
  if (!connectionString) throw new Error("STALUX_DATABASE_URL is required")

  const encodedCa = process.env.STALUX_DATABASE_CA_BASE64
  if (encodedCa) {
    const { searchParams } = new URL(connectionString)
    if (
      ["ssl", "sslmode", "sslrootcert", "sslcert", "sslkey"].some((name) =>
        searchParams.has(name)
      )
    ) {
      throw new Error(
        "Remove SSL options from STALUX_DATABASE_URL when using STALUX_DATABASE_CA_BASE64"
      )
    }
  }

  pool = new Pool({
    connectionString,
    ssl: encodedCa
      ? {
          ca: Buffer.from(encodedCa, "base64").toString("utf8"),
          rejectUnauthorized: true,
        }
      : undefined,
    max: 3,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
  })
  return pool
}

export async function rows<T extends QueryResultRow>(
  sql: string,
  parameters: unknown[] = [],
  connection: Database = database()
): Promise<T[]> {
  return (await connection.query<T>(sql, parameters)).rows
}

export async function one<T extends QueryResultRow>(
  sql: string,
  parameters: unknown[] = [],
  connection: Database = database()
): Promise<T | undefined> {
  return (await rows<T>(sql, parameters, connection))[0]
}

export async function transaction<T>(
  work: (connection: PoolClient) => Promise<T>
) {
  database()
  const client = await pool!.connect()
  try {
    await client.query("begin")
    const result = await work(client)
    await client.query("commit")
    return result
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

export class CommerceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

export function requireRecord<T>(record: T | undefined, label: string): T {
  if (!record) throw new CommerceError(`${label} is unavailable`, 404)
  return record
}

export type Connection = Database
