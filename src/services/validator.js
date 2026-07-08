// Simple, dependency-free RFC-5322-ish email validation.
// Good enough to catch pasted junk without rejecting valid real-world addresses.
const EMAIL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length === 0 || trimmed.length > 254) return false;
  return EMAIL_RE.test(trimmed);
}

/**
 * Parse a textarea blob of "one email per line" into a clean, deduplicated list.
 * Returns { valid: string[], invalid: string[] }
 */
function parseRecipientList(raw) {
  const lines = (raw || '')
    .split(/\r?\n|,/) // allow newline or comma separated, in case of paste from CSV
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const seen = new Set();
  const valid = [];
  const invalid = [];

  for (const line of lines) {
    const email = line.toLowerCase();
    if (!isValidEmail(email)) {
      invalid.push(line);
      continue;
    }
    if (seen.has(email)) continue; // silently dedupe
    seen.add(email);
    valid.push(email);
  }

  return { valid, invalid };
}

module.exports = { isValidEmail, parseRecipientList };
