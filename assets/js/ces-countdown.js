document.addEventListener('DOMContentLoaded', () => {
  const el = document.getElementById('ces-countdown-value');
  if (!el) return;
  const targetMs = Date.parse('2027-01-07T18:00:00Z');
  function tick() {
    const diff = targetMs - Date.now();
    if (diff <= 0) {
      el.textContent = 'Keynote Day (Jan 7) - Check Recap Below';
      return;
    }
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    el.textContent = d + 'd ' + h + 'h ' + m + 'm until keynote';
  }
  tick();
  setInterval(tick, 60000);
});
