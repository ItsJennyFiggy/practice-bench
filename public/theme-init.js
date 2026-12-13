(function initTheme() {
  var mode = 'dark';
  try {
    if (window.localStorage.getItem('pb-theme') === 'light') {
      mode = 'light';
    }
  } catch {
    mode = 'dark';
  }
  var root = document.documentElement;
  root.setAttribute('data-theme', mode);
  root.style.colorScheme = mode;
  var meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', mode);
  }
})();
