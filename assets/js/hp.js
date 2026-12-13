document.addEventListener('DOMContentLoaded', () => {
  async function handleLogout() {
    try {
      await fetch('/api/auth?action=logout', {
        method: 'POST',
        credentials: 'same-origin'
      });
    } catch (e) {}
    try {
      localStorage.removeItem('vicecityhub_user');
    } catch (e) {}
    window.location.href = '/login';
  }

  const topBtn = document.getElementById('hp-logout-top');
  const mainBtn = document.getElementById('hp-logout-main');
  if (topBtn) topBtn.addEventListener('click', handleLogout);
  if (mainBtn) mainBtn.addEventListener('click', handleLogout);
});
