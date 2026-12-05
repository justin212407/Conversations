import {
  createTableRelationsHelpers,
  extractTablesRelationalConfig,
  type ExtractTablesWithRelations,
} from "drizzle-orm"
import {
  NodePgDatabase,
  NodePgSession,
  NodePgTransaction,
} from "drizzle-orm/node-postgres"
import { PgDialect, type PgTransactionConfig } from "drizzle-orm/pg-core"
import type { Pool, PoolClient } from "pg"
import * as schema from "./schema.js"

type Tables = ExtractTablesWithRelations<typeof schema>
export type Transaction = NodePgTransaction<typeof schema, Tables>

const dialect = new PgDialect()
const tables = extractTablesRelationalConfig<Tables>(
  schema,
  createTableRelationsHelpers
)
const relationalSchema = {
  fullSchema: schema,
  schema: tables.tables,
  tableNamesMap: tables.tableNamesMap,
}

// An object also represents failures whose thrown value is undefined.
type LeaseState = { uncertain?: { failure: unknown } }

async function control(client: PoolClient, text: string, expected: string) {
  const result = await client.query(text)
  // PostgreSQL answers COMMIT with ROLLBACK when the transaction was aborted.
  if (result.command !== expected)
    throw new Error("Unexpected database transaction outcome")
}

/** Savepoints share the outer lease; only its owner can release the client. */
class OwnedTransaction extends NodePgTransaction<typeof schema, Tables> {
  constructor(
    private readonly client: PoolClient,
    private readonly lease: LeaseState,
    private readonly depth = 0
  ) {
    super(
      dialect,
      new NodePgSession(client, dialect, relationalSchema),
      relationalSchema,
      depth
    )
  }

  private async savepointControl(text: string, expected: string) {
    try {
      await control(this.client, text, expected)
    } catch (failure) {
      this.lease.uncertain ??= { failure }
      throw failure
    }
  }

  override async transaction<T>(
    run: (tx: Transaction) => Promise<T>
  ): Promise<T> {
    const name = `sp${this.depth + 1}`
    await this.savepointControl(`savepoint ${name}`, "SAVEPOINT")
    const nested = new OwnedTransaction(this.client, this.lease, this.depth + 1)
    let result: T
    try {
      result = await run(nested)
    } catch (failure) {
      try {
        await this.savepointControl(`rollback to savepoint ${name}`, "ROLLBACK")
      } catch {
        // The callback's original thrown value takes precedence over cleanup.
        this.lease.uncertain = { failure }
      }
      throw failure
    }
    await this.savepointControl(`release savepoint ${name}`, "RELEASE")
    return result
  }
}

/** Typed Drizzle queries with application ownership of the complete pool lease. */
export class ApplicationDatabase extends NodePgDatabase<typeof schema> {
  constructor(private readonly pool: Pool) {
    super(
      dialect,
      new NodePgSession(pool, dialect, relationalSchema),
      relationalSchema
    )
  }

  override async transaction<T>(
    run: (tx: Transaction) => Promise<T>,
    config?: PgTransactionConfig
  ): Promise<T> {
    const client = await this.pool.connect()
    let reusable = false
    const lease: LeaseState = {}
    try {
      const tx = new OwnedTransaction(client, lease)
      // BEGIN is inside this guard: a lost acknowledgement cannot leak the lease.
      await control(client, "begin", "BEGIN")
      // Drizzle accepts an empty configuration as the session defaults. An
      // optionless SET TRANSACTION is invalid; explicit false is still an option.
      if (
        config &&
        (config.isolationLevel ||
          config.accessMode ||
          typeof config.deferrable === "boolean")
      )
        await tx.setTransaction(config)
      let result: T
      try {
        result = await run(tx)
        if (lease.uncertain) throw lease.uncertain.failure
      } catch (failure) {
        try {
          await control(client, "rollback", "ROLLBACK")
          reusable = !lease.uncertain
        } catch {
          // Discard an open/uncertain transaction without masking its failure.
        }
        throw failure
      }
      try {
        await control(client, "commit", "COMMIT")
      } catch (failure) {
        // COMMIT may already have happened. Never retry the callback or reuse
        // this connection, even if a best-effort rollback is acknowledged.
        try {
          await control(client, "rollback", "ROLLBACK")
        } catch {
          // The commit failure remains primary.
        }
        throw failure
      }
      reusable = true
      return result
    } finally {
      client.release(!reusable)
    }
  }
}
