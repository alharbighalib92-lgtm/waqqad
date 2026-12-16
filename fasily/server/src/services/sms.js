// SMS delivery for OTP codes. Providers plug in here; until one is configured in
// production, OTP requests fail with 503 instead of pretending to send.
import { AppError } from '../lib/errors.js';

export function createSmsSender({ config, log }) {
  if (config.SMS_PROVIDER === 'console') {
    return {
      name: 'console',
      async send(phone, text) {
        // Development only (refused in production by config).
        log.warn({ phone, text }, 'SMS (console provider, not sent)');
      },
    };
  }
  return {
    name: 'none',
    async send() {
      throw new AppError(503, 'sms_unavailable', 'SMS delivery is not configured');
    },
  };
}
