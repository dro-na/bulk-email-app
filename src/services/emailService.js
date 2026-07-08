const sgMail = require('@sendgrid/mail');
const crypto = require('crypto');

const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY || '';
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const BATCH_SIZE = parseInt(process.env.BATCH_SIZE || '20', 10);
const BATCH_DELAY_MS = parseInt(process.env.BATCH_DELAY_MS || '2000', 10);

const providerConfigured = SENDGRID_API_KEY && SENDGRID_API_KEY.startsWith('SG.');
if (providerConfigured) {
  sgMail.setApiKey(SENDGRID_API_KEY);
} else {
  console.warn(
    '[emailService] SENDGRID_API_KEY is not set (or looks like a placeholder). ' +
      'Sends will fail until a real SendGrid API key is configured in .env.'
  );
}

function getVerifiedSenders() {
  return (process.env.VERIFIED_SENDER_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isVerifiedSender(email) {
  return getVerifiedSenders().includes(String(email).trim().toLowerCase());
}

function generateUnsubscribeToken(campaignId, email) {
  const secret = process.env.SESSION_SECRET || 'dev-secret';
  return crypto
    .createHmac('sha256', secret)
    .update(`${campaignId}:${email}`)
    .digest('hex')
    .slice(0, 32);
}

function unsubscribeUrl(campaignId, email) {
  const token = generateUnsubscribeToken(campaignId, email);
  const params = new URLSearchParams({ campaign: campaignId, email, token });
  return `${BASE_URL}/unsubscribe?${params.toString()}`;
}

function buildHtmlBody(message, campaignId, email) {
  const escaped = String(message)
    .split('\n')
    .map((line) => line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
    .join('<br>');
  const unsubLink = unsubscribeUrl(campaignId, email);
  return `
    <div style="font-family: -apple-system, Arial, sans-serif; font-size: 15px; color: #1a1a1a; line-height: 1.6;">
      ${escaped}
      <hr style="margin-top: 32px; border: none; border-top: 1px solid #e2e2e2;">
      <p style="font-size: 12px; color: #8a8a8a; margin-top: 12px;">
        You are receiving this email because you're on our mailing list.
        <a href="${unsubLink}" style="color: #8a8a8a;">Unsubscribe</a>
      </p>
    </div>`;
}

/**
 * Send one email via SendGrid. Returns { ok: true } or { ok: false, error }.
 */
async function sendOne({ to, subject, message, senderName, senderEmail, campaignId }) {
  if (!providerConfigured) {
    return { ok: false, error: 'Email provider not configured (missing SENDGRID_API_KEY).' };
  }
  const token = generateUnsubscribeToken(campaignId, to);
  const msg = {
    to,
    from: { email: senderEmail, name: senderName },
    subject,
    text: `${message}\n\nUnsubscribe: ${unsubscribeUrl(campaignId, to)}`,
    html: buildHtmlBody(message, campaignId, to),
    headers: {
      'List-Unsubscribe': `<${unsubscribeUrl(campaignId, to)}>`,
    },
    customArgs: { campaignId: String(campaignId), unsubToken: token },
  };
  try {
    await sgMail.send(msg);
    return { ok: true };
  } catch (err) {
    const providerMessage =
      err?.response?.body?.errors?.map((e) => e.message).join('; ') || err.message || 'Unknown error';
    return { ok: false, error: providerMessage };
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Send to many recipients in rate-limited batches.
 * `onResult(recipient, result)` is called after each send so the caller can persist status.
 * `isUnsubscribed(email)` lets the caller skip suppressed addresses.
 */
async function sendBulk({ recipients, subject, message, senderName, senderEmail, campaignId, onResult, isUnsubscribed }) {
  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    const batch = recipients.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (recipient) => {
        if (isUnsubscribed && isUnsubscribed(recipient.email)) {
          await onResult(recipient, { ok: false, skipped: true, error: 'Recipient has unsubscribed' });
          return;
        }
        const result = await sendOne({
          to: recipient.email,
          subject,
          message,
          senderName,
          senderEmail,
          campaignId,
        });
        await onResult(recipient, result);
      })
    );
    const isLastBatch = i + BATCH_SIZE >= recipients.length;
    if (!isLastBatch) {
      await sleep(BATCH_DELAY_MS);
    }
  }
}

module.exports = {
  isVerifiedSender,
  getVerifiedSenders,
  sendBulk,
  sendOne,
  generateUnsubscribeToken,
  providerConfigured,
};
