// Applies the saved theme before the first paint so the page never flashes the wrong colours.
// Light is the default for new players. Kept as a same-origin file because the CSP blocks inline scripts.
(function () {
  var t = 'light';
  try {
    if (localStorage.getItem('cz.theme') === 'dark') t = 'dark';
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', t);
})();
