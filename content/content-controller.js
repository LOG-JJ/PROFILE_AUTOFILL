(function initContentController(globalScope) {
  const ContentApp = globalScope.ProfileAutofillContent || (globalScope.ProfileAutofillContent = {});
  const { state } = ContentApp;

  function isOverlayElement(element) {
    return ContentApp.isOverlayElement?.(element) === true;
  }

  // Events from inside open shadow roots are retargeted to the host at the
  // document level. Web-component based forms need the real inner input.
  function getEventTarget(event) {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    const first = path[0];
    return first instanceof Element ? first : event.target;
  }

  function getDeepActiveElement() {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function isExtensionContextValid() {
    try {
      return Boolean(globalScope.chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  class FormAssistantController {
    constructor(instanceId = "") {
      this.instanceId = instanceId;
      this.abortController = typeof AbortController === "function" ? new AbortController() : null;
      this.tornDown = false;
      this.storageListener = null;
    }

    // An extension update leaves the old copy running with an invalidated
    // context. The newest copy marks the page; older ones step aside.
    isCurrentInstance() {
      if (this.tornDown) {
        return false;
      }

      const marker = document.documentElement?.getAttribute(ContentApp.INSTANCE_ATTRIBUTE);
      if (this.instanceId && marker && marker !== this.instanceId) {
        return false;
      }

      // Unit tests and file previews run without an extension runtime.
      return !globalScope.chrome?.runtime || isExtensionContextValid();
    }

    guard(handler) {
      return (event) => {
        if (!this.isCurrentInstance()) {
          this.teardown();
          return;
        }
        handler(event);
      };
    }

    async init() {
      state.settings = await ContentApp.loadSettings();

      try {
        this.storageListener = (changes, areaName) => {
          if (!this.isCurrentInstance()) {
            this.teardown();
            return;
          }
          this.handleStorageChange(changes, areaName);
        };
        globalScope.chrome?.storage?.onChanged?.addListener(this.storageListener);
      } catch {
        // Some sandboxed or invalidated frames do not expose extension storage.
      }

      const options = (capture) => (this.abortController
        ? { capture, signal: this.abortController.signal }
        : capture);
      const listen = (target, type, handler, capture = true) => {
        target.addEventListener(type, this.guard(handler), options(capture));
      };

      listen(document, "focusin", (event) => this.handleFocusIn(event));
      listen(document, "focusout", (event) => this.handleFocusOut(event));
      listen(document, "input", (event) => this.handleInput(event));
      listen(document, "pointerdown", (event) => this.handlePointerDown(event));
      listen(document, "mousedown", (event) => this.handlePointerDown(event));
      listen(document, "click", (event) => this.handlePointerDown(event));
      listen(document, "keydown", (event) => this.handleKeyDown(event));
      listen(document, "scroll", () => this.handleViewportChange());
      listen(window, "resize", () => this.handleViewportChange(), false);
      listen(document, "change", (event) => this.handleDocumentChange(event));

      ContentApp.removeLegacyOverlayRoots?.();
      ContentApp.observeDomChanges();
      ContentApp.queueAutoAgree();
      ContentApp.queueChoiceSuggestion?.();
      this.refreshCurrentActiveElement();
      window.setTimeout(() => this.refreshCurrentActiveElement(), 150);
    }

    teardown() {
      if (this.tornDown) {
        return;
      }

      this.tornDown = true;
      this.abortController?.abort();
      try {
        if (this.storageListener) {
          globalScope.chrome?.storage?.onChanged?.removeListener(this.storageListener);
        }
      } catch {
        // The runtime may already be gone.
      }
      state.mutationObserver?.disconnect();
      state.mutationObserver = null;
      window.clearTimeout(state.autoAgreeTimer);
      window.clearTimeout(state.choiceSuggestionTimer);
      ContentApp.destroyOverlay?.();
      if (ContentApp.__controller === this) {
        ContentApp.__bootstrapStarted = false;
      }
    }

    handleStorageChange(changes, areaName) {
      if (areaName !== "local" || !changes[ContentApp.STORAGE_KEY]) {
        return;
      }

      state.dismissedChoiceSuggestionKeys.clear();
      state.settings = ContentApp.normalizeSettings(changes[ContentApp.STORAGE_KEY].newValue);

      if (state.activeElement && ContentApp.isFillableElement(state.activeElement)) {
        ContentApp.refreshSuggestion(state.activeElement);
      }

      ContentApp.queueAutoAgree();
      ContentApp.queueChoiceSuggestion?.();
    }

    handleFocusIn(event) {
      const target = getEventTarget(event);
      if (isOverlayElement(target)) {
        return;
      }

      if (!ContentApp.isFillableElement(target)) {
        const choiceSuggestion = ContentApp.inferChoiceSuggestion?.(target);

        if (choiceSuggestion) {
          ContentApp.renderChoiceSuggestion(choiceSuggestion);
          return;
        }

        state.activeElement = null;
        ContentApp.hideOverlay();
        return;
      }

      state.activeElement = target;
      ContentApp.refreshSuggestion(target);
    }

    handleInput(event) {
      if (state.programmaticFill) {
        return;
      }

      const target = getEventTarget(event);
      if (target !== state.activeElement) {
        return;
      }

      ContentApp.refreshSuggestion(target);
    }

    handleFocusOut(event) {
      if (state.programmaticFill || isOverlayElement(event.relatedTarget)) {
        return;
      }

      window.setTimeout(() => {
        const active = getDeepActiveElement();
        if (isOverlayElement(active)) {
          return;
        }

        if (active !== state.activeElement) {
          state.activeElement = null;
          ContentApp.hideOverlay();
        }
      }, 0);
    }

    handlePointerDown(event) {
      const target = getEventTarget(event);
      if (isOverlayElement(target) || isOverlayElement(event.target)) {
        return;
      }

      if (target === state.activeElement) {
        return;
      }

      if (
        state.activeSuggestion?.kind === "choice" &&
        ContentApp.isChoiceElementEventTarget?.(target, state.activeSuggestion.element)
      ) {
        return;
      }

      ContentApp.dismissActiveChoiceSuggestion?.();
      state.activeElement = null;
      ContentApp.hideOverlay();
    }

    handleKeyDown(event) {
      if (
        event.altKey &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.code === "KeyF" || String(event.key || "").toLowerCase() === "f")
      ) {
        event.preventDefault();
        const filled = ContentApp.fillPageFields?.() || 0;
        ContentApp.showHotkeyHud?.(filled);
        return;
      }

      if (
        event.key === "Enter" &&
        !event.isComposing &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        state.activeSuggestion &&
        state.overlay &&
        !state.overlay.hidden
      ) {
        event.preventDefault();
        event.stopPropagation();
        void ContentApp.fillSuggestedValue?.();
        return;
      }

      if (event.key !== "Escape") {
        return;
      }

      ContentApp.dismissActiveChoiceSuggestion?.();
      ContentApp.hideHotkeyHud?.();
      state.activeElement = null;
      ContentApp.hideOverlay();
    }

    handleDocumentChange(event) {
      if (isOverlayElement(event.target)) {
        return;
      }

      ContentApp.queueAutoAgree();
      ContentApp.queueChoiceSuggestion?.();
    }

    handleViewportChange() {
      ContentApp.syncOverlayTargetPosition();
    }

    refreshCurrentActiveElement() {
      const target = getDeepActiveElement();
      if (!ContentApp.isFillableElement(target) || isOverlayElement(target)) {
        return;
      }

      state.activeElement = target;
      ContentApp.refreshSuggestion(target);
    }
  }

  ContentApp.getEventTarget = getEventTarget;
  ContentApp.getDeepActiveElement = getDeepActiveElement;
  ContentApp.FormAssistantController = FormAssistantController;
})(globalThis);
