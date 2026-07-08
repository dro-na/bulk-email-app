const express = require('express');
const db = require('../db');
const emailService = require('../services/emailService');

const router = express.Router();

router.get('/unsubscribe', (req, res) => {
  const { campaign, email, token } = req.query;

  if (!campaign || !email || !token) {
    return res.status(400).render('unsubscribe', { success: false, message: 'This unsubscribe link is incomplete.' });
  }

  const expectedToken = emailService.generateUnsubscribeToken(campaign, email);
  if (token !== expectedToken) {
    return res.status(400).render('unsubscribe', { success: false, message: 'This unsubscribe link is invalid.' });
  }

  db.prepare(
    `INSERT INTO unsubscribes (email, campaign_id) VALUES (?, ?)
     ON CONFLICT(email) DO NOTHING`
  ).run(String(email).toLowerCase(), campaign);

  res.render('unsubscribe', {
    success: true,
    message: `${email} has been unsubscribed and will not receive future emails from us.`,
  });
});

module.exports = router;
