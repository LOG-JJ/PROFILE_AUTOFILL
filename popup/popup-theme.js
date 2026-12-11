(function applyCachedTheme() {
  try {
    const saved = localStorage.getItem("paa_theme");
    if (saved === "light" || saved === "dark") {
      document.documentElement.dataset.theme = saved;
    }
  } catch {
    // Ignore storage access failures in restricted environments.
  }
})();
