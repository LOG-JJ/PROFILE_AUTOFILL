(function initPopupPage(globalScope) {
  const PopupApp = globalScope.ProfileAutofillPopup || (globalScope.ProfileAutofillPopup = {});
  const SitePolicy = globalScope.ProfileAutofillSitePolicy;

  // Must match manifest.json content_scripts[0].js.
  const CONTENT_SCRIPT_FILES = [
    "shared/site-policy.js",
    "content/content-constants.js",
    "content/content-settings.js",
    "content/content-inference.js",
    "content/content-normalizers.js",
    "content/content-consent.js",
    "content/content-overlay.js",
    "content/content-choice.js",
    "content/content-controller.js",
    "content/content-main.js"
  ];

  // Talks to the content scripts of the active tab: is the assistant alive
  // there, how many fields can it fill, reconnect after an update, fill all.
  class PageBridge {
    constructor(chromeApi = globalScope.chrome) {
      this.chrome = chromeApi;
    }

    async getActiveTab() {
      try {
        const [tab] = await this.chrome.tabs.query({ active: true, currentWindow: true });
        return tab || null;
      } catch {
        return null;
      }
    }

    describeTab(tab) {
      let url = null;
      try {
        url = new URL(tab?.url || tab?.pendingUrl || "");
      } catch {
        return { supported: false, host: "", reason: "unknown" };
      }

      const host = url.protocol === "file:" ? "로컬 파일" : url.hostname.replace(/^www\./, "");
      if (SitePolicy.isExcludedSite(url)) {
        return { supported: false, host, reason: "excluded" };
      }
      if (!SitePolicy.canInjectIntoUrl(url)) {
        return { supported: false, host, reason: "restricted" };
      }

      return { supported: true, host, reason: "" };
    }

    async ensureSiteEnabled(tabId) {
      const tab = await this.chrome.tabs.get?.(tabId);
      if (SitePolicy.isExcludedSite(tab?.url || tab?.pendingUrl)) {
        throw new Error("Autofill is disabled for this site");
      }
    }

    async probe(tabId) {
      const results = await this.chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => {
          const app = globalThis.ProfileAutofillContent;
          try {
            return app?.getPageStatus?.() || { alive: false, count: 0, types: [] };
          } catch {
            return { alive: false, count: 0, types: [] };
          }
        }
      });

      const frames = (results || []).map((entry) => ({ frameId: entry.frameId, ...(entry.result || {}) }));
      const top = frames.find((frame) => frame.frameId === 0);
      const types = new Set();
      frames.forEach((frame) => (frame.types || []).forEach((type) => types.add(type)));
      return {
        alive: Boolean(top?.alive) || frames.some((frame) => frame.alive),
        topAlive: Boolean(top?.alive),
        count: types.size,
        frames
      };
    }

    async reconnect(tabId) {
      await this.ensureSiteEnabled(tabId);
      const target = { tabId, allFrames: true };
      await this.chrome.scripting.insertCSS({ target, files: ["content/content.css"] });
      await this.chrome.scripting.executeScript({ target, files: CONTENT_SCRIPT_FILES });
    }

    async fillPage(tabId) {
      await this.ensureSiteEnabled(tabId);
      const results = await this.chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => {
          try {
            return globalThis.ProfileAutofillContent?.fillPageFields?.() || 0;
          } catch {
            return 0;
          }
        }
      });

      return (results || []).reduce((total, entry) => total + (Number(entry.result) || 0), 0);
    }
  }

  PopupApp.CONTENT_SCRIPT_FILES = CONTENT_SCRIPT_FILES;
  PopupApp.PageBridge = PageBridge;
})(globalThis);
