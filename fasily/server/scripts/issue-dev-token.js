// DEVELOPMENT ONLY: prints an access token for an existing user id so you can call the
// API locally before the auth (OTP) service is connected. Refuses to run in production.
//   node scripts/issue-dev-token.js <user-uuid>
import { createSigner } from 'fast-jwt';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to issue tokens in production. Tokens come from the auth service.');
  process.exit(1);
}
const [userId] = process.argv.slice(2);
if (!userId || !process.env.JWT_SECRET) {
  console.error('Usage: JWT_SECRET=... node scripts/issue-dev-token.js <user-uuid>');
  process.exit(1);
}
const sign = createSigner({
  key: process.env.JWT_SECRET,
  iss: process.env.JWT_ISSUER || 'fasily-auth',
  aud: process.env.JWT_AUDIENCE || 'fasily-api',
  expiresIn: 60 * 60 * 1000,
});
console.log(sign({ sub: userId }));
