importScripts("../shared/site-policy.js");

const { canInjectIntoUrl, isExcludedSite } = globalThis.ProfileAutofillSitePolicy;
const CONTENT_SCRIPT_ACCESS_LEVEL = "TRUSTED_AND_UNTRUSTED_CONTEXTS";
const STORAGE_KEY = "profileAutofillSettings";
const CHECKPLUS_PATH_PREFIX = "/cert/mobilecert/";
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

async function restoreContentScriptStorageAccess() {
  if (!chrome.storage?.local?.setAccessLevel) {
    return;
  }

  try {
    await chrome.storage.local.setAccessLevel({
      accessLevel: CONTENT_SCRIPT_ACCESS_LEVEL
    });
  } catch {
    // A later startup or extension reload will retry the rollback cleanup.
  }
}

void initializeBackground();
chrome.runtime.onInstalled.addListener((details) => {
  void initializeBackground();
  // Tabs opened before an install or update keep running the old (or no)
  // content scripts until they reload. That was the main reason the
  // assistant "did nothing" on job sites right after an update.
  if (!details || details.reason === "install" || details.reason === "update") {
    void injectIntoOpenTabs();
  }
});
chrome.runtime.onStartup.addListener(() => void initializeBackground());

chrome.commands?.onCommand?.addListener((command) => {
  if (command !== "fill-page-fields") {
    return;
  }

  void triggerFillActiveTab();
});

async function triggerFillActiveTab() {
  if (!chrome.tabs?.query || !chrome.scripting?.executeScript) {
    return;
  }

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url || tab?.pendingUrl || "";
    if (!tab || !Number.isInteger(tab.id) || !canInjectIntoUrl(url) || isExcludedSite(url)) {
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => {
        try {
          const app = globalThis.ProfileAutofillContent;
          if (!app?.fillPageFields) {
            return 0;
          }
          return Number(app.fillPageFields({ showHud: false })) || 0;
        } catch {
          return 0;
        }
      }
    });

    const totalFilled = (results || []).reduce((sum, entry) => sum + (Number(entry.result) || 0), 0);
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      args: [totalFilled],
      func: (count) => {
        try {
          globalThis.ProfileAutofillContent?.showHotkeyHud?.(count);
        } catch {
          // Ignore frames without overlay support.
        }
      }
    });
  } catch {
    // Restricted or closed tab; ignore.
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "profile-autofill:is-tab-excluded") {
    sendResponse({ excluded: isExcludedSite(sender.tab?.url) });
    return false;
  }

  if (message?.type !== "profile-autofill:get-settings") {
    return false;
  }

  void chrome.storage.local.get(STORAGE_KEY)
    .then((stored) => sendResponse({ settings: stored[STORAGE_KEY] || null }))
    .catch(() => sendResponse({ settings: null }));
  return true;
});

chrome.webNavigation.onCompleted.addListener((details) => {
  if (!isCheckplusPopupUrl(details.url)) {
    return;
  }

  void ensureCheckplusPopupContentScript(details.tabId, details.frameId);
}, {
  url: [
    {
      schemes: ["https"],
      hostSuffix: "checkplus.co.kr",
      pathPrefix: "/cert/mobileCert/"
    }
  ]
});

function isCheckplusPopupUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    return (host === "checkplus.co.kr" || host.endsWith(".checkplus.co.kr")) &&
      url.pathname.toLowerCase().startsWith(CHECKPLUS_PATH_PREFIX);
  } catch {
    return false;
  }
}

async function ensureCheckplusPopupContentScript(tabId, frameId) {
  if (!Number.isInteger(tabId) || tabId < 0 || !Number.isInteger(frameId) || frameId < 0) {
    return;
  }

  // Declarative document_idle scripts normally finish around navigation
  // completion. Give them a brief chance before using the popup fallback.
  await new Promise((resolve) => setTimeout(resolve, 120));

  try {
    const tab = await chrome.tabs.get?.(tabId);
    if (isExcludedSite(tab?.url || tab?.pendingUrl)) {
      return;
    }

    const target = { tabId, frameIds: [frameId] };
    const probeResults = await chrome.scripting.executeScript({
      target,
      func: () => globalThis.ProfileAutofillContent?.__controller?.isCurrentInstance?.() === true
    });
    if (probeResults.some((result) => result.result === true)) {
      return;
    }

    await chrome.scripting.executeScript({
      target,
      files: CONTENT_SCRIPT_FILES
    });
    await chrome.scripting.insertCSS({
      target,
      files: ["content/content.css"]
    });
  } catch {
    // The popup may close or navigate while the fallback is running.
  }
}

async function injectContentBundle(tabId) {
  const target = { tabId, allFrames: true };
  // content-main.js skips frames that already run a live instance.
  await chrome.scripting.insertCSS({ target, files: ["content/content.css"] });
  await chrome.scripting.executeScript({ target, files: CONTENT_SCRIPT_FILES });
}

async function injectIntoOpenTabs() {
  if (!chrome.tabs?.query || !chrome.scripting?.executeScript) {
    return;
  }

  try {
    const tabs = await chrome.tabs.query({});
    await Promise.allSettled(
      tabs
        .filter((tab) => {
          const url = tab.url || tab.pendingUrl;
          return Number.isInteger(tab.id) && !tab.discarded && canInjectIntoUrl(url) && !isExcludedSite(url);
        })
        .map((tab) => injectContentBundle(tab.id))
    );
  } catch {
    // Restricted pages and closing tabs reject; nothing to recover.
  }
}

async function initializeBackground() {
  await restoreContentScriptStorageAccess();
  await injectIntoOpenCheckplusPopups();
}

async function injectIntoOpenCheckplusPopups() {
  if (!chrome.tabs?.query) {
    return;
  }

  try {
    const tabs = await chrome.tabs.query({
      url: [
        "https://checkplus.co.kr/cert/mobileCert/*",
        "https://*.checkplus.co.kr/cert/mobileCert/*"
      ]
    });

    await Promise.allSettled(
      tabs
        .filter((tab) => Number.isInteger(tab.id))
        .map((tab) => ensureCheckplusPopupContentScript(tab.id, 0))
    );
  } catch {
    // Chrome may be shutting down while the service worker starts.
  }
}
