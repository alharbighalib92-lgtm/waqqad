import pg from 'pg';

// int8 (bigint) columns such as orders.number come back as strings by default;
// they stay well below 2^53, so parse them as numbers.
pg.types.setTypeParser(20, (v) => Number(v));
// DATE columns stay 'YYYY-MM-DD' strings (no timezone shifts).
pg.types.setTypeParser(1082, (v) => v);

export function createPool(config) {
  return new pg.Pool({
    connectionString: config.DATABASE_URL,
    ssl: config.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
    max: 10,
  });
}

// Runs fn inside a transaction and returns its result. Rolls back on any error.
// Work registered with afterCommit(client, fn) (notifications, refunds) runs only once the
// transaction has committed, and never if it rolled back.
export async function withTransaction(pool, fn) {
  const client = await pool.connect();
  const after = [];
  client.__afterCommit = after;
  let result;
  try {
    await client.query('BEGIN');
    result = await fn(client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    delete client.__afterCommit;
    client.release();
  }
  for (const run of after) {
    try { await run(); } catch (err) { console.error('after-commit task failed:', err.message); }
  }
  return result;
}

// Inside withTransaction: defer until commit. Outside a transaction: run now.
export function afterCommit(c, fn) {
  if (c && Array.isArray(c.__afterCommit)) c.__afterCommit.push(fn);
  else Promise.resolve().then(fn).catch((err) => console.error('after-commit task failed:', err.message));
}
