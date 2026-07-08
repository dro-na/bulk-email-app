const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/dashboard', requireAuth, (req, res) => {
  const userId = req.session.userId;

  const totals = db
    .prepare(
      `SELECT
         COUNT(*) AS campaign_count,
         COALESCE(SUM(sent_count), 0) AS total_sent,
         COALESCE(SUM(failed_count), 0) AS total_failed,
         COALESCE(SUM(skipped_count), 0) AS total_skipped
       FROM email_campaigns WHERE user_id = ?`
    )
    .get(userId);

  const recentCampaigns = db
    .prepare(
      `SELECT id, subject, sender_email, status, total_recipients, sent_count, failed_count, skipped_count, created_at
       FROM email_campaigns WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`
    )
    .all(userId);

  res.render('dashboard', { totals, recentCampaigns });
});

module.exports = router;
