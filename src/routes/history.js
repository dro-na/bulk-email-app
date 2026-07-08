const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/history', requireAuth, (req, res) => {
  const campaigns = db
    .prepare(
      `SELECT id, subject, sender_email, status, total_recipients, sent_count, failed_count, skipped_count, created_at
       FROM email_campaigns WHERE user_id = ? ORDER BY created_at DESC`
    )
    .all(req.session.userId);

  res.render('history', { campaigns });
});

function loadCampaign(req, res, next) {
  const campaign = db
    .prepare('SELECT * FROM email_campaigns WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.session.userId);
  if (!campaign) return res.status(404).send('Campaign not found.');
  req.campaign = campaign;
  next();
}

router.get('/history/:id', requireAuth, loadCampaign, (req, res) => {
  const recipients = db
    .prepare('SELECT id, email, status, error_message, sent_at FROM email_recipients WHERE campaign_id = ? ORDER BY id')
    .all(req.campaign.id);

  res.render('history-detail', { campaign: req.campaign, recipients });
});

// Lightweight JSON endpoint the detail page polls while a campaign is still sending.
router.get('/history/:id/status.json', requireAuth, loadCampaign, (req, res) => {
  const campaign = db.prepare('SELECT * FROM email_campaigns WHERE id = ?').get(req.campaign.id);
  const recipients = db
    .prepare('SELECT id, email, status, error_message, sent_at FROM email_recipients WHERE campaign_id = ? ORDER BY id')
    .all(req.campaign.id);
  res.json({ campaign, recipients });
});

module.exports = router;
