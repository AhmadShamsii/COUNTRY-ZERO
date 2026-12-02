// Applies the saved theme before the first paint so the page never flashes the wrong colours.
// Light is the default for new players. Kept as a same-origin file because the CSP blocks inline scripts.
(function () {
  var t = 'light';
  try {
    if (localStorage.getItem('cz.theme') === 'dark') t = 'dark';
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', t);
})();

// Self-heal for a poisoned cache. During a deploy a browser can receive the SPA's index.html
// for a /assets/*.js file that is not live yet; /assets/* is cached as immutable, so that page
// stays blank on every visit. When an app script or chunk fails to load, refetch it past the
// HTTP cache once (which replaces the bad copy) and reload. A timestamp allows at most one try a minute, so it can never loop.
(function () {
  function heal(src) {
    try {
      if (Date.now() - Number(sessionStorage.getItem('cz.healed') || 0) < 60000) return;
      sessionStorage.setItem('cz.healed', String(Date.now()));
    } catch (e) {
      return;
    }
    var urls = [src];
    var els = document.querySelectorAll('script[src^="/assets/"],link[rel="modulepreload"],link[rel="stylesheet"][href^="/assets/"]');
    for (var i = 0; i < els.length; i++) urls.push(els[i].getAttribute('src') || els[i].getAttribute('href'));
    Promise.all(
      urls.map(function (u) {
        return u ? fetch(u, { cache: 'reload' }).catch(function () {}) : null;
      }),
    ).then(function () {
      location.reload();
    });
  }
  window.addEventListener(
    'error',
    function (e) {
      var el = e.target;
      var src = el && (el.src || el.href);
      if (src && src.indexOf(location.origin + '/assets/') === 0) heal(src);
    },
    true,
  );
  // Vite fires this when a lazy route chunk fails to load.
  window.addEventListener('vite:preloadError', function (e) {
    e.preventDefault();
    heal('');
  });
})();
