(function () {
  const textarea = document.getElementById('receivers');
  const counter = document.getElementById('recipient-count');
  const form = document.getElementById('send-form');
  const sendBtn = document.getElementById('send-btn');

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function countRecipients() {
    if (!textarea || !counter) return;
    const lines = textarea.value
      .split(/\r?\n|,/)
      .map((l) => l.trim())
      .filter(Boolean);
    const unique = new Set(lines.map((l) => l.toLowerCase()));
    const validCount = lines.filter((l) => EMAIL_RE.test(l)).length;
    counter.textContent = `${unique.size} recipient(s) detected — ${validCount} look valid`;
  }

  if (textarea) {
    textarea.addEventListener('input', countRecipients);
    countRecipients();
  }

  if (form) {
    form.addEventListener('submit', () => {
      if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.textContent = 'Sending…';
      }
    });
  }
})();
