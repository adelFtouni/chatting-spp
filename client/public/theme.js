// Runs before the page is drawn, so a dark page never flashes white.
// The settings are written by src/stores/preferences.ts.
(function () {
  var theme = 'system';
  try {
    theme = JSON.parse(localStorage.getItem('preferences')).state.theme;
  } catch {
    // No settings saved yet.
  }
  var systemDark = matchMedia('(prefers-color-scheme: dark)').matches;
  if (theme === 'dark' || (theme !== 'light' && systemDark)) {
    document.documentElement.classList.add('dark');
  }
})();
