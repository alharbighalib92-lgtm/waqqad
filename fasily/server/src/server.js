import { loadConfig } from './config.js';
import { createPool } from './db/pool.js';
import { migrate } from './db/migrate.js';
import { buildApp } from './app.js';

const config = loadConfig();
const db = createPool(config);
await migrate(db);
const app = await buildApp({ config, db });

// Retry webhook events that failed to process (Moyasar down, deploy mid-request, ...).
const sweeper = setInterval(() => {
  app.payments.processPending().catch((err) => app.log.error({ err: err.message }, 'webhook sweep failed'));
}, 60_000);

// Hourly: approved stores / Al-Mufassal with expired documents lose access until renewed.
const expiry = setInterval(() => {
  app.verification.expireDocuments()
    .then((r) => (r.stores || r.mufassals) && app.log.warn(r, 'accounts moved to documents_required (expired documents)'))
    .catch((err) => app.log.error({ err: err.message }, 'document expiry sweep failed'));
}, 60 * 60_000);
app.verification.expireDocuments().catch((err) => app.log.error({ err: err.message }, 'document expiry sweep failed'));

const shutdown = async (signal) => {
  app.log.info({ signal }, 'shutting down');
  clearInterval(sweeper);
  clearInterval(expiry);
  await app.close();
  await db.end();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.PORT, host: config.HOST });
