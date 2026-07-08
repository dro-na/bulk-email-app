const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { parseRecipientList } = require('../services/validator');
const emailService = require('../services/emailService');

const router = express.Router();

const MAX_CAMPAIGNS_PER_HOUR = parseInt(process.env.MAX_CAMPAIGNS_PER_HOUR || '5', 10);
const MAX_RECIPIENTS_PER_CAMPAIGN = parseInt(process.env.MAX_RECIPIENTS_PER_CAMPAIGN || '2000', 10);

// Blunt request-level throttle: stops someone from hammering the endpoint,
// independent of the per-user hourly campaign quota checked below.
const sendMailLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many requests. Please slow down and try again shortly.',
});

router.get('/send-mail', requireAuth, (req, res) => {
  res.render('send-mail', {
    error: null,
    values: { subject: '', senderName: req.session.senderName || '', senderEmail: '', receivers: '', message: '' },
    verifiedSenders: emailService.getVerifiedSenders(),
  });
});

router.post('/send-mail', requireAuth, sendMailLimiter, async (req, res) => {
  const { subject, senderName, senderEmail, receivers, message } = req.body;
  const values = { subject, senderName, senderEmail, receivers, message };
  const verifiedSenders = emailService.getVerifiedSenders();

  const fail = (error) => res.status(400).render('send-mail', { error, values, verifiedSenders });

  if (!subject || !senderName || !senderEmail || !receivers || !message) {
    return fail('All fields are required.');
  }

  if (!emailService.isVerifiedSender(senderEmail)) {
    return fail(
      `"${senderEmail}" is not a verified sender. Verified senders: ${verifiedSenders.join(', ') || '(none configured)'}`
    );
  }

  // Per-user hourly campaign quota, to keep the app from being used to blast mail.
  const recentCampaignCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM email_campaigns
       WHERE user_id = ? AND created_at >= datetime('now', '-1 hour')`
    )
    .get(req.session.userId).c;

  if (recentCampaignCount >= MAX_CAMPAIGNS_PER_HOUR) {
    return fail(`Rate limit reached: you can send at most ${MAX_CAMPAIGNS_PER_HOUR} campaigns per hour.`);
  }

  const { valid, invalid } = parseRecipientList(receivers);

  if (valid.length === 0) {
    return fail('No valid recipient email addresses were found.');
  }

  if (valid.length > MAX_RECIPIENTS_PER_CAMPAIGN) {
    return fail(`Too many recipients: ${valid.length}. The limit per campaign is ${MAX_RECIPIENTS_PER_CAMPAIGN}.`);
  }

  // Create the campaign + recipient rows up front so everything is tracked,
  // even addresses that fail validation.
  const insertCampaign = db.prepare(
    `INSERT INTO email_campaigns (user_id, subject, sender_name, sender_email, message, status, total_recipients)
     VALUES (?, ?, ?, ?, ?, 'sending', ?)`
  );
  const campaignInfo = insertCampaign.run(
    req.session.userId,
    subject,
    senderName,
    senderEmail,
    message,
    valid.length + invalid.length
  );
  const campaignId = campaignInfo.lastInsertRowid;

  const insertRecipient = db.prepare(
    `INSERT INTO email_recipients (campaign_id, email, status, error_message) VALUES (?, ?, ?, ?)`
  );
  const insertLog = db.prepare(
    `INSERT INTO send_logs (campaign_id, recipient_id, event, detail) VALUES (?, ?, ?, ?)`
  );

  const pendingRecipients = [];
  const txn = db.transaction(() => {
    for (const email of valid) {
      const info = insertRecipient.run(campaignId, email, 'pending', null);
      pendingRecipients.push({ id: info.lastInsertRowid, email });
    }
    for (const badEmail of invalid) {
      const info = insertRecipient.run(campaignId, badEmail, 'failed', 'Invalid email format');
      insertLog.run(campaignId, info.lastInsertRowid, 'failed', 'Invalid email format');
    }
    if (invalid.length > 0) {
      db.prepare('UPDATE email_campaigns SET failed_count = failed_count + ? WHERE id = ?').run(
        invalid.length,
        campaignId
      );
    }
    insertLog.run(campaignId, null, 'campaign_started', `${pendingRecipients.length} recipient(s) queued`);
  });
  txn();

  req.session.senderName = senderName;

  // Redirect immediately; sending continues in the background and the
  // history detail page polls for live status.
  res.redirect(`/history/${campaignId}`);

  // Fire-and-forget background send. Errors are caught per-recipient inside sendBulk.
  runCampaign({ campaignId, subject, senderName, senderEmail, message, pendingRecipients }).catch((err) => {
    console.error(`[campaign ${campaignId}] unexpected error:`, err);
    db.prepare(`UPDATE email_campaigns SET status = 'failed', completed_at = datetime('now') WHERE id = ?`).run(
      campaignId
    );
  });
});

async function runCampaign({ campaignId, subject, senderName, senderEmail, message, pendingRecipients }) {
  const isUnsubscribed = (email) => {
    const row = db.prepare('SELECT 1 FROM unsubscribes WHERE email = ?').get(email);
    return !!row;
  };

  const updateRecipient = db.prepare(
    `UPDATE email_recipients SET status = ?, error_message = ?, sent_at = datetime('now') WHERE id = ?`
  );
  const insertLog = db.prepare(
    `INSERT INTO send_logs (campaign_id, recipient_id, event, detail) VALUES (?, ?, ?, ?)`
  );
  const bumpCounter = (column) =>
    db.prepare(`UPDATE email_campaigns SET ${column} = ${column} + 1 WHERE id = ?`).run(campaignId);

  await emailService.sendBulk({
    recipients: pendingRecipients,
    subject,
    message,
    senderName,
    senderEmail,
    campaignId,
    isUnsubscribed,
    onResult: async (recipient, result) => {
      if (result.ok) {
        updateRecipient.run('sent', null, recipient.id);
        insertLog.run(campaignId, recipient.id, 'sent', null);
        bumpCounter('sent_count');
      } else if (result.skipped) {
        updateRecipient.run('skipped', result.error, recipient.id);
        insertLog.run(campaignId, recipient.id, 'skipped', result.error);
        bumpCounter('skipped_count');
      } else {
        updateRecipient.run('failed', result.error, recipient.id);
        insertLog.run(campaignId, recipient.id, 'failed', result.error);
        bumpCounter('failed_count');
      }
    },
  });

  db.prepare(`UPDATE email_campaigns SET status = 'completed', completed_at = datetime('now') WHERE id = ?`).run(
    campaignId
  );
  insertLog.run(campaignId, null, 'campaign_completed', null);
}

module.exports = router;
