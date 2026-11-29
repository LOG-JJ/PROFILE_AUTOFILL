(function initContentChoice(globalScope) {
  const ContentApp = globalScope.ProfileAutofillContent || (globalScope.ProfileAutofillContent = {});
  const { state } = ContentApp;

  const ACTION_SELECTOR = [
    "button",
    "a[href]",
    "input[type='button']",
    "input[type='submit']",
    "[role='button']",
    "[onclick]"
  ].join(", ");

  const CHOICE_FIELD_TYPES = ["carrier"];

  function queueChoiceSuggestion(delay = 180) {
    window.clearTimeout(state.choiceSuggestionTimer);
    state.choiceSuggestionTimer = window.setTimeout(() => {
      showBestChoiceSuggestion();
    }, delay);
  }

  function showBestChoiceSuggestion() {
    if (
      !state.settings?.enableSuggestions ||
      !isCarrierChoicePage()
    ) {
      return false;
    }

    if (state.activeElement && ContentApp.isFillableElement?.(state.activeElement)) {
      return false;
    }

    if (state.activeSuggestion?.kind === "choice" && isValidChoiceSuggestion(state.activeSuggestion)) {
      ContentApp.syncOverlayTargetPosition?.(state.activeSuggestion.element);
      return true;
    }

    const suggestion = findBestChoiceSuggestion();
    if (!suggestion) {
      if (state.activeSuggestion?.kind === "choice") {
        ContentApp.hideOverlay?.();
      }
      return false;
    }

    renderChoiceSuggestion(suggestion);
    return true;
  }

  function renderChoiceSuggestion(suggestion) {
    state.activeElement = suggestion.element;
    state.activeSuggestion = suggestion;
    ContentApp.renderOverlay?.(suggestion, suggestion.element);
  }

  function inferChoiceSuggestion(target) {
    if (
      !state.settings?.enableSuggestions ||
      !isCarrierChoicePage()
    ) {
      return null;
    }

    const actionTarget = getClosestActionTarget(target);
    if (!actionTarget || !isVisibleActionTarget(actionTarget)) {
      return null;
    }

    const suggestions = CHOICE_FIELD_TYPES
      .map((fieldType) => buildChoiceSuggestionForTarget(actionTarget, fieldType))
      .filter(Boolean);

    suggestions.sort((left, right) => right.score - left.score);

    return suggestions[0] || null;
  }

  function findBestChoiceSuggestion() {
    const suggestions = CHOICE_FIELD_TYPES.flatMap((fieldType) => findChoiceSuggestions(fieldType));

    return suggestions
      .filter((suggestion) => !state.dismissedChoiceSuggestionKeys.has(suggestion.choiceKey))
      .sort((left, right) => right.score - left.score)[0] || null;
  }

  function findChoiceSuggestions(fieldType) {
    if (!shouldScanChoiceFieldType(fieldType)) {
      return [];
    }

    const profileValue = ContentApp.getProfileValueForField(fieldType, state.settings.profile);
    if (!profileValue) {
      return [];
    }

    return getVisibleActionTargets(document)
      .map((target) => buildChoiceSuggestionForTarget(target, fieldType, profileValue))
      .filter(Boolean);
  }

  function buildChoiceSuggestionForTarget(target, fieldType, explicitProfileValue = null) {
    if (!shouldScanChoiceFieldType(fieldType)) {
      return null;
    }

    const profileValue = explicitProfileValue || ContentApp.getProfileValueForField(fieldType, state.settings.profile);
    if (!profileValue) {
      return null;
    }

    const rawText = readChoiceTargetText(target);
    if (!isPlausibleChoiceTarget(target, rawText)) {
      return null;
    }

    const canonicalValue = ContentApp.getCanonicalFieldValue(fieldType, profileValue);
    if (!isChoiceTargetCompatible(fieldType, canonicalValue, rawText)) {
      return null;
    }

    const aliases = ContentApp.expandAliasTokens(fieldType, canonicalValue, profileValue);
    const textScore = scoreChoiceTextMatch(rawText, aliases, canonicalValue);
    if (textScore <= 0) {
      return null;
    }

    const contextScore = scoreChoiceContext(fieldType, target);
    if (contextScore <= 0) {
      return null;
    }

    return {
      kind: "choice",
      element: target,
      fieldType,
      rawValue: profileValue,
      value: canonicalValue,
      previewText: `${ContentApp.LABELS[fieldType]}: ${canonicalValue}`,
      actionLabel: "선택",
      relatedFields: [],
      choiceKey: buildChoiceKey(fieldType, canonicalValue, target),
      score: textScore + contextScore
    };
  }

  function shouldScanChoiceFieldType(fieldType) {
    if (fieldType !== "carrier") {
      return false;
    }

    return isCarrierChoicePage();
  }

  function isCarrierChoicePage() {
    const host = ContentApp.toSafeText(globalScope.location?.hostname).toLowerCase();
    const path = ContentApp.toSafeText(globalScope.location?.pathname).toLowerCase();
    const normalizedPageText = ContentApp.normalizeLooseToken(readChoiceScopeText(document.body).slice(0, 1200));

    if ((host === "kmcert.com" || host.endsWith(".kmcert.com")) && /kmcis|simplecert/.test(path)) {
      return true;
    }

    return /(통신사를선택|이용중인통신사|가입통신사|휴대폰본인인증|휴대폰본인확인|pass인증|mobilecarrier|carrierselect)/.test(normalizedPageText);
  }

  function isValidChoiceSuggestion(suggestion) {
    return Boolean(
      suggestion?.element?.isConnected &&
      isVisibleActionTarget(suggestion.element) &&
      !state.dismissedChoiceSuggestionKeys.has(suggestion.choiceKey)
    );
  }

  function getVisibleActionTargets(root) {
    return Array.from(root.querySelectorAll(ACTION_SELECTOR))
      .filter((target) => isVisibleActionTarget(target))
      .filter((target, index, targets) => {
        return !targets.some((otherTarget, otherIndex) => {
          return otherIndex !== index &&
            otherTarget.contains(target) &&
            normalizeChoiceText(readChoiceTargetText(otherTarget)) === normalizeChoiceText(readChoiceTargetText(target));
        });
      });
  }

  function getClosestActionTarget(target) {
    if (!(target instanceof Element)) {
      return null;
    }

    return target.closest(ACTION_SELECTOR);
  }

  function isVisibleActionTarget(target) {
    if (!(target instanceof HTMLElement)) {
      return false;
    }

    if (target.matches(":disabled") || target.getAttribute("aria-disabled") === "true") {
      return false;
    }

    if (!ContentApp.isElementVisible?.(target)) {
      return false;
    }

    const rect = target.getBoundingClientRect();
    return rect.width >= 24 && rect.height >= 18;
  }

  function isPlausibleChoiceTarget(target, rawText) {
    const normalizedText = normalizeChoiceText(rawText);
    if (!normalizedText) {
      return false;
    }

    if (normalizedText.length > 80) {
      return false;
    }

    if (target.closest("#profile-autofill-assistant-root")) {
      return false;
    }

    return true;
  }

  function readChoiceTargetText(target) {
    const fragments = [];
    const addText = (value) => {
      const text = ContentApp.toSafeText(value).replace(/\s+/g, " ").trim();
      if (text && !fragments.includes(text)) {
        fragments.push(text);
      }
    };

    addText(target.innerText || target.textContent);
    addText(target.getAttribute?.("aria-label"));
    addText(target.getAttribute?.("title"));
    addText(target.getAttribute?.("name"));
    addText(target.getAttribute?.("id"));
    addText(target.getAttribute?.("value"));

    if (target.dataset) {
      for (const value of Object.values(target.dataset)) {
        addText(value);
      }
    }

    for (const image of Array.from(target.querySelectorAll?.("img[alt]") || [])) {
      addText(image.getAttribute("alt"));
    }

    return fragments.join(" ");
  }

  function normalizeChoiceText(value) {
    return ContentApp.toSafeText(value).replace(/\s+/g, " ").trim();
  }

  function scoreChoiceTextMatch(rawText, aliases, canonicalValue) {
    const normalizedText = ContentApp.normalizeLooseToken(rawText);
    const normalizedCanonical = ContentApp.normalizeLooseToken(canonicalValue);
    let score = 0;

    if (normalizedText === normalizedCanonical) {
      score += 60;
    } else if (normalizedText.startsWith(normalizedCanonical) || normalizedText.endsWith(normalizedCanonical)) {
      score += 44;
    } else if (normalizedText.includes(normalizedCanonical)) {
      score += 32;
    }

    for (const alias of aliases) {
      if (!doesChoiceTextContainAlias(rawText, alias)) {
        continue;
      }

      const normalizedAlias = ContentApp.normalizeLooseToken(alias);
      score = Math.max(score, normalizedAlias === normalizedCanonical ? 50 : 38);
      if (normalizedText === normalizedAlias) {
        score += 8;
      }
    }

    return score;
  }

  function doesChoiceTextContainAlias(rawText, alias) {
    const normalizedAlias = ContentApp.normalizeLooseToken(alias);
    const normalizedText = ContentApp.normalizeLooseToken(rawText);
    if (!normalizedAlias || !normalizedText) {
      return false;
    }

    const rawWords = getRawChoiceWords(rawText);
    if (/^[a-z0-9]+$/.test(normalizedAlias) && normalizedAlias.length <= 5) {
      if (normalizedAlias.length === 1) {
        return false;
      }

      return rawWords.some((word) => word === normalizedAlias || word.startsWith(normalizedAlias));
    }

    if (normalizedAlias === "male" || normalizedAlias === "female") {
      return rawWords.includes(normalizedAlias);
    }

    return normalizedText.includes(normalizedAlias);
  }

  function getRawChoiceWords(rawText) {
    return ContentApp.toSafeText(rawText)
      .toLowerCase()
      .split(/[^a-z0-9+]+/)
      .map((word) => word.trim())
      .filter(Boolean);
  }

  function isChoiceTargetCompatible(fieldType, canonicalValue, rawText) {
    if (fieldType !== "carrier") {
      return true;
    }

    const targetIsMvno = isMvnoText(canonicalValue);
    const candidateIsMvno = isMvnoText(rawText);
    return targetIsMvno === candidateIsMvno;
  }

  function isMvnoText(value) {
    return /(알뜰폰|mvno|budgetphone|budgetmobile)/.test(ContentApp.normalizeLooseToken(value));
  }

  function scoreChoiceContext(fieldType, target) {
    const scope = findChoiceContextScope(target);
    const scopeText = readChoiceScopeText(scope);
    const normalizedScope = ContentApp.normalizeLooseToken(scopeText);
    let score = 0;
    const visibleChoiceCount = countChoiceOptionsInScope(fieldType, scope);

    if (fieldType === "carrier") {
      const hasCarrierContext = /(통신사|이동통신|휴대폰인증|본인인증|휴대폰본인확인|pass|carrier|telecom|mobileprovider|mobileauthentication)/.test(normalizedScope);
      if (visibleChoiceCount < 3) {
        return 0;
      }

      if (!hasCarrierContext) {
        return 0;
      }

      score += 36;
      score += 24;
    }

    if (fieldType === "gender") {
      const hasGenderContext = /(성별|gender|sex)/.test(normalizedScope);
      if (visibleChoiceCount < 2) {
        return 0;
      }

      if (!hasGenderContext) {
        return 0;
      }

      score += 36;
      score += 24;
    }

    return score;
  }

  function findChoiceContextScope(target) {
    let current = target.parentElement;
    let best = target.parentElement || document.body;
    let depth = 0;

    while (current && current !== document.body && depth < 7) {
      const controls = current.querySelectorAll(ACTION_SELECTOR).length;
      const text = readChoiceScopeText(current);
      if ((controls >= 2 && controls <= 18) || /(통신사|이동통신|휴대폰|본인인증|성별|gender|carrier|telecom)/i.test(text)) {
        best = current;
      }

      current = current.parentElement;
      depth += 1;
    }

    return best || document.body;
  }

  function readChoiceScopeText(scope) {
    if (!(scope instanceof Element)) {
      return "";
    }

    return ContentApp.toSafeText(scope.innerText || scope.textContent)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1400);
  }

  function countChoiceOptionsInScope(fieldType, scope) {
    const groups = ContentApp.SELECT_VALUE_ALIASES[fieldType];
    if (!groups || !(scope instanceof Element)) {
      return 0;
    }

    const matchedValues = new Set();
    const candidates = getVisibleActionTargets(scope);

    for (const [canonical, aliases] of Object.entries(groups)) {
      const expandedAliases = ContentApp.expandAliasTokens(fieldType, canonical, canonical);
      for (const candidate of candidates) {
        const text = readChoiceTargetText(candidate);
        if (!isChoiceTargetCompatible(fieldType, canonical, text)) {
          continue;
        }

        if (expandedAliases.some((alias) => doesChoiceTextContainAlias(text, alias)) || aliases.some((alias) => doesChoiceTextContainAlias(text, alias))) {
          matchedValues.add(canonical);
          break;
        }
      }
    }

    return matchedValues.size;
  }

  function activateChoiceTarget(target) {
    const actionTarget = getClosestActionTarget(target) || target;
    if (!isVisibleActionTarget(actionTarget)) {
      return false;
    }

    dispatchMouseSequence(actionTarget);
    return true;
  }

  function dispatchMouseSequence(target) {
    const eventOptions = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window
    };

    for (const eventName of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      const EventConstructor = eventName.startsWith("pointer") && typeof PointerEvent === "function"
        ? PointerEvent
        : MouseEvent;
      target.dispatchEvent(new EventConstructor(eventName, eventOptions));
    }

    target.click();
  }

  function dismissActiveChoiceSuggestion() {
    if (state.activeSuggestion?.kind !== "choice" || !state.activeSuggestion.choiceKey) {
      return;
    }

    state.dismissedChoiceSuggestionKeys.add(state.activeSuggestion.choiceKey);
  }

  function isChoiceElementEventTarget(eventTarget, choiceElement = state.activeSuggestion?.element) {
    return Boolean(
      choiceElement instanceof Element &&
      eventTarget instanceof Node &&
      choiceElement.contains(eventTarget)
    );
  }

  function buildChoiceKey(fieldType, canonicalValue, target) {
    const signature = [
      target.id,
      target.getAttribute?.("name"),
      target.getAttribute?.("href"),
      ContentApp.normalizeLooseToken(readChoiceTargetText(target)).slice(0, 80)
    ]
      .filter(Boolean)
      .join("|");

    return [
      globalScope.location?.origin || "",
      globalScope.location?.pathname || "",
      fieldType,
      ContentApp.normalizeLooseToken(canonicalValue),
      signature
    ].join("::");
  }

  Object.assign(ContentApp, {
    queueChoiceSuggestion,
    showBestChoiceSuggestion,
    renderChoiceSuggestion,
    inferChoiceSuggestion,
    findBestChoiceSuggestion,
    findChoiceSuggestions,
    buildChoiceSuggestionForTarget,
    shouldScanChoiceFieldType,
    isCarrierChoicePage,
    isValidChoiceSuggestion,
    getVisibleActionTargets,
    getClosestActionTarget,
    isVisibleActionTarget,
    isPlausibleChoiceTarget,
    readChoiceTargetText,
    normalizeChoiceText,
    scoreChoiceTextMatch,
    doesChoiceTextContainAlias,
    getRawChoiceWords,
    isChoiceTargetCompatible,
    isMvnoText,
    scoreChoiceContext,
    findChoiceContextScope,
    readChoiceScopeText,
    countChoiceOptionsInScope,
    activateChoiceTarget,
    dispatchMouseSequence,
    dismissActiveChoiceSuggestion,
    isChoiceElementEventTarget,
    buildChoiceKey
  });
})(globalThis);
