// Apply the saved appearance before the first paint.
(function () {
  let preference = 'system';
  try { preference = localStorage.getItem('dairytrack_theme') || 'system'; } catch {}
  if (!['light', 'dark', 'system'].includes(preference)) preference = 'system';
  const dark = preference === 'dark' ||
    (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.dataset.themePref = preference;
})();
