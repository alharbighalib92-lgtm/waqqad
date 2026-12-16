// Creates the owner (super admin) account. Run on the server, once:
//   node scripts/create-super-admin.js 05XXXXXXXX "Full Name"
// The owner then signs in with OTP on that phone. Super admin accounts cannot be created
// through the API; admin staff are created by the super admin with chosen permissions.
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { normalizeSaudiMobile } from '../src/lib/secure.js';

const [phoneArg, ...nameParts] = process.argv.slice(2);
const phone = normalizeSaudiMobile(phoneArg);
const fullName = nameParts.join(' ').trim();
if (!phone || fullName.split(/\s+/).length < 2) {
  console.error('Usage: node scripts/create-super-admin.js 05XXXXXXXX "Full Name"');
  process.exit(1);
}
const config = loadConfig();
const db = createPool(config);
try {
  await migrate(db);
  const existing = (await db.query('SELECT id, role FROM users WHERE phone = $1', [phone])).rows[0];
  if (existing && existing.role !== 'super_admin') {
    console.error(`This phone already belongs to a ${existing.role} account. Use a different number.`);
    process.exitCode = 1;
  } else if (existing) {
    console.log(`Super admin already exists: ${existing.id}`);
  } else {
    const { rows } = await db.query(`INSERT INTO users (role, full_name, phone) VALUES ('super_admin', $1, $2) RETURNING id`, [fullName, phone]);
    await db.query(
      `INSERT INTO audit_logs (actor_role, action, entity_type, entity_id, details) VALUES ('system', 'super_admin.created', 'user', $1, $2)`,
      [rows[0].id, { via: 'scripts/create-super-admin.js' }],
    );
    console.log(`Super admin created: ${rows[0].id}. Sign in with OTP on ${phone}.`);
  }
} finally {
  await db.end();
}
