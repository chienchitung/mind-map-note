// For privacy.html and terms.html: shows one language and the right colours,
// using the choice made in the app, or else the device's own settings.
// The link at the top switches language through the address (#lang=en).
(function () {
  var root = document.documentElement;
  var saved = function (key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  };
  var theme = saved('theme');
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;

  var show = function () {
    var picked = /^#lang=(zh|en)$/.exec(location.hash);
    var choice = picked ? picked[1] : saved('mind-map-language');
    var lang = choice === 'zh' || choice === 'en' ? choice : /^zh\b/i.test(navigator.language) ? 'zh' : 'en';
    root.dataset.lang = lang;
    root.lang = lang === 'zh' ? 'zh-Hant' : 'en';
    var heading = document.querySelector('#' + lang + ' h1');
    if (heading) document.title = heading.textContent;
    // Keep a language picked here when going to the other page.
    document.querySelectorAll('a[data-page]').forEach(function (link) {
      link.hash = picked ? location.hash : '';
    });
  };
  show();
  document.addEventListener('DOMContentLoaded', show);
  window.addEventListener('hashchange', function () { show(); window.scrollTo(0, 0); });
})();
