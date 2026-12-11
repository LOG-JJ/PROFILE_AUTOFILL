(function initContentOverlay(globalScope) {
  const ContentApp = globalScope.ProfileAutofillContent || (globalScope.ProfileAutofillContent = {});
  const { state } = ContentApp;

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICONS = {
    mark: { d: "M13.3 2.5a.8.8 0 0 0-1.4-.4L4.7 12.2a.8.8 0 0 0 .65 1.27h5.1l-1.15 7.97a.8.8 0 0 0 1.44.58l7.55-10.4a.8.8 0 0 0-.65-1.27h-5.15l.81-7.85Z", fill: true },
    bolt: { d: "M13.3 2.5a.8.8 0 0 0-1.4-.4L4.7 12.2a.8.8 0 0 0 .65 1.27h5.1l-1.15 7.97a.8.8 0 0 0 1.44.58l7.55-10.4a.8.8 0 0 0-.65-1.27h-5.15l.81-7.85Z", fill: true },
    check: "m5 12.5 4.5 4.5L19 7",
    copy: "M9 9h10v10H9zM5 15V5h10",
    close: "m7 7 10 10M17 7 7 17"
  };

  // Styles live inside the closed shadow root, so neither page CSS can bleed
  // into the card nor the card into the page.
  const OVERLAY_CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    .paa-card {
      --tds-surface: #ffffff;
      --tds-grey900: #191f28;
      --tds-grey700: #4e5968;
      --tds-grey500: #8b95a1;
      --tds-grey100: #f2f4f6;
      --tds-grey200: #e5e8eb;
      --tds-blue50: #e8f3ff;
      --tds-blue500: #3182f6;
      --tds-blue-hover: #2272eb;
      --tds-green50: #e6f9f1;
      --tds-green500: #03b26c;
      position: fixed;
      top: 0;
      left: 0;
      width: min(344px, calc(100vw - 24px));
      padding: 10px;
      border-radius: 20px;
      background: var(--tds-surface);
      color: var(--tds-grey900);
      box-shadow: 0 14px 36px -6px rgba(25, 31, 40, .16), 0 2px 8px rgba(25, 31, 40, .06), 0 0 0 1px rgba(25, 31, 40, .04);
      font: 500 13px/1.45 "PAA Pretendard Variable", "Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
      letter-spacing: -0.008em;
      font-kerning: normal;
      word-break: keep-all;
      -webkit-font-smoothing: antialiased;
      pointer-events: auto;
      will-change: transform;
      animation: paa-in 180ms cubic-bezier(.22, 1, .36, 1);
      user-select: none;
    }
    .paa-card[hidden] { display: none; }
    @keyframes paa-in { from { opacity: 0; scale: .96; } to { opacity: 1; scale: 1; } }
    .paa-row { display: flex; align-items: center; gap: 11px; padding: 4px 4px 4px 6px; }
    .paa-mark {
      display: grid; place-items: center; flex: 0 0 36px; width: 36px; height: 36px;
      border-radius: 12px; color: var(--tds-blue500); background: var(--tds-blue50);
    }
    .paa-mark svg { width: 18px; height: 18px; }
    .paa-copy { flex: 1 1 auto; min-width: 0; }
    .paa-card__preview {
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-size: 15px; font-weight: 700; line-height: 1.35; letter-spacing: -0.012em;
      font-variant-numeric: tabular-nums; color: var(--tds-grey900);
    }
    .paa-meta-row {
      margin-top: 1px; display: flex; align-items: center; gap: 5px; min-width: 0;
    }
    .paa-meta {
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      color: var(--tds-grey500); font-size: 12px; font-weight: 500; letter-spacing: -0.005em;
    }
    .paa-flip {
      flex: 0 0 auto; display: inline-flex; align-items: center; gap: 2px;
      height: 20px; padding: 0 7px; border-radius: 999px;
      background: var(--tds-grey100); color: var(--tds-grey700);
      font-size: 11.5px; font-weight: 600;
      transition: background-color 140ms ease, color 140ms ease;
    }
    .paa-flip:hover { background: var(--tds-blue50); color: var(--tds-blue500); }
    button {
      all: unset; box-sizing: border-box; cursor: pointer; font: inherit;
      -webkit-tap-highlight-color: transparent;
    }
    button:focus-visible { outline: 2px solid var(--tds-blue500); outline-offset: 2px; }
    .paa-card__button--primary {
      flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      min-width: 56px; height: 36px; padding: 0 13px; border-radius: 12px;
      background: var(--tds-blue500); color: #ffffff;
      font-size: 13px; font-weight: 700; white-space: nowrap;
      transition: background-color 140ms ease, transform 120ms cubic-bezier(.22, 1, .36, 1);
    }
    .paa-card__button--primary:hover { background: var(--tds-blue-hover); }
    .paa-card__button--primary:active { transform: scale(.965); }
    .paa-kbd {
      display: inline-flex; align-items: center; justify-content: center;
      height: 19px; padding: 0 5px; border-radius: 5px;
      background: rgba(255, 255, 255, .22); color: #ffffff;
      font-size: 11px; font-weight: 600; line-height: 1;
    }
    .paa-kbd--soft {
      background: var(--tds-surface); color: var(--tds-grey500);
      font-size: 11px; height: 20px; padding: 0 6px; border-radius: 6px;
    }
    .paa-icon-button {
      display: grid; place-items: center; flex: 0 0 28px; width: 28px; height: 28px;
      border-radius: 999px; color: var(--tds-grey500);
      transition: background-color 140ms ease, color 140ms ease;
    }
    .paa-icon-button:hover { background: var(--tds-grey100); color: var(--tds-grey900); }
    .paa-icon-button svg { width: 14px; height: 14px; }
    .paa-fill-all {
      display: flex; align-items: center; gap: 8px; width: 100%; margin-top: 8px;
      padding: 10px 12px; border-radius: 13px; background: var(--tds-grey100); color: var(--tds-grey900);
      font-size: 13px; font-weight: 600;
      transition: background-color 140ms ease, transform 120ms cubic-bezier(.22, 1, .36, 1);
    }
    .paa-fill-all[hidden] { display: none; }
    .paa-fill-all:hover { background: var(--tds-grey200); }
    .paa-fill-all:active { transform: scale(.98); }
    .paa-fill-all svg { width: 15px; height: 15px; color: var(--tds-blue500); flex: 0 0 auto; }
    .paa-fill-all span.paa-fill-all__label { flex: 1 1 auto; text-align: left; }
    .paa-fill-all b {
      min-width: 22px; height: 22px; padding: 0 7px; border-radius: 999px; display: inline-grid; place-items: center;
      background: var(--tds-blue50); color: var(--tds-blue500); font-size: 12px; font-weight: 700;
    }
    .paa-card[data-state="done"] .paa-mark { background: var(--tds-green50); color: var(--tds-green500); }
    .paa-card[data-state="done"] .paa-card__button--primary,
    .paa-card[data-state="done"] .paa-icon-button,
    .paa-card[data-state="done"] .paa-fill-all,
    .paa-card[data-state="done"] .paa-flip { display: none; }
    svg { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    @media (prefers-color-scheme: dark) {
      .paa-card {
        --tds-surface: #17171c;
        --tds-grey900: #f9fafb;
        --tds-grey700: #c3c8d1;
        --tds-grey500: #7e8794;
        --tds-grey100: #222229;
        --tds-grey200: #2c2c35;
        --tds-blue50: rgba(49, 130, 246, .16);
        --tds-blue500: #3182f6;
        --tds-blue-hover: #4593fc;
        --tds-green50: rgba(3, 178, 108, .16);
        --tds-green500: #1ed48a;
        box-shadow: 0 18px 44px -8px rgba(0, 0, 0, .68), 0 0 0 1px rgba(255, 255, 255, .08);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .paa-card { animation: none; }
      .paa-card__button--primary, .paa-fill-all { transition: none; }
    }
  `;

  const HUD_CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    .paa-hud {
      position: fixed;
      right: 20px;
      bottom: 20px;
      display: inline-flex;
      align-items: center;
      gap: 9px;
      padding: 11px 15px;
      border-radius: 16px;
      background: rgba(25, 31, 40, .93);
      color: #ffffff;
      box-shadow: 0 12px 32px rgba(0, 0, 0, .26);
      font: 600 13px/1.4 "PAA Pretendard Variable", "Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
      letter-spacing: -0.008em;
      pointer-events: auto;
      user-select: none;
      animation: paa-hud-in 200ms cubic-bezier(.22, 1, .36, 1);
    }
    @keyframes paa-hud-in { from { opacity: 0; transform: translateY(10px) scale(.96); } to { opacity: 1; transform: none; } }
    .paa-hud__kbd {
      display: inline-flex; align-items: center; height: 21px; padding: 0 7px; border-radius: 6px;
      background: rgba(255, 255, 255, .18); color: #ffffff; font-size: 11.5px; font-weight: 600;
    }
    .paa-hud__undo {
      all: unset; box-sizing: border-box; cursor: pointer;
      margin-left: 2px; padding: 5px 10px; border-radius: 8px;
      background: rgba(255, 255, 255, .16); color: #ffffff; font-size: 12px; font-weight: 700;
      transition: background-color 140ms ease;
    }
    .paa-hud__undo:hover { background: rgba(255, 255, 255, .28); }
  `;

  function createIcon(name) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const parts = Array.isArray(ICONS[name]) ? ICONS[name] : [ICONS[name]];
    for (const part of parts) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", typeof part === "string" ? part : part.d);
      if (part.fill) {
        path.setAttribute("fill", "currentColor");
      }
      svg.appendChild(path);
    }
    return svg;
  }

  function getActiveProfileName() {
    const settings = state.settings;
    const active = settings?.profiles?.find?.((profile) => profile.id === settings.activeProfileId);
    return active?.name || "";
  }

  function formatPreviewValue(suggestion) {
    if (suggestion.previewText && suggestion.kind === "choice") {
      return ContentApp.toSafeText(suggestion.value);
    }

    const raw = ContentApp.toSafeText(suggestion.rawValue ?? suggestion.value);
    if (suggestion.fieldType === "phone") {
      const digits = raw.replace(/\D/g, "");
      if (digits.length === 11) {
        return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
      }
      if (digits.length === 10) {
        return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
      }
    }

    if (suggestion.fieldType === "birthDate") {
      return raw.replace(/-/g, ".");
    }

    return ContentApp.toSafeText(suggestion.previewText || suggestion.value || raw);
  }

  function renderOverlay(suggestion, element) {
    ensureOverlay(element);
    window.clearTimeout(state.overlayHideTimer);
    window.clearTimeout(state.fillAllTimer);
    state.fillAllFields = [];
    setTargetHighlight(element);

    const secureKeyboardField = isSecureKeyboardField(element);
    const label = ContentApp.LABELS?.[suggestion.fieldType] || "";
    const profileName = getActiveProfileName();

    const card = state.overlay;
    card.replaceChildren();
    card.removeAttribute("data-state");

    const row = document.createElement("div");
    row.className = "paa-row";

    const mark = document.createElement("span");
    mark.className = "paa-mark";
    mark.appendChild(createIcon(secureKeyboardField ? "copy" : "mark"));

    const copy = document.createElement("div");
    copy.className = "paa-copy";
    const preview = document.createElement("div");
    preview.className = "paa-card__preview";
    preview.textContent = formatPreviewValue(suggestion);
    const metaRow = document.createElement("div");
    metaRow.className = "paa-meta-row";
    const meta = document.createElement("div");
    meta.className = "paa-meta";
    const multiProfile = (state.settings?.profiles?.length || 0) > 1;
    meta.textContent = secureKeyboardField
      ? "보안 입력칸 · 복사 후 Ctrl+V로 붙여넣기"
      : suggestion.kind === "choice"
        ? `${label} 선택`
        : [label, multiProfile ? profileName : ""].filter(Boolean).join(" · ");
    metaRow.appendChild(meta);

    if (suggestion.alternateValue && !secureKeyboardField) {
      const flipButton = document.createElement("button");
      flipButton.type = "button";
      flipButton.className = "paa-flip";
      flipButton.textContent = "순서 ⇄";
      flipButton.addEventListener("click", () => {
        const nextVal = suggestion.alternateValue;
        suggestion.alternateValue = suggestion.rawValue ?? suggestion.value;
        suggestion.rawValue = nextVal;
        suggestion.value = nextVal;
        preview.textContent = formatPreviewValue(suggestion);
      });
      metaRow.appendChild(flipButton);
    }

    copy.append(preview, metaRow);

    const fillButton = document.createElement("button");
    fillButton.type = "button";
    fillButton.className = "paa-card__button paa-card__button--primary";
    const buttonText = secureKeyboardField ? "복사" : suggestion.actionLabel || "입력";
    fillButton.textContent = buttonText;
    if (!secureKeyboardField && suggestion.kind !== "choice" && !suggestion.actionLabel) {
      const kbd = document.createElement("span");
      kbd.className = "paa-kbd";
      kbd.setAttribute("aria-hidden", "true");
      kbd.textContent = "↵";
      fillButton.appendChild(kbd);
    }
    fillButton.addEventListener("click", () => void fillSuggestedValue());

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "paa-icon-button";
    closeButton.setAttribute("aria-label", "닫기");
    closeButton.appendChild(createIcon("close"));
    closeButton.addEventListener("click", () => {
      ContentApp.dismissActiveChoiceSuggestion?.();
      hideOverlay();
    });

    row.append(mark, copy, fillButton, closeButton);

    const fillAllButton = document.createElement("button");
    fillAllButton.type = "button";
    fillAllButton.className = "paa-fill-all";
    fillAllButton.hidden = true;
    fillAllButton.addEventListener("click", () => fillRelatedFields());

    card.append(row, fillAllButton);
    card.hidden = false;
    card.style.display = "";
    showOverlayHost();
    syncOverlayTargetPosition(element, true);
    startOverlayTracking();

    if (suggestion.kind !== "choice" && !secureKeyboardField) {
      scheduleFillAllScan(suggestion, fillAllButton);
    }
  }

  function scheduleFillAllScan(suggestion, button) {
    state.fillAllTimer = window.setTimeout(() => {
      if (state.activeSuggestion !== suggestion || !state.settings?.profile) {
        return;
      }

      let fields = [];
      try {
        fields = ContentApp.collectFillAllFields?.(suggestion.element, state.settings.profile) || [];
      } catch {
        fields = [];
      }

      state.fillAllFields = fields;
      if (fields.length < 2) {
        return;
      }

      button.replaceChildren(createIcon("bolt"));
      const text = document.createElement("span");
      text.className = "paa-fill-all__label";
      text.textContent = "빈 칸 한 번에 채우기";
      const kbd = document.createElement("span");
      kbd.className = "paa-kbd paa-kbd--soft";
      kbd.setAttribute("aria-hidden", "true");
      kbd.textContent = "Alt+Shift+F";
      const count = document.createElement("b");
      count.textContent = String(fields.length);
      button.append(text, kbd, count);
      button.hidden = false;
      syncOverlayTargetPosition(suggestion.element, true);
    }, 40);
  }

  function ensureOverlay(target = state.activeElement) {
    if (!state.overlayRoot || !state.overlay) {
      const host = document.createElement("div");
      host.id = ContentApp.OVERLAY_HOST_ID || "paa-overlay-host";
      host.setAttribute("data-paa-overlay", "true");
      // Inline !important keeps page rules such as `div { ... }` away from
      // the host element itself.
      host.style.cssText = [
        "all: initial !important",
        "position: fixed !important",
        "inset: 0 auto auto 0 !important",
        "width: 0 !important",
        "height: 0 !important",
        "margin: 0 !important",
        "padding: 0 !important",
        "border: 0 !important",
        "background: transparent !important",
        "overflow: visible !important",
        "display: block !important",
        "pointer-events: none !important",
        "z-index: 2147483647 !important",
        "contain: none !important"
      ].join(";");
      if (typeof host.showPopover === "function") {
        host.setAttribute("popover", "manual");
      }

      let shadow = null;
      try {
        shadow = host.attachShadow({ mode: "closed" });
      } catch {
        shadow = null;
      }

      const mount = shadow || host;
      const style = document.createElement("style");
      style.textContent = OVERLAY_CSS;
      const card = document.createElement("div");
      card.className = "paa-card";
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-label", "자동 입력 추천");
      card.hidden = true;
      card.addEventListener("mousedown", preserveInputFocus, true);
      mount.append(style, card);

      state.overlayRoot = host;
      state.overlayShadow = shadow;
      state.overlay = card;
    }

    const parent = getOverlayParent(target);
    if (state.overlayRoot.parentNode !== parent) {
      hideOverlayHost();
      parent.appendChild(state.overlayRoot);
    }
  }

  // A modal <dialog> makes everything outside it inert, so the card has to
  // live inside that dialog to stay clickable.
  function getOverlayParent(target) {
    const dialog = target instanceof Element ? target.closest("dialog") : null;
    if (dialog) {
      try {
        if (dialog.matches(":modal")) {
          return dialog;
        }
      } catch {
        // Older engines do not know :modal.
      }
    }

    return document.documentElement;
  }

  function showOverlayHost() {
    const host = state.overlayRoot;
    if (!host || typeof host.showPopover !== "function") {
      return;
    }

    try {
      // Re-open to move above any dialog or popover the page opened since.
      if (host.matches(":popover-open")) {
        host.hidePopover();
      }
      host.showPopover();
    } catch {
      // Detached host or unsupported engine; fixed positioning still works.
    }
  }

  function hideOverlayHost() {
    const host = state.overlayRoot;
    if (!host || typeof host.hidePopover !== "function") {
      return;
    }

    try {
      if (host.matches(":popover-open")) {
        host.hidePopover();
      }
    } catch {
      // Ignore.
    }
  }

  function destroyOverlay() {
    hideOverlay();
    hideHotkeyHud();
    state.overlayRoot?.remove();
    state.overlayRoot = null;
    state.overlayShadow = null;
    state.overlay = null;
  }

  function removeLegacyOverlayRoots() {
    const legacy = document.getElementById(ContentApp.LEGACY_OVERLAY_ROOT_ID);
    if (legacy && legacy !== state.overlayRoot) {
      legacy.remove();
    }
  }

  function preserveInputFocus(event) {
    const target = typeof event.composedPath === "function" ? event.composedPath()[0] : event.target;
    if (!(target instanceof Element)) {
      return;
    }

    if (target.closest("button")) {
      event.preventDefault();
    }
  }

  function calculateOverlayPosition(target = state.activeElement) {
    if (!state.overlay || !target || state.overlay.hidden) {
      return null;
    }

    if (!(target instanceof Element) || !target.isConnected) {
      hideOverlay();
      return null;
    }

    const rect = target.getBoundingClientRect();
    const overlayWidth = state.overlay.offsetWidth || 328;
    const overlayHeight = state.overlay.offsetHeight || 52;
    const gap = 8;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < overlayHeight + gap + 12 && rect.top > overlayHeight + gap + 12;
    const preferredTop = placeAbove ? rect.top - overlayHeight - gap : rect.bottom + gap;
    const maxTop = window.innerHeight - overlayHeight - 12;
    const top = Math.max(12, Math.min(preferredTop, maxTop));
    const maxLeft = window.innerWidth - overlayWidth - 12;
    const left = Math.max(12, Math.min(rect.left, maxLeft));

    return { x: left, y: top };
  }

  function syncOverlayTargetPosition(target = state.activeElement, immediate = false) {
    const position = calculateOverlayPosition(target);
    if (!position) {
      return false;
    }

    state.overlayTargetX = position.x;
    state.overlayTargetY = position.y;

    if (immediate || !Number.isFinite(state.overlayCurrentX) || !Number.isFinite(state.overlayCurrentY)) {
      state.overlayCurrentX = position.x;
      state.overlayCurrentY = position.y;
      applyOverlayPosition(position.x, position.y);
    }

    return true;
  }

  function applyOverlayPosition(x, y) {
    if (!state.overlay) {
      return;
    }

    // Pages that set CSS `zoom` on <html> scale our fixed card as well.
    const zoom = Number(state.overlay.currentCSSZoom) || 1;
    state.overlay.style.transform = `translate3d(${x / zoom}px, ${y / zoom}px, 0)`;
  }

  function startOverlayTracking() {
    stopOverlayTracking();

    const track = () => {
      if (!state.overlay || state.overlay.hidden || !state.activeElement) {
        state.overlayTrackFrame = null;
        return;
      }

      if (!syncOverlayTargetPosition(state.activeElement)) {
        state.overlayTrackFrame = null;
        return;
      }

      state.overlayCurrentX = smoothFollow(state.overlayCurrentX, state.overlayTargetX);
      state.overlayCurrentY = smoothFollow(state.overlayCurrentY, state.overlayTargetY);
      applyOverlayPosition(state.overlayCurrentX, state.overlayCurrentY);
      state.overlayTrackFrame = window.requestAnimationFrame(track);
    };

    state.overlayTrackFrame = window.requestAnimationFrame(track);
  }

  function smoothFollow(current, target) {
    if (!Number.isFinite(current)) {
      return target;
    }

    const delta = target - current;
    if (Math.abs(delta) < 0.4) {
      return target;
    }

    return current + (delta * 0.32);
  }

  function stopOverlayTracking() {
    if (state.overlayTrackFrame !== null) {
      window.cancelAnimationFrame(state.overlayTrackFrame);
      state.overlayTrackFrame = null;
    }
  }

  async function fillSuggestedValue() {
    if (!state.activeSuggestion) {
      return;
    }

    if (state.activeSuggestion.kind === "choice") {
      ContentApp.activateChoiceTarget?.(state.activeSuggestion.element);
      hideOverlay();
      return;
    }

    const rawValue = state.activeSuggestion.rawValue ?? state.activeSuggestion.value;
    if (isSecureKeyboardField(state.activeSuggestion.element)) {
      await prepareSecurePaste(state.activeSuggestion.element, rawValue);
      return;
    }

    if (fillField(state.activeSuggestion.element, rawValue, state.activeSuggestion.fieldType) > 0) {
      ContentApp.queueAutoAgree();
    }
    hideOverlay();
  }

  function fillField(element, rawValue, fieldType, snapshot) {
    const group = ContentApp.getSegmentedFieldGroup?.(element, fieldType);
    const controls = group || [element];
    const segmentedPhone = group && fieldType === "phone";
    const values = segmentedPhone
      ? ContentApp.getPhoneSegmentValues(group, rawValue)
      : controls.map((control) => ContentApp.normalizeElementValue(control, rawValue, fieldType));
    if (!values || values.some((value) => value == null)) {
      return 0;
    }

    const assignments = controls.map((control, index) => ({ control, value: values[index] }))
      .filter(({ control, value }) => !(segmentedPhone && control instanceof HTMLSelectElement &&
        control.selectedIndex >= 0 && control.value === value));

    if (snapshot) {
      for (const { control } of assignments) {
        snapshot.push({ element: control, value: control.value });
      }
    }
    for (const { control, value } of assignments) {
      setFieldValue(control, value);
    }
    return assignments.length;
  }

  function isSecureKeyboardField(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return false;
    }

    return ContentApp.toSafeText(element.getAttribute("data-enc")).toLowerCase() === "on";
  }

  async function prepareSecurePaste(element, value) {
    const copied = await copyText(value);
    element.focus({ preventScroll: true });

    if (state.overlay) {
      const meta = state.overlay.querySelector?.(".paa-meta");
      const button = state.overlay.querySelector?.(".paa-card__button--primary");
      if (meta) {
        meta.textContent = copied
          ? "복사됨 · Ctrl+V로 붙여넣으세요"
          : "보안 입력칸은 직접 입력해야 합니다";
      }
      if (button) {
        button.textContent = copied ? "복사됨" : "다시 복사";
      }
    }

    return copied;
  }

  async function copyText(value) {
    const text = ContentApp.toSafeText(value);
    try {
      if (globalScope.navigator?.clipboard?.writeText) {
        await globalScope.navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fall through to the user-gesture based copy path.
    }

    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("aria-hidden", "true");
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    helper.style.pointerEvents = "none";
    document.body?.appendChild(helper);
    helper.select();

    try {
      return document.execCommand?.("copy") === true;
    } catch {
      return false;
    } finally {
      helper.remove();
    }
  }

  function fillRelatedFields() {
    const fields = state.fillAllFields?.length
      ? state.fillAllFields
      : state.activeSuggestion?.relatedFields || [];
    if (!fields.length) {
      return 0;
    }

    const filled = fillEmptyFields(fields);
    showDoneState(filled);
    return filled;
  }

  function showDoneState(count) {
    const card = state.overlay;
    if (!card || card.hidden) {
      hideOverlay();
      return;
    }

    state.activeSuggestion = null;
    card.dataset.state = "done";
    const icon = card.querySelector(".paa-mark");
    icon?.replaceChildren(createIcon("check"));
    const preview = card.querySelector(".paa-card__preview");
    const meta = card.querySelector(".paa-meta");
    if (preview) {
      preview.textContent = `${count}칸을 채웠어요`;
    }
    if (meta) {
      meta.textContent = "제출 전에 내용을 한 번 확인해 주세요";
    }
    window.clearTimeout(state.overlayHideTimer);
    state.overlayHideTimer = window.setTimeout(() => hideOverlay(), 1600);
  }

  function assignValue(element, value, fieldType = null) {
    const normalizedValue = ContentApp.normalizeElementValue(element, value, fieldType);
    if (normalizedValue != null) {
      setFieldValue(element, normalizedValue);
    }
  }

  function setFieldValue(element, value) {
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;

    if (valueSetter) {
      valueSetter.call(element, value);
    } else {
      element.value = value;
    }

    // Our own synthetic events must not re-run suggestion logic mid-fill.
    state.programmaticFill = true;
    try {
      dispatchValueEvents(element, value);
    } finally {
      state.programmaticFill = false;
    }
    flashFilledState(element);
  }

  function dispatchValueEvents(element, value) {
    const EventConstructor = globalScope.Event || Event;

    // Framework-controlled inputs normally react to input/change. A number of
    // older identity and recruitment forms advance their UI only from keyup,
    // even though the value itself has already changed.
    try {
      const InputEventConstructor = globalScope.InputEvent;
      if (typeof InputEventConstructor === "function") {
        element.dispatchEvent(new InputEventConstructor("input", {
          bubbles: true,
          composed: true,
          data: value,
          inputType: "insertText"
        }));
      } else {
        element.dispatchEvent(new EventConstructor("input", { bubbles: true, composed: true }));
      }
    } catch {
      element.dispatchEvent(new EventConstructor("input", { bubbles: true, composed: true }));
    }

    if (!(element instanceof HTMLSelectElement)) {
      try {
        const KeyboardEventConstructor = globalScope.KeyboardEvent;
        if (typeof KeyboardEventConstructor === "function") {
          element.dispatchEvent(new KeyboardEventConstructor("keyup", {
            bubbles: true,
            composed: true,
            key: value.slice(-1) || "Unidentified"
          }));
        } else {
          element.dispatchEvent(new EventConstructor("keyup", { bubbles: true, composed: true }));
        }
      } catch {
        element.dispatchEvent(new EventConstructor("keyup", { bubbles: true, composed: true }));
      }
    }

    element.dispatchEvent(new EventConstructor("change", { bubbles: true, composed: true }));
  }

  function hideOverlay() {
    state.activeSuggestion = null;
    window.clearTimeout(state.fillAllTimer);
    window.clearTimeout(state.overlayHideTimer);
    state.fillAllFields = [];
    stopOverlayTracking();
    state.overlayCurrentX = null;
    state.overlayCurrentY = null;
    state.overlayTargetX = null;
    state.overlayTargetY = null;
    clearTargetHighlight();
    if (state.overlay) {
      state.overlay.hidden = true;
      state.overlay.style.display = "none";
    }
    hideOverlayHost();
  }

  function setTargetHighlight(element) {
    if (state.highlightedElement === element) {
      return;
    }

    clearTargetHighlight();
    state.highlightedElement = element;
    element.setAttribute("data-paa-active", "true");
  }

  function clearTargetHighlight() {
    if (!state.highlightedElement) {
      return;
    }

    state.highlightedElement.removeAttribute("data-paa-active");
    state.highlightedElement = null;
  }

  function flashFilledState(element) {
    if (!(element instanceof HTMLElement)) {
      return;
    }

    element.setAttribute("data-paa-filled", "true");
    window.setTimeout(() => {
      element.removeAttribute("data-paa-filled");
    }, 900);
  }

  // Used by the popup's "이 페이지 채우기" action through chrome.scripting.
  function findPageFillableFields() {
    const profile = state.settings?.profile;
    if (ContentApp.siteExcluded || !profile || !document.body) {
      return [];
    }

    try {
      return ContentApp.inferRelatedFields(document.body, profile);
    } catch {
      return [];
    }
  }

  function getPageStatus() {
    const fields = findPageFillableFields();
    return {
      alive: ContentApp.__controller?.isCurrentInstance?.() === true,
      count: fields.length,
      types: Array.from(fields, (field) => field.fieldType)
    };
  }

  function fillPageFields() {
    const filled = fillEmptyFields(findPageFillableFields());
    hideOverlay();
    return filled;
  }

  function fillEmptyFields(fields) {
    const snapshot = [];
    let filled = 0;
    for (const field of fields) {
      if (!field.element?.isConnected || ContentApp.hasUserValue?.(field.element)) {
        continue;
      }
      if (fillField(field.element, field.value, field.fieldType, snapshot) > 0) {
        filled += 1;
      }
    }

    if (snapshot.length) {
      state.lastFillSnapshot = snapshot;
    }
    return filled;
  }

  function undoLastFill() {
    const snapshot = state.lastFillSnapshot;
    if (!Array.isArray(snapshot) || !snapshot.length) {
      return 0;
    }

    let restored = 0;
    for (const item of snapshot) {
      if (!item.element?.isConnected) {
        continue;
      }
      setFieldValue(item.element, item.value);
      restored += 1;
    }
    state.lastFillSnapshot = null;
    hideHotkeyHud();
    return restored;
  }

  function showHotkeyHud(count) {
    hideHotkeyHud();
    if (!document.documentElement) {
      return;
    }

    const host = document.createElement("div");
    host.setAttribute("data-paa-hud", "true");
    host.style.cssText = [
      "all: initial !important",
      "position: fixed !important",
      "inset: 0 !important",
      "pointer-events: none !important",
      "z-index: 2147483647 !important"
    ].join(";");

    let shadow = null;
    try {
      shadow = host.attachShadow({ mode: "closed" });
    } catch {
      shadow = null;
    }

    const mount = shadow || host;
    const style = document.createElement("style");
    style.textContent = HUD_CSS;

    const hud = document.createElement("div");
    hud.className = "paa-hud";
    hud.setAttribute("role", "status");

    const kbd = document.createElement("span");
    kbd.className = "paa-hud__kbd";
    kbd.textContent = "Alt+Shift+F";

    const msg = document.createElement("span");
    msg.textContent = count > 0 ? `${count}칸을 한 번에 채웠어요` : "채울 빈칸이 없어요";

    hud.append(kbd, msg);
    if (count > 0 && state.lastFillSnapshot?.length) {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "paa-hud__undo";
      undoBtn.textContent = "되돌리기";
      undoBtn.addEventListener("click", () => undoLastFill());
      hud.appendChild(undoBtn);
    }

    mount.append(style, hud);
    document.documentElement.appendChild(host);
    state.hudRoot = host;
    state.hudTimer = window.setTimeout(() => hideHotkeyHud(), 3800);
  }

  function hideHotkeyHud() {
    window.clearTimeout(state.hudTimer);
    state.hudTimer = null;
    state.hudRoot?.remove();
    state.hudRoot = null;
  }

  Object.assign(ContentApp, {
    findPageFillableFields,
    getPageStatus,
    fillPageFields,
    undoLastFill,
    showHotkeyHud,
    hideHotkeyHud,
    renderOverlay,
    ensureOverlay,
    destroyOverlay,
    removeLegacyOverlayRoots,
    preserveInputFocus,
    calculateOverlayPosition,
    syncOverlayTargetPosition,
    applyOverlayPosition,
    startOverlayTracking,
    smoothFollow,
    stopOverlayTracking,
    fillSuggestedValue,
    fillField,
    isSecureKeyboardField,
    prepareSecurePaste,
    copyText,
    fillRelatedFields,
    assignValue,
    dispatchValueEvents,
    hideOverlay,
    setTargetHighlight,
    clearTargetHighlight,
    flashFilledState
  });
})(globalThis);
