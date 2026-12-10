(function initSitePolicy(globalScope) {
  const BLOCKED_HOSTS = new Set(["chrome.google.com", "chromewebstore.google.com", "microsoftedge.microsoft.com"]);

  function isExcludedSite(rawUrl) {
    try {
      const { origin } = new URL(rawUrl);
      return origin !== "null" && new URL(origin).hostname.replace(/\.$/, "").endsWith(".dev");
    } catch {
      return false;
    }
  }

  function canInjectIntoUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      return ["http:", "https:", "file:"].includes(url.protocol) && !BLOCKED_HOSTS.has(url.hostname);
    } catch {
      return false;
    }
  }

  globalScope.ProfileAutofillSitePolicy = { canInjectIntoUrl, isExcludedSite };
})(globalThis);
