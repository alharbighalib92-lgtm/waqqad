import type { PoolClient } from "pg";
import { pool } from "@/db/client";

export type AuditInput = {
  actorUserId: string | null;
  action: string;
  entity: string;
  entityId?: string;
  meta?: Record<string, unknown>;
};

/** Appends one row to the append-only audit log. Pass a transaction client to keep it atomic. */
export async function audit(input: AuditInput, client: Pick<PoolClient, "query"> = pool) {
  await client.query(
    "insert into audit_logs (actor_user_id, action, entity, entity_id, meta) values ($1, $2, $3, $4, $5)",
    [input.actorUserId, input.action, input.entity, input.entityId ?? null, input.meta ? JSON.stringify(input.meta) : null],
  );
}
