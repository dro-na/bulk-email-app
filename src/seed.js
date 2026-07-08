require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');

const email = process.env.ADMIN_EMAIL || 'admin@example.com';
const password = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
const name = process.env.ADMIN_NAME || 'Admin';

const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);

if (existing) {
  console.log(`User ${email} already exists (id=${existing.id}). Nothing to do.`);
  process.exit(0);
}

const hash = bcrypt.hashSync(password, 10);
const info = db
  .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
  .run(name, email, hash);

console.log(`Created user "${name}" <${email}> (id=${info.lastInsertRowid}).`);
console.log('You can now log in with this email and the password from your .env file.');
process.exit(0);
