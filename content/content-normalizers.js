(function initContentNormalizers(globalScope) {
  const ContentApp = globalScope.ProfileAutofillContent || (globalScope.ProfileAutofillContent = {});
  const { KNOWN_PHONE_PREFIXES } = ContentApp;
  const NON_PHONE_FIELD_HINT = /(?:name|birth|dob|resident|rrn|jumin|email|e-?mail|address|addr|postcode|zipcode|gender|carrier|captcha|verification|otp|이름|성명|생년월일|주민|성별|통신사|이메일|주소|우편|인증번호|보안문자)/i;

  function normalizeValueForField(fieldType, value, element = ContentApp.state.activeElement) {
    if (fieldType === "phone") {
      return normalizePhoneValueForElement(element, value);
    }

    if (fieldType === "email") {
      return normalizeEmailValueForElement(element, value);
    }

    if (fieldType === "birthDate") {
      return ContentApp.normalizeBirthDateValueForElement(element, value);
    }

    if (fieldType === "residentRegistrationDigit") {
      return ContentApp.normalizeResidentRegistrationDigit(value);
    }

    if (fieldType === "carrier" || fieldType === "gender") {
      return getCanonicalFieldValue(fieldType, value);
    }

    return value;
  }

  function normalizePhoneValueForElement(element, rawValue) {
    const group = getSegmentedFieldGroup(element, "phone");
    if (group) {
      return getPhoneSegmentValues(group, rawValue)?.[group.indexOf(element)] ?? null;
    }

    const digits = ContentApp.normalizePhoneNumber(rawValue);
    if (element instanceof HTMLSelectElement) {
      const option = Array.from(element.options).find((option) => option.value === digits && !isDisabledOption(option));
      return option?.value ?? null;
    }
    return digits;
  }

  function getPhoneSegmentValues(group, rawValue) {
    const digits = ContentApp.normalizePhoneNumber(rawValue);
    const segmentLengths = getPhoneSegmentLengths(group, digits);
    const segments = group.map((_, index) => slicePhoneSegment(digits, segmentLengths, index));

    const prefix = group[0];
    if (!(prefix instanceof HTMLSelectElement)) {
      return segments;
    }

    if (segments.some((segment, index) => {
      const maxLength = getElementMaxLength(group[index]);
      return !segment || (maxLength > 0 && segment.length > maxLength);
    }) || segments.join("") !== digits) {
      return null;
    }

    const option = findPhonePrefixOption(prefix, segments[0]);
    return option ? [option.value, ...segments.slice(1)] : null;
  }

  function slicePhoneSegment(digits, segmentLengths, targetIndex) {
    const consumedPrefix = segmentLengths
      .slice(0, targetIndex)
      .reduce((total, length) => total + Math.max(length, 0), 0);
    const reservedSuffix = segmentLengths
      .slice(targetIndex + 1)
      .reduce((total, length) => total + Math.max(length, 0), 0);
    const sliceEnd = reservedSuffix > 0
      ? Math.max(consumedPrefix, digits.length - reservedSuffix)
      : digits.length;

    let segment = digits.slice(consumedPrefix, sliceEnd);
    const targetLength = segmentLengths[targetIndex];

    if (targetLength > 0) {
      segment = segment.slice(0, targetLength);
    }

    return segment;
  }

  function getPhoneSegmentLengths(group, digits) {
    if (group.length === 2 && group[0] instanceof HTMLSelectElement) {
      return [estimatePhoneSegmentLength(group[0], 0, group), 0];
    }

    const lengths = group.map((control, index) => estimatePhoneSegmentLength(control, index, group));
    if (group.length !== 3) {
      return lengths;
    }

    const totalLength = digits.length;
    if (lengths[0] <= 0) {
      lengths[0] = 3;
    }
    if (lengths[2] <= 0) {
      lengths[2] = 4;
    }
    const middleLength = totalLength - lengths[0] - lengths[2];
    if (middleLength > 0) {
      lengths[1] = middleLength;
    }

    return lengths;
  }

  function shouldUseSegmentedPhoneValue(group) {
    const [first, ...rest] = group;
    if (rest.some((control) => control instanceof HTMLSelectElement)) {
      return false;
    }

    if (!(first instanceof HTMLSelectElement) || rest.length >= 2) {
      return true;
    }

    const [element] = rest;
    const maxLength = getElementMaxLength(element);
    const placeholderDigits = ContentApp.normalizePhoneNumber(element.placeholder || "");

    if (maxLength > 0) {
      return maxLength <= 8;
    }

    if (placeholderDigits.length > 0) {
      return placeholderDigits.length <= 8;
    }

    const currentDigits = ContentApp.normalizePhoneNumber(element.value || "");
    if (currentDigits.length > 0 && currentDigits.length <= 8) {
      return true;
    }

    const hintText = [
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label")
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    if (/tail|last|middle|suffix|뒤|뒷|국번|번호2|번호3/.test(hintText)) {
      return true;
    }

    return false;
  }

  function getPhoneControlGroup(element) {
    const scope = findPhoneGroupScope(element);
    if (!scope) {
      return null;
    }

    const visibleControls = Array.from(scope.querySelectorAll("input, select"))
      .filter((control) => ContentApp.isElementVisible(control));
    const eligibleControls = visibleControls.filter(isPhoneGroupControl);
    // A phone label on a whole identity form does not make its name and birth
    // inputs phone segments. In a mixed scope, only adjacent inputs explicitly
    // identified as phone parts may be filled together.
    const mixedScope = hasNonPhoneGroupContext(scope, eligibleControls);
    const scopeText = [
      scope.innerText || scope.textContent,
      ...eligibleControls.flatMap((control) => [
        control.name,
        control.id,
        control.placeholder,
        control.getAttribute("aria-label")
      ])
    ].filter(Boolean).join(" ").toLowerCase();
    const hasPhoneContext = /phone|mobile|tel|contact|휴대폰|휴대전화|전화|연락처|핸드폰/.test(scopeText);
    const controls = hasPhoneContext && !mixedScope && eligibleControls.length >= 2 && eligibleControls.length <= 4
      ? eligibleControls
      : eligibleControls.filter((control) => isExplicitPhoneGroupControl(control));

    if (!controls.includes(element) || controls.length < 2 || controls.length > 4) {
      return null;
    }

    if (mixedScope) {
      const start = visibleControls.indexOf(controls[0]);
      if (start < 0 || controls.some((control, index) => visibleControls[start + index] !== control)) {
        return null;
      }
    }

    return hasPhoneSegmentEvidence(scope, controls) ? controls : null;
  }

  function hasPhoneSegmentEvidence(scope, controls) {
    const hints = controls.map((control) => [
      control.name,
      control.id,
      control.placeholder,
      control.getAttribute("aria-label")
    ].filter(Boolean).join(" "));
    if (hints.some((hint) => /confirm|confirmation|verify|retype|repeat|check|확인|재입력/i.test(hint))) {
      return false;
    }

    const lengths = controls.map(getElementMaxLength);
    const totalLength = lengths.reduce((total, length) => total + length, 0);
    if (lengths.every((length) => length > 0 && length <= 8) && totalLength >= 9 && totalLength <= 13) {
      return true;
    }

    if (controls.some((control) => control instanceof HTMLSelectElement && isPhonePrefixControl(control))) {
      return true;
    }

    if (hints.every((hint) => /(?:phone|mobile|tel|contact|전화|번호).*(?:[1-4]|prefix|middle|tail|head|first|last|start|end)/i.test(hint))) {
      return true;
    }

    const scopeText = scope.innerText || scope.textContent || "";
    return controls.length >= 3 && /[-–][^-–]*[-–]/.test(scopeText);
  }

  function hasNonPhoneGroupContext(scope, controls) {
    const context = [
      scope.innerText || scope.textContent,
      ...controls.flatMap((control) => [
        control.name,
        control.id,
        control.placeholder,
        control.getAttribute("aria-label"),
        control.getAttribute("autocomplete")
      ])
    ].filter(Boolean).join(" ");

    if (NON_PHONE_FIELD_HINT.test(context)) {
      return true;
    }

    return controls.some((control) =>
      control instanceof HTMLInputElement && ["date", "email"].includes(control.type)
    );
  }

  function isPhoneGroupControl(control) {
    if (control instanceof HTMLSelectElement) {
      return isPhonePrefixControl(control);
    }

    if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)) {
      return false;
    }

    return !new Set(["hidden", "password", "file", "submit", "button", "checkbox", "radio", "reset"]).has(control.type);
  }

  function isExplicitPhoneGroupControl(control) {
    if (control instanceof HTMLSelectElement) {
      return isPhonePrefixControl(control);
    }

    const context = [
      control.name,
      control.id,
      control.placeholder,
      control.getAttribute("aria-label")
    ].filter(Boolean).join(" ");
    return !NON_PHONE_FIELD_HINT.test(context) &&
      /phone|mobile|tel|contact|휴대폰|휴대전화|전화|연락처|핸드폰/i.test(context);
  }

  function findPhoneGroupScope(element) {
    let current = element?.parentElement;

    while (current && current !== document.body) {
      const controls = Array.from(current.querySelectorAll("input, select"))
        .filter((control) => ContentApp.isElementVisible(control));
      const text = (current.innerText || current.textContent || "").toLowerCase();
      const looksPhoneContainer = /phone|mobile|tel|휴대폰|전화|연락처|핸드폰/.test(text);

      if (controls.length >= 2 && controls.length <= 5 && looksPhoneContainer) {
        return current;
      }

      current = current.parentElement;
    }

    return element?.form || element?.parentElement;
  }

  function isPhoneRelatedControl(control) {
    if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement)) {
      return false;
    }

    if (control instanceof HTMLInputElement) {
      const blockedTypes = new Set(["hidden", "password", "file", "submit", "button", "checkbox", "radio"]);
      if (blockedTypes.has(control.type)) {
        return false;
      }
    }

    return ContentApp.inferFieldType(control) === "phone" || isPhonePrefixControl(control);
  }

  function isPhonePrefixControl(control) {
    if (control instanceof HTMLSelectElement) {
      return Array.from(control.options).some(getPhoneOptionPrefix);
    }

    if (!(control instanceof HTMLInputElement)) {
      return false;
    }

    const digits = ContentApp.normalizePhoneNumber(control.value || control.placeholder);
    if (isKnownPhonePrefixDigits(digits)) {
      return true;
    }

    const maxLength = getElementMaxLength(control);
    return Boolean(maxLength && maxLength <= 4 && ContentApp.inferFieldType(control) === "phone");
  }

  function getPhoneOptionPrefix(option) {
    const labelDigits = ContentApp.normalizePhoneNumber(option.textContent);
    if (isKnownPhonePrefixDigits(labelDigits)) {
      return labelDigits;
    }

    const valueDigits = ContentApp.normalizePhoneNumber(option.value);
    return isKnownPhonePrefixDigits(valueDigits) ? valueDigits : "";
  }

  function findPhonePrefixOption(select, digits) {
    const selected = select.options[select.selectedIndex];
    if (selected && getPhoneOptionPrefix(selected) === digits && !isDisabledOption(selected)) {
      return selected;
    }

    if (select.matches(":disabled")) {
      return null;
    }

    return Array.from(select.options).find((option) => getPhoneOptionPrefix(option) === digits && !isDisabledOption(option));
  }

  function isDisabledOption(option) {
    return option.disabled || Boolean(option.closest("optgroup[disabled]"));
  }

  function estimatePhoneSegmentLength(control, index, group) {
    if (control instanceof HTMLSelectElement) {
      const prefix = Array.from(control.options).map(getPhoneOptionPrefix).find(Boolean);
      return prefix?.length || 0;
    }

    const maxLength = getElementMaxLength(control);
    if (maxLength > 0) {
      return maxLength;
    }

    const placeholderDigits = ContentApp.normalizePhoneNumber(control.placeholder || "");
    if (placeholderDigits.length >= 2 && placeholderDigits.length <= 8) {
      return placeholderDigits.length;
    }

    if (index === 0 && group.length > 1 && ContentApp.inferFieldType(control) === "phone") {
      return 3;
    }

    return 0;
  }

  function isKnownPhonePrefixDigits(digits) {
    return KNOWN_PHONE_PREFIXES.has(ContentApp.toSafeText(digits));
  }

  function normalizeEmailValueForElement(element, rawValue) {
    const email = ContentApp.toSafeText(rawValue).trim();
    const atIndex = email.lastIndexOf("@");
    if (atIndex <= 0 || atIndex === email.length - 1) {
      return email;
    }

    const group = getEmailControlGroup(element);
    if (!group || group.length <= 1) {
      return email;
    }

    const localPart = email.slice(0, atIndex);
    const domain = email.slice(atIndex + 1);
    const targetIndex = group.indexOf(element);
    if (targetIndex < 0) {
      return email;
    }

    if (group.length === 2) {
      return targetIndex === 0
        ? localPart
        : normalizeEmailDomainControlValue(element, domain);
    }

    const dotIndex = domain.lastIndexOf(".");
    const domainName = dotIndex > 0 ? domain.slice(0, dotIndex) : domain;
    const topLevelDomain = dotIndex > 0 ? domain.slice(dotIndex + 1) : "";
    return [localPart, domainName, topLevelDomain][targetIndex] ?? email;
  }

  function normalizeEmailDomainControlValue(element, domain) {
    if (!(element instanceof HTMLSelectElement)) {
      return domain;
    }

    const normalizedDomain = ContentApp.normalizeLooseToken(domain);
    const option = Array.from(element.options).find((candidate) => {
      const optionText = ContentApp.normalizeLooseToken(`${candidate.value || ""} ${candidate.textContent || ""}`);
      return optionText === normalizedDomain || optionText.includes(normalizedDomain);
    });
    return option ? option.value : element.value;
  }

  function getEmailControlGroup(element) {
    let current = element?.parentElement;
    let depth = 0;

    while (current && current !== document.body && depth < 6) {
      const controls = Array.from(current.querySelectorAll("input, select"))
        .filter((control) => ContentApp.isElementVisible(control) && isEmailGroupControl(control));
      const context = [
        current.innerText || current.textContent,
        ...controls.flatMap((control) => [
          control.name,
          control.id,
          control.placeholder,
          control.getAttribute("aria-label")
        ])
      ].filter(Boolean).join(" ").toLowerCase();
      const hasEmailContext = /email|e-mail|mail|이메일|메일/.test(context);
      const hasSplitHint = context.includes("@") || controls.some((control) => {
        return /(?:email|e-?mail|mail).*(?:1|2|3|id|local|domain|host|tld)|(?:domain|host|tld)/i.test([
          control.name,
          control.id,
          control.placeholder,
          control.getAttribute("aria-label")
        ].filter(Boolean).join(" "));
      });

      if (controls.includes(element) && controls.length >= 2 && controls.length <= 4 && hasEmailContext && hasSplitHint) {
        const textControls = controls.filter((control) => !(control instanceof HTMLSelectElement));
        const domainSelect = controls.find((control) => control instanceof HTMLSelectElement && isEmailDomainSelect(control));

        if (textControls.length >= 2) {
          const group = textControls.slice(0, 3);
          return group.includes(element) ? group : null;
        }

        if (textControls.length === 1 && domainSelect) {
          const group = [textControls[0], domainSelect];
          return group.includes(element) ? group : null;
        }
      }

      current = current.parentElement;
      depth += 1;
    }

    return null;
  }

  function isEmailGroupControl(control) {
    if (control instanceof HTMLSelectElement) {
      return isEmailDomainSelect(control);
    }

    if (!(control instanceof HTMLInputElement)) {
      return false;
    }

    return !new Set(["hidden", "password", "file", "submit", "button", "checkbox", "radio", "reset"]).has(control.type);
  }

  function isEmailDomainSelect(control) {
    if (!(control instanceof HTMLSelectElement)) {
      return false;
    }

    return Array.from(control.options).some((option) => {
      return /[a-z0-9-]+\.[a-z]{2,}/i.test(`${option.value || ""} ${option.textContent || ""}`);
    });
  }

  function getSegmentedFieldGroup(element, fieldType) {
    if (fieldType === "phone") {
      const group = getPhoneControlGroup(element);
      return group && shouldUseSegmentedPhoneValue(group) ? group : null;
    }

    if (fieldType === "email") {
      const group = getEmailControlGroup(element);
      return group && group.length > 1 ? group : null;
    }

    return null;
  }

  function getElementMaxLength(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return 0;
    }

    return Number.isInteger(element.maxLength) && element.maxLength > 0
      ? element.maxLength
      : 0;
  }

  function normalizeElementValue(element, value, explicitFieldType = null) {
    const fieldType = explicitFieldType || ContentApp.inferFieldType(element);

    if (fieldType === "phone") {
      return normalizePhoneValueForElement(element, value);
    }

    if (fieldType === "email") {
      return normalizeEmailValueForElement(element, value);
    }

    if (fieldType === "birthDate") {
      return ContentApp.normalizeBirthDateValueForElement(element, value);
    }

    if (fieldType === "residentRegistrationDigit") {
      return ContentApp.normalizeResidentRegistrationDigit(value);
    }

    if (element instanceof HTMLSelectElement) {
      return normalizeSelectValue(element, fieldType, value);
    }

    return value;
  }

  function hasMeaningfulSelectValue(element) {
    if (!(element instanceof HTMLSelectElement)) {
      return false;
    }

    const selectedOption = element.options[element.selectedIndex];
    if (!selectedOption || selectedOption.disabled) {
      return false;
    }

    const normalized = normalizeLooseToken(`${element.value || ""} ${selectedOption.textContent || ""}`);
    if (!normalized) {
      return false;
    }

    const placeholderTokens = ["select", "선택", "통신사", "성별", "carrier", "gender"];
    return !placeholderTokens.some((token) => normalized === normalizeLooseToken(token));
  }

  function normalizeSelectValue(element, fieldType, value) {
    const matchedValue = findMatchingSelectValue(element, fieldType, value);
    return matchedValue || element.value;
  }

  function findMatchingSelectValue(element, fieldType, value) {
    if (!(element instanceof HTMLSelectElement)) {
      return "";
    }

    const targetTokens = new Set(expandAliasTokens(fieldType, getCanonicalFieldValue(fieldType, value), value));
    if (targetTokens.size === 0) {
      return "";
    }

    for (const option of Array.from(element.options)) {
      const optionTokens = getOptionTokens(option, fieldType);
      if (optionTokens.some((token) => targetTokens.has(token))) {
        return option.value;
      }
    }

    return "";
  }

  function getCanonicalFieldValue(fieldType, value) {
    const groups = ContentApp.SELECT_VALUE_ALIASES[fieldType];
    const raw = ContentApp.toSafeText(value).trim();
    const normalized = normalizeLooseToken(raw);

    if (!groups || !normalized) {
      return raw;
    }

    let bestMatch = raw;
    let bestScore = 0;

    for (const [canonical, aliases] of Object.entries(groups)) {
      for (const alias of [canonical, ...aliases]) {
        const normalizedAlias = normalizeLooseToken(alias);
        if (!normalizedAlias) {
          continue;
        }

        if (normalized === normalizedAlias) {
          const score = 1000 + normalizedAlias.length;
          if (score > bestScore) {
            bestMatch = canonical;
            bestScore = score;
          }
          continue;
        }

        if (normalizedAlias.length >= 2 && normalized.includes(normalizedAlias)) {
          const score = normalizedAlias.length;
          if (score > bestScore) {
            bestMatch = canonical;
            bestScore = score;
          }
        }
      }
    }

    return bestMatch;
  }

  function getOptionTokens(option, fieldType) {
    return expandAliasTokens(
      fieldType,
      getCanonicalFieldValue(fieldType, `${option.value || ""} ${option.textContent || ""}`),
      `${option.value || ""} ${option.textContent || ""}`
    );
  }

  function expandAliasTokens(fieldType, canonicalValue, rawValue = "") {
    const groups = ContentApp.SELECT_VALUE_ALIASES[fieldType];
    const tokens = new Set();

    const addToken = (candidate) => {
      const normalized = normalizeLooseToken(candidate);
      if (normalized) {
        tokens.add(normalized);
      }
    };

    addToken(canonicalValue);
    addToken(rawValue);

    if (groups && groups[canonicalValue]) {
      for (const alias of groups[canonicalValue]) {
        addToken(alias);
      }
    }

    return Array.from(tokens);
  }

  function containsAlias(text, groups) {
    const normalizedText = normalizeLooseToken(text);
    if (!normalizedText) {
      return false;
    }

    return Object.entries(groups).some(([canonical, aliases]) => {
      return [canonical, ...aliases].some((alias) => normalizedText.includes(normalizeLooseToken(alias)));
    });
  }

  function normalizeLooseToken(value) {
    return ContentApp.toSafeText(value)
      .toLowerCase()
      .replace(/\s+/g, "")
      .replace(/[^a-z0-9\u3131-\u318e\uac00-\ud7a3+]/g, "");
  }

  Object.assign(ContentApp, {
    normalizeValueForField,
    normalizePhoneValueForElement,
    getPhoneSegmentValues,
    getPhoneSegmentLengths,
    shouldUseSegmentedPhoneValue,
    getPhoneControlGroup,
    findPhoneGroupScope,
    isPhoneRelatedControl,
    isPhonePrefixControl,
    estimatePhoneSegmentLength,
    isKnownPhonePrefixDigits,
    normalizeEmailValueForElement,
    getEmailControlGroup,
    isEmailGroupControl,
    isEmailDomainSelect,
    getSegmentedFieldGroup,
    getElementMaxLength,
    normalizeElementValue,
    hasMeaningfulSelectValue,
    normalizeSelectValue,
    findMatchingSelectValue,
    getCanonicalFieldValue,
    getOptionTokens,
    expandAliasTokens,
    containsAlias,
    normalizeLooseToken
  });
})(globalThis);
