(function bootstrapContent(globalScope) {
  const ContentApp = globalScope.ProfileAutofillContent || (globalScope.ProfileAutofillContent = {});

  if (shouldSkipBootstrap()) {
    return;
  }

  // The same frame can receive this bundle twice: once from the manifest and
  // once from the background/popup re-injection. Keep a live instance, but
  // replace one left behind by a previous extension version (its extension
  // context is invalidated after an update and it stops reacting).
  const previous = ContentApp.__controller;
  if (ContentApp.__bootstrapStarted && previous?.isCurrentInstance?.()) {
    return;
  }
  previous?.teardown?.();

  ContentApp.__bootstrapStarted = true;
  const instanceId = `paa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  document.documentElement?.setAttribute(ContentApp.INSTANCE_ATTRIBUTE, instanceId);
  setBootstrapStatus("loading");

  const controller = new ContentApp.FormAssistantController(instanceId);
  ContentApp.__controller = controller;

  void controller.init()
    .then(() => setBootstrapStatus("ready"))
    .catch(() => {
      ContentApp.__bootstrapStarted = false;
      setBootstrapStatus("error");
    });

  function setBootstrapStatus(status) {
    document.documentElement?.setAttribute("data-paa-status", status);
  }

  function shouldSkipBootstrap() {
    if (globalScope.location?.protocol === "chrome-extension:" || globalScope.location?.protocol === "moz-extension:") {
      return true;
    }

    if (globalScope.location?.protocol !== "file:") {
      return false;
    }

    if (document.body?.dataset?.paaPopupRoot === "true") {
      return true;
    }

    const path = (globalScope.location?.pathname || "").toLowerCase();
    if (path.endsWith("/popup.html") || path.endsWith("\\popup.html")) {
      return true;
    }

    return Boolean(
      document.getElementById("profile-form") &&
      document.querySelector("script[src*='popup/']")
    );
  }
})(globalThis);
