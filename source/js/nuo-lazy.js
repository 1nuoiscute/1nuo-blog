(() => {
  'use strict';
  // Hexo replaces the version in HTML only. Share the loader's query string.
  const query = new URL(document.currentScript.src).search;
  const requested = new Set();

  function load(name) {
    if (requested.has(name)) return;
    requested.add(name);
    const script = document.createElement('script');
    script.src = '/js/' + name + '.js' + query;
    script.onerror = () => {
      requested.delete(name);
      script.remove();
    };
    document.head.append(script);
  }

  function scan() {
    if (document.querySelector('[data-content-graph]')) load('content-graph');
    if (document.querySelector('[data-nuo-discuss]')) load('nuo-discuss');
    if (document.querySelector('[data-community-activity], [data-community-people], [data-account-community], [data-nuo-comments], [data-nuo-discuss]')) {
      load('nuo-community');
    }
  }

  // Each client boots on execution and handles subsequent PJAX remounts itself.
  document.addEventListener('pjax:complete', scan);
  document.addEventListener('nuo:comments-mount', scan);
  scan();
})();
