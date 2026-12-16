// Writes an audit log row. Pass a transaction client to keep it atomic with the change.
export async function audit(db, { actor, action, entityType, entityId, details = {}, ip }) {
  await db.query(
    `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, details, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [actor?.id ?? null, actor?.role ?? 'system', action, entityType, entityId ?? null, details, ip ?? null],
  );
}
