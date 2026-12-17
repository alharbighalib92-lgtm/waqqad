import { pool } from "@/db/client";
import { config } from "./config";

export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
}

/** Development/staging/test only. Records the message so testers can read the code. */
class DevOutboxSmsProvider implements SmsProvider {
  async sendOtp(phone: string, code: string) {
    const body = `رمز التحقق في فصلي: ${code}`;
    await pool.query("insert into dev_sms_outbox (phone, body, code) values ($1, $2, $3)", [phone, body, code]);
    if (config().appEnv === "development") console.log(`[dev-sms] ${phone}: ${body}`);
  }
}

export function getSmsProvider(): SmsProvider {
  if (config().appEnv === "production") {
    // A licensed Saudi SMS gateway with a registered sender name must be integrated here (spec §12.3).
    throw new Error("No SMS provider configured for production; refusing to send OTP");
  }
  return new DevOutboxSmsProvider();
}

/** Non-production helper: last code "sent" to a phone. Always null in production. */
export async function latestDevCode(phone: string): Promise<string | null> {
  if (config().appEnv === "production") return null;
  const r = await pool.query("select code from dev_sms_outbox where phone = $1 order by id desc limit 1", [phone]);
  return r.rows[0]?.code ?? null;
}
