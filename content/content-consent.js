(function initContentConsent(globalScope) {
  const ContentApp = globalScope.ProfileAutofillContent || (globalScope.ProfileAutofillContent = {});
  const { state } = ContentApp;

  function observeDomChanges() {
    if (state.mutationObserver) {
      return;
    }

    state.mutationObserver = new MutationObserver(() => {
      ContentApp.removeLegacyOverlayRoots?.();
      ContentApp.queueChoiceSuggestion?.();
    });

    state.mutationObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "aria-checked", "checked", "disabled", "hidden"]
    });
  }

  // Auto-agreeing to terms was removed to avoid accidentally checking optional
  // marketing consents. Keep safe no-op hooks for caller compatibility.
  function queueAutoAgree() {}
  function attemptAutoAgree() {}

  function isElementVisible(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }

    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  Object.assign(ContentApp, {
    observeDomChanges,
    queueAutoAgree,
    attemptAutoAgree,
    isElementVisible
  });
})(globalThis);
