// Runs in each page's <head>, before the page paints, as a plain script (the Content Security Policy allows scripts from the site only).
//  - Marks the page as the phone layout (`mp-on` on <html>) when the screen is narrow, so the first paint is already the app layout. Only pages that
//    ask for it (<html data-mobile-app>) get the class; every other width and page keeps the desktop layout untouched.
//  - Colours the browser bar and the installed app's status bar with the theme's canvas colour, now and whenever the theme changes.
//  - Registers the service worker once the page has loaded.
(function () {
  var root = document.documentElement;
  if (root.hasAttribute('data-mobile-app') && window.matchMedia) {
    var query = window.matchMedia('(max-width: 760px)');
    var apply = function () {
      root.classList.toggle('mp-on', query.matches);
    };
    apply();
    if (query.addEventListener) query.addEventListener('change', apply);
    else if (query.addListener) query.addListener(apply);
  }

  function paintBar() {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    var canvas = getComputedStyle(root).getPropertyValue('--color-canvas').trim();
    if (canvas) meta.setAttribute('content', canvas);
  }
  document.addEventListener('DOMContentLoaded', paintBar);
  document.addEventListener('apccmma:themechange', paintBar);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register((root.dataset.base || '') + 'sw.js', { scope: (root.dataset.base || '') + './' }).catch(function () {});
    });
  }
})();
