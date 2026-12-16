import pg from 'pg';

// int8 (bigint) columns such as orders.number come back as strings by default;
// they stay well below 2^53, so parse them as numbers.
pg.types.setTypeParser(20, (v) => Number(v));

export function createPool(config) {
  return new pg.Pool({
    connectionString: config.DATABASE_URL,
    ssl: config.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
    max: 10,
  });
}

// Runs fn inside a transaction and returns its result. Rolls back on any error.
export async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
