// Email over SMTP (verification links). Without SMTP_URL, sending fails with 503.
import nodemailer from 'nodemailer';
import { AppError } from '../lib/errors.js';

export function createMailer({ config }) {
  if (!config.SMTP_URL) {
    return { async send() { throw new AppError(503, 'email_unavailable', 'Email delivery is not configured'); } };
  }
  const transport = nodemailer.createTransport(config.SMTP_URL);
  return {
    async send({ to, subject, text, html }) {
      await transport.sendMail({ from: config.EMAIL_FROM, to, subject, text, html });
    },
  };
}
