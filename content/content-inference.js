(function initContentInference(globalScope) {
  const ContentApp = globalScope.ProfileAutofillContent || (globalScope.ProfileAutofillContent = {});
  const {
    ADDRESS_SEARCH_PROVIDER_HOSTS,
    AUTOCOMPLETE_MAP,
    CREDENTIAL_AUTOCOMPLETE_FIELD_NAMES,
    FIELD_TYPES,
    RULES,
    state
  } = ContentApp;

  function isFillableElement(element) {
    if (!element || !(element instanceof HTMLElement)) {
      return false;
    }

    if (element.matches(":disabled") || element.closest("fieldset:disabled")) {
      return false;
    }

    if (element instanceof HTMLInputElement) {
      const blockedTypes = new Set(["hidden", "password", "file", "submit", "button", "checkbox", "radio", "reset", "image", "range", "color"]);
      return !element.readOnly && !blockedTypes.has(element.type);
    }

    if (element instanceof HTMLTextAreaElement) {
      return !element.readOnly;
    }

    return element instanceof HTMLSelectElement;
  }

  function refreshSuggestion(element) {
    if (!state.settings?.enableSuggestions) {
      ContentApp.hideOverlay();
      return;
    }

    if (hasUserValue(element)) {
      ContentApp.hideOverlay();
      return;
    }

    if (shouldIgnoreElement(element)) {
      ContentApp.hideOverlay();
      return;
    }

    const suggestion = inferSuggestion(element, state.settings.profile);

    if (!suggestion) {
      ContentApp.hideOverlay();
      return;
    }

    state.activeSuggestion = suggestion;
    ContentApp.renderOverlay(suggestion, element);
  }

  function hasUserValue(element) {
    if (element instanceof HTMLSelectElement) {
      return ContentApp.hasMeaningfulSelectValue(element);
    }

    if (typeof element.value !== "string") {
      return false;
    }

    const value = element.value.trim();
    return value.length > 0 && !isPlaceholderLikeValue(element, value);
  }

  function inferSuggestion(element, profile) {
    if (shouldIgnoreElement(element)) {
      return null;
    }

    if (isRecruiterAddressSearchInput(element)) {
      const address = ContentApp.getProfileValueForField("addressLine1", profile);
      return address
        ? { ...buildSuggestion(element, "addressLine1", address), actionLabel: "주소 입력" }
        : null;
    }

    const autocompleteFieldType = getAutocompleteProfileFieldType(element);
    if (autocompleteFieldType) {
      const resolvedAutocompleteType = resolveEnglishNameFieldType(element, autocompleteFieldType, profile);
      const autocompleteSuggestion = buildResolvedNameOrStandardSuggestion(element, resolvedAutocompleteType, profile);
      if (autocompleteSuggestion) {
        return autocompleteSuggestion;
      }
    }

    const fieldType = inferFieldType(element);
    if (!fieldType) {
      return null;
    }

    const resolvedFieldType = resolveEnglishNameFieldType(element, fieldType, profile);
    return buildResolvedNameOrStandardSuggestion(element, resolvedFieldType, profile);
  }

  const NAME_FIELD_TYPES = new Set([
    "fullName",
    "familyName",
    "givenName",
    "englishFullName",
    "englishFamilyName",
    "englishGivenName"
  ]);
  const ENGLISH_NAME_HINT = /(영문|영어|english|roman|passport|여권|eng_?name|engnm|en_?name|eng_?first|eng_?last|eng_?family|eng_?given)/i;
  const KOREAN_SURNAME_ROMAN_EXAMPLE = /\b(?:hong|kim|gim|lee|yi|park|bak|choi|choe|jung|jeong|kang|gang|cho|jo|yoon|yun|jang|chang|lim|im|han|shin|sin|seo|suh|kwon|gwon|hwang|ahn|an|song|yoo|yu|jeon|jun|go|ko|moon|mun|yang|son|bae|baek|paik|heo|huh|nam|shim|sim|noh|no|ha)\s+[a-z]{2,}/i;
  const LAST_FIRST_ORDER_HINT = /(성\s*[·/,+\-\s]*이름|last\s*[·/,+\-\s]*first|family\s*[·/,+\-\s]*given|surname\s*[·/,+\-\s]*first|여권|passport)/i;
  const FIRST_LAST_ORDER_HINT = /(이름\s*[·/,+\-\s]*성|first\s*[·/,+\-\s]*last|given\s*[·/,+\-\s]*family)/i;

  function isEnglishNameHint(element) {
    const hint = ContentApp.normalizeLooseToken(getOwnHintText(element));
    return Boolean(hint && ENGLISH_NAME_HINT.test(hint));
  }

  function hasEnglishProfileName(profile) {
    return Boolean(
      ContentApp.toSafeText(profile?.englishFirstName).trim() ||
      ContentApp.toSafeText(profile?.englishLastName).trim()
    );
  }

  function isEnglishOnlySplitNameLabel(element) {
    const label = ContentApp.toSafeText(readLabelText(element) || element.placeholder || element.getAttribute?.("aria-label")).trim();
    if (!label || /[가-힣]/.test(label)) {
      return false;
    }
    return /(first|given|last|family|sur)\s*name/i.test(label);
  }

  function resolveEnglishNameFieldType(element, fieldType, profile) {
    if (!fieldType) {
      return fieldType;
    }

    if (fieldType === "englishFullName" || fieldType === "englishFamilyName" || fieldType === "englishGivenName") {
      return fieldType;
    }

    if (isEnglishNameHint(element)) {
      if (fieldType === "familyName") return "englishFamilyName";
      if (fieldType === "givenName") return "englishGivenName";
      if (fieldType === "fullName") return "englishFullName";
    }

    if (hasEnglishProfileName(profile) && isEnglishOnlySplitNameLabel(element)) {
      if (fieldType === "familyName" && ContentApp.toSafeText(profile?.englishLastName).trim()) {
        return "englishFamilyName";
      }
      if (fieldType === "givenName" && ContentApp.toSafeText(profile?.englishFirstName).trim()) {
        return "englishGivenName";
      }
    }

    return fieldType;
  }

  function formatEnglishFullNameForElement(element, profile) {
    const first = ContentApp.toSafeText(profile?.englishFirstName).trim();
    const last = ContentApp.toSafeText(profile?.englishLastName).trim();
    if (!first && !last) {
      return { value: "", alternateValue: "" };
    }
    if (!first || !last) {
      const single = first || last;
      return { value: single, alternateValue: "" };
    }

    const rawHint = [
      element?.placeholder,
      readLabelText(element),
      element?.getAttribute?.("aria-label"),
      element?.getAttribute?.("title"),
      readNearbyText(element).slice(0, 80)
    ].filter(Boolean).join(" ");

    let lastFirst = false;
    if (FIRST_LAST_ORDER_HINT.test(rawHint)) {
      lastFirst = false;
    } else if (LAST_FIRST_ORDER_HINT.test(rawHint) || KOREAN_SURNAME_ROMAN_EXAMPLE.test(rawHint)) {
      lastFirst = true;
    }

    const placeholder = ContentApp.toSafeText(element?.placeholder);
    const uppercase = /대문자|uppercase|all\s*caps/i.test(rawHint) || /\b[A-Z]{2,}\s+[A-Z]{2,}\b/.test(placeholder);

    let primary = lastFirst ? `${last} ${first}` : `${first} ${last}`;
    let alternate = lastFirst ? `${first} ${last}` : `${last} ${first}`;
    if (uppercase) {
      primary = primary.toUpperCase();
      alternate = alternate.toUpperCase();
    }

    return { value: primary, alternateValue: alternate };
  }

  function buildResolvedNameOrStandardSuggestion(element, fieldType, profile) {
    if (!fieldType) {
      return null;
    }

    if (fieldType === "englishFullName") {
      const formatted = formatEnglishFullNameForElement(element, profile);
      if (!formatted.value || isIncompatibleNameScript(element, fieldType, formatted.value)) {
        return null;
      }
      const suggestion = buildSuggestion(element, fieldType, formatted.value);
      if (formatted.alternateValue) {
        suggestion.alternateValue = formatted.alternateValue;
      }
      return suggestion;
    }

    const value = ContentApp.getProfileValueForField(fieldType, profile);
    if (!value || isIncompatibleNameScript(element, fieldType, value)) {
      return null;
    }

    const suggestion = buildSuggestion(element, fieldType, value);
    return suggestion.value == null ? null : suggestion;
  }

  // "영문 이름" / "한자 성명" fields must not receive a Hangul name.
  function isIncompatibleNameScript(element, fieldType, value) {
    if (!NAME_FIELD_TYPES.has(fieldType)) {
      return false;
    }

    const hint = ContentApp.normalizeLooseToken(getOwnHintText(element));
    if (/(한자|hanja|漢字|chinese)/.test(hint)) {
      return true;
    }

    const hasHangul = /[가-힣]/.test(ContentApp.toSafeText(value));
    return hasHangul && ENGLISH_NAME_HINT.test(hint);
  }

  // Text that belongs to this field only: its attributes, its label and the
  // short caption of the block that holds nothing but this control.
  function getOwnHintText(element) {
    const label = readLabelText(element);
    return [
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute?.("aria-label"),
      element.getAttribute?.("title"),
      label,
      label ? "" : readNearbyText(element).slice(0, 40)
    ].filter(Boolean).join(" ");
  }

  const OTHER_PARTY_HINT = /(보호자|부모|가족|배우자|추천인|추천자|소개자|비상|긴급|emergency|guardian|parent|referr|recommend|reference|spouse|family|담당자|manager|supervisor|팩스|fax)/;
  const NON_PERSON_NAME_HINT = /(학교|대학|고교|전공|학과|회사|직장|기관|자격|면허|시험|수상|대회|프로젝트|과정|교육|파일|닉네임|별명|부서|직무|직책|직급|업무|활동|단체|기업|상호|브랜드|제품|상품|서비스|도서|저서|논문|팀명|계좌|은행|예금주|school|univ|college|major|company|corp|employer|organi[sz]ation|project|cert|licen[cs]e|exam|award|course|file|nick|department|team|position|product|brand|book|paper|bank|account|holder)/;
  const WORK_CONTACT_HINT = /(회사|직장|사무실|근무지|office|business|workplace|company)/;

  // Application forms ask for many "names", phones and addresses that do not
  // belong to the applicant (school, employer, guardian, referrer...).
  function isForeignProfileField(element, fieldType) {
    const hint = ContentApp.normalizeLooseToken(getOwnHintText(element));
    if (!hint) {
      return false;
    }

    if (["fullName", "familyName", "givenName", "englishFullName", "englishFamilyName", "englishGivenName", "phone", "email", "birthDate", "addressLine1", "addressLine2", "postalCode"].includes(fieldType) &&
        OTHER_PARTY_HINT.test(hint.replace(/familyname/g, ""))) {
      return true;
    }

    if (NAME_FIELD_TYPES.has(fieldType)) {
      return NON_PERSON_NAME_HINT.test(hint.replace(/(username|usernm|fullname|realname)/g, ""));
    }

    if (["phone", "addressLine1", "addressLine2", "postalCode"].includes(fieldType)) {
      return WORK_CONTACT_HINT.test(hint);
    }

    return false;
  }

  function isSiteSearchInput(element) {
    if (!(element instanceof HTMLInputElement)) {
      return false;
    }

    if (element.type === "search" || element.getAttribute("role") === "searchbox") {
      return true;
    }

    const own = ContentApp.normalizeLooseToken([
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label"),
      element.getAttribute("title")
    ].filter(Boolean).join(" "));
    return /(search|keyword|query|검색)/.test(own) && !/(주소|address|addr|우편|postcode|zip)/.test(own);
  }

  function inferFieldType(element) {
    if (shouldIgnoreElement(element)) {
      return null;
    }

    const explicitFieldType = inferSpecialFieldType(element);
    if (explicitFieldType) {
      if (isSiteSpecificFieldType(element)) {
        return explicitFieldType;
      }

      if (isForeignProfileField(element, explicitFieldType)) {
        return null;
      }

      return adjustSplitNameFieldType(element, explicitFieldType);
    }

    if (isSiteSearchInput(element)) {
      return null;
    }

    const tokens = collectTokens(element);
    const scores = {};
    for (const fieldType of FIELD_TYPES) {
      scores[fieldType] = 0;
    }

    for (const token of tokens) {
      for (const fieldType of FIELD_TYPES) {
        for (const rule of RULES[fieldType]) {
          if (token.includes(rule)) {
            scores[fieldType] += scoreForMatch(token, rule);
          }
        }
      }
    }

    applyTypeWeights(element, scores);

    const ranked = Object.entries(scores)
      .filter(([, score]) => score >= 10)
      .sort((left, right) => right[1] - left[1]);

    for (const [fieldType] of ranked) {
      if (isForeignProfileField(element, fieldType)) {
        // "회사명" scores for both name and company; drop only the wrong one.
        continue;
      }

      return adjustSplitNameFieldType(element, fieldType);
    }

    return null;
  }

  function isSiteSpecificFieldType(element) {
    return Boolean(
      isRecruiterAddressSearchInput(element) ||
      inferNiceCheckplusFieldType(element) ||
      inferRecruiterApplicantFieldType(element) ||
      inferOmniOneFieldType(element) ||
      inferKmcSimpleCertFieldType(element)
    );
  }

  // Korean forms sometimes split "성" and "이름" (or "영문 성" and "영문 이름")
  // into two inputs. The "이름" input then only wants the given name.
  function adjustSplitNameFieldType(element, fieldType) {
    const englishHint = isEnglishNameHint(element);

    if (fieldType === "familyName" && englishHint) {
      return "englishFamilyName";
    }
    if (fieldType === "givenName" && englishHint) {
      return "englishGivenName";
    }

    if (fieldType !== "fullName" && fieldType !== "englishFullName") {
      return fieldType;
    }

    const isEnglish = fieldType === "englishFullName" || englishHint;

    let current = element.parentElement;
    for (let depth = 0; current && current !== document.body && depth < 6; depth += 1) {
      const controls = Array.from(current.querySelectorAll("input, textarea"))
        .filter((control) => control !== element && control.type !== "hidden");
      if (controls.length > 0) {
        const hasSiblingFamily = controls.length <= 3 && controls.some((control) => {
          const direct = inferDirectProfileFieldType(control);
          if (direct === "familyName" || direct === "englishFamilyName") {
            return true;
          }
          const siblingHint = ContentApp.normalizeLooseToken(getOwnHintText(control));
          return /(영문성|영어성|englishlastname|englishfamilyname|englastname|^성$)/.test(siblingHint);
        });
        if (hasSiblingFamily) {
          return isEnglish ? "englishGivenName" : "givenName";
        }
        return isEnglish ? "englishFullName" : fieldType;
      }
      current = current.parentElement;
    }

    return isEnglish ? "englishFullName" : fieldType;
  }

  function collectTokens(element) {
    const tokenSet = new Set();
    const addText = (value) => {
      if (!value) {
        return;
      }

      const normalized = ContentApp.toSafeText(value)
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();

      if (normalized) {
        tokenSet.add(normalized);
      }
    };

    addText(element.name);
    addText(element.id);
    addText(element.placeholder);
    addText(element.getAttribute("aria-label"));
    addText(readReferencedText(element, "aria-labelledby"));
    addText(readReferencedText(element, "aria-describedby"));
    addText(element.getAttribute("autocomplete"));
    for (const token of getAutocompleteTokens(element)) {
      addText(token);
    }
    addText(element.title);
    addText(element.dataset?.name);
    addText(element.dataset?.label);
    addText(element.dataset?.field);
    addText(element.dataset?.testid);
    addText(readPlaceholderLikeValue(element));
    addText(readLabelText(element));
    addText(readNearbyText(element));
    addText(readTableRowText(element));
    addText(readFieldsetLegendText(element));
    addText(readSelectOptionText(element));

    return Array.from(tokenSet);
  }

  function getAutocompleteTokens(element) {
    return ContentApp.toSafeText(element.getAttribute("autocomplete"))
      .toLowerCase()
      .split(/\s+/)
      .map((token) => token.trim())
      .filter(Boolean);
  }

  function getAutocompleteProfileFieldType(element) {
    const tokens = getAutocompleteTokens(element);
    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      const fieldType = AUTOCOMPLETE_MAP[tokens[index]];
      if (fieldType) {
        return fieldType;
      }
    }

    return null;
  }

  function hasCredentialAutocompleteToken(element) {
    return getAutocompleteTokens(element)
      .some((token) => CREDENTIAL_AUTOCOMPLETE_FIELD_NAMES.has(token));
  }

  function shouldIgnoreElement(element) {
    if (!(element instanceof HTMLElement)) {
      return true;
    }

    if (hasCredentialAutocompleteToken(element)) {
      return true;
    }

    if (isSecurityCodeField(element)) {
      return true;
    }

    if (inferNiceCheckplusFieldType(element)) {
      return false;
    }

    if (isRecruiterAddressSearchInput(element) ||
        inferRecruiterApplicantFieldType(element) || inferRecruitmentApplicationFieldType(element)) {
      return false;
    }

    return isLoginCredentialContext(element);
  }

  function isRecruiterHost() {
    const host = ContentApp.toSafeText(globalScope.location?.hostname).toLowerCase();
    return ["recruiter.co.kr", "recruitment.kr"].some(domain => host === domain || host.endsWith(`.${domain}`));
  }

  // Recruiter applicant pages collect profile fields beside login or password
  // fields. Keep the exception to this platform, route family, and field names.
  function inferRecruiterApplicantFieldType(element) {
    const path = ContentApp.toSafeText(globalScope.location?.pathname);
    if (!isRecruiterHost() ||
        !/^(?:\/v1\/applicant\/(?:write|modify)-resume\/login|\/app\/applicant\/(?:writeResume|modifyResume))\/?$/.test(path) ||
        !(element instanceof HTMLInputElement) ||
        !isFillableElement(element)) {
      return null;
    }

    if (element.name === "email" && ["text", "email"].includes(element.type)) {
      return "email";
    }

    if (element.name === "name" && element.type === "text") {
      return "fullName";
    }

    if (element.name === "phone" && ["text", "tel"].includes(element.type)) {
      return "phone";
    }

    return null;
  }

  // Prefer the field's own semantics over text from adjacent questions.
  function inferDirectProfileFieldType(element) {
    const normalize = value => ContentApp.toSafeText(value).toLowerCase()
      .replace(/[\s_\-.*:：()[\]]/g, "").replace(/필수|required/g, "");
    const hints = [readLabelText(element), element.getAttribute("aria-label"),
      element.name, element.id, element.dataset?.field, element.dataset?.name,
      element.getAttribute("data-automation-id")].map(normalize).filter(Boolean);
    const rules = [
      ["email", /^(?:(?:applicant|candidate|user|personal)?e?mail(?:address)?|이메일(?:주소)?|전자우편|메일(?:주소)?)$/],
      ["phone", /^(?:(?:applicant|candidate|user)?(?:phone|mobile|cellphone|tel)(?:number|no|num)?|(?:mobile|cell)phone(?:number)?|휴대폰(?:번호)?|휴대전화(?:번호)?|핸드폰(?:번호)?|연락처|전화번호|휴대폰연락처)$/],
      ["givenName", /^(?:first|given|fore)name$|^fname$|^firstnm$/],
      ["familyName", /^(?:last|family|sur)name$|^lname$|^lastnm$|^성$/],
      ["fullName", /^(?:(?:applicant|candidate|user|full|real|korean|kor)?name|(?:applicant|user|kor|cust)nm|지원자(?:명|이름|성명)?|성명(?:한글|국문)?|(?:한글|국문)(?:성명|이름)|이름|성명|성함)$/],
      ["birthDate", /^(?:birth(?:day|date|ymd)?|dateofbirth|dob|생년월일)$/],
      ["postalCode", /^(?:zip(?:code)?|post(?:al)?code|우편번호)$/],
      ["addressLine2", /^(?:address(?:line)?2|detailaddress|addrdetail|상세주소)$/],
      ["addressLine1", /^(?:address(?:line)?1?|addr|주소|현주소|거주지주소)$/]
    ];
    for (const hint of hints) {
      const match = rules.find(([, pattern]) => pattern.test(hint));
      if (match) return match[0];
    }
    return null;
  }

  // Korean job boards, Korean ATS products and global ATS products. The list is
  // used to relax the login-form exclusion, never to enable filling by itself.
  const RECRUITING_HOSTS = [
    "greetinghr.com", "ninehire.com", "ninehire.site", "saramin.co.kr", "jobkorea.co.kr",
    "incruit.com", "recruiter.co.kr", "recruitment.kr", "jobda.im", "wanted.co.kr",
    "rememberapp.co.kr", "programmers.co.kr", "jobplanet.co.kr", "catch.co.kr",
    "rocketpunch.com", "linkareer.com", "jobaba.net", "work24.go.kr", "work.go.kr",
    "alba.co.kr", "albamon.com", "career.co.kr", "peoplenjob.com", "flex.team",
    "greenhouse.io", "lever.co", "ashbyhq.com", "myworkdayjobs.com", "smartrecruiters.com",
    "workable.com", "recruitee.com", "teamtailor.com", "breezy.hr", "bamboohr.com",
    "jobvite.com", "icims.com", "successfactors.com", "taleo.net", "oraclecloud.com"
  ];

  function isRecruitingPage() {
    // Host match only: lookalike domains must keep the login exclusion.
    const host = ContentApp.toSafeText(globalScope.location?.hostname).toLowerCase();
    return RECRUITING_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  }

  const APPLICATION_ACTION_PATTERN = /지원서\s*(?:작성|제출|수정|저장)|지원\s*(?:하기|완료|제출)|입사\s*지원|최종\s*제출|임시\s*저장|이력서\s*(?:저장|제출|등록)|submit\s*(?:your\s*)?application|apply\s*(?:now|for)|send\s*application/i;

  function inferRecruitmentApplicationFieldType(element) {
    if (!(element instanceof HTMLInputElement) || !isFillableElement(element)) return null;
    if (!isRecruitingPage()) return null;
    const route = ContentApp.toSafeText(globalScope.location?.pathname).toLowerCase();
    if (/(?:login|signin|password|searchpwd|read-resume|admin)/.test(route)) return null;
    const scope = findFillScope(element);
    if (!scope) return null;
    const actions = Array.from(scope.querySelectorAll("button, input[type='submit'], input[type='button'], [role='button']"));
    if (!actions.some(control => APPLICATION_ACTION_PATTERN.test(getControlText(control)))) return null;
    return inferDirectProfileFieldType(element);
  }

  // The area whose empty fields "fill all" may touch. React-based ATS pages
  // (Ninehire, Wanted...) often have no <form>, so fall back to the dialog or
  // the largest ancestor that still looks like one form.
  function findFillScope(element) {
    if (!(element instanceof Element)) {
      return null;
    }

    const form = element.form || element.closest("form");
    if (form) {
      return form;
    }

    const dialog = element.closest("dialog, [role='dialog'], [aria-modal='true']");
    if (dialog) {
      return dialog;
    }

    // Stop before an ancestor that would pull in another form or a lot of
    // unrelated controls (newsletter boxes, login widgets, other sections).
    let best = element.parentElement;
    let current = element.parentElement;
    while (current && current !== document.body && current !== document.documentElement) {
      if (current.querySelector("form, dialog[open]") ||
          current.querySelectorAll("input, textarea, select").length > 120) {
        break;
      }
      best = current;
      current = current.parentElement;
    }

    return best;
  }

  function isSecurityCodeField(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return false;
    }

    const directContext = ContentApp.normalizeLooseToken([
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label"),
      element.getAttribute("title")
    ].filter(Boolean).join(" "));
    if (/(otp|onetime|verificationcode|authcode|securitycode|captcha|보안문자|인증번호|인증코드|확인코드|승인번호|일회용)/.test(directContext)) {
      return true;
    }

    // Shared form/step containers can include a sibling CAPTCHA. Only use
    // labels and containers belonging to this input for security exclusions.
    const nearbyText = getFieldContextContainers(element)
      .filter((container) => {
        const controls = Array.from(container.querySelectorAll("input, textarea, select"))
          .filter((control) => control.type !== "hidden");
        return controls.length === 1 && controls[0] === element;
      })
      .map((container) => readContainerText(container, 140))
      .join(" ");
    const context = ContentApp.normalizeLooseToken([
      directContext,
      readLabelText(element),
      readReferencedText(element, "aria-describedby"),
      nearbyText
    ].filter(Boolean).join(" "));
    if (!context) {
      return false;
    }

    if (/(zipcode|postcode|postal|우편번호|주소|주민등록번호|주민번호|생년월일)/.test(context)) {
      return false;
    }

    return /(otp|onetime|verificationcode|authcode|securitycode|captcha|보안문자|인증번호|인증코드|확인코드|일회용)/.test(context);
  }

  function isLoginCredentialContext(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return false;
    }

    const scope = findFieldScope(element);
    if (!scope) {
      return false;
    }

    return scoreLoginContext(element, scope) >= 50;
  }

  function scoreLoginContext(element, scope) {
    const scopeText = getScopeContextText(scope);
    const scopeToken = ContentApp.normalizeLooseToken(scopeText);
    const elementToken = ContentApp.normalizeLooseToken(getElementContextText(element));
    let score = 0;

    if (hasVisiblePasswordControl(scope)) {
      score += 35;
    }

    if (hasLoginActionControl(scope)) {
      score += 30;
    }

    if (/(login|signin|logon|auth|로그인)/.test(scopeToken)) {
      score += 22;
    }

    if (/(username|userid|useremail|loginid|memberid|accountid|아이디|계정|회원번호|이메일아이디)/.test(elementToken)) {
      score += 24;
    }

    if (element instanceof HTMLInputElement && element.type === "email") {
      score += 10;
    }

    if (/(signup|register|join|createaccount|회원가입|가입하기|계정만들기)/.test(scopeToken)) {
      score -= 28;
    }

    if (/(checkout|shipping|delivery|order|billing|profile|contact|주소|배송|주문|결제|프로필|연락처)/.test(scopeToken)) {
      score -= 22;
    }

    if (!hasVisiblePasswordControl(scope) && !hasLoginActionControl(scope)) {
      score -= 20;
    }

    return score;
  }

  function findFieldScope(element) {
    if (element.form) {
      return element.form;
    }

    const explicitForm = element.closest("form");
    if (explicitForm) {
      return explicitForm;
    }

    let current = element.parentElement;
    while (current && current !== document.body) {
      const controls = Array.from(current.querySelectorAll("input, textarea, select"))
        .filter((control) => ContentApp.isElementVisible(control));

      if (
        controls.length >= 1 &&
        controls.length <= 8 &&
        (hasVisiblePasswordControl(current) || hasLoginActionControl(current) || /(login|signin|로그인)/.test(ContentApp.normalizeLooseToken(getScopeContextText(current))))
      ) {
        return current;
      }

      current = current.parentElement;
    }

    return element.parentElement;
  }

  function hasVisiblePasswordControl(scope) {
    return Array.from(scope.querySelectorAll("input[type='password']"))
      .some((control) => ContentApp.isElementVisible(control));
  }

  function hasLoginActionControl(scope) {
    return Array.from(scope.querySelectorAll("button, input[type='submit'], input[type='button'], [role='button']"))
      .some((control) => /(login|signin|logon|로그인)/.test(ContentApp.normalizeLooseToken(getControlText(control))));
  }

  function getControlText(control) {
    return [
      control.textContent,
      control.value,
      control.getAttribute?.("aria-label"),
      control.getAttribute?.("title"),
      control.id,
      control.getAttribute?.("name"),
      control.className
    ]
      .filter(Boolean)
      .join(" ");
  }

  function getElementContextText(element) {
    return [
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.className,
      readLabelText(element),
      readNearbyText(element),
      readReferencedText(element, "aria-describedby")
    ]
      .filter(Boolean)
      .join(" ");
  }

  function getScopeContextText(scope) {
    return [
      scope.id,
      scope.getAttribute?.("name"),
      scope.getAttribute?.("action"),
      scope.className,
      readContainerText(scope, 420)
    ]
      .filter(Boolean)
      .join(" ");
  }

  function inferSpecialFieldType(element) {
    if (isRecruiterAddressSearchInput(element)) {
      return "addressLine1";
    }

    const niceCheckplusFieldType = inferNiceCheckplusFieldType(element);
    if (niceCheckplusFieldType) {
      return niceCheckplusFieldType;
    }

    const recruiterFieldType = inferRecruiterApplicantFieldType(element);
    if (recruiterFieldType) {
      return recruiterFieldType;
    }

    const omniOneFieldType = inferOmniOneFieldType(element);
    if (omniOneFieldType) {
      return omniOneFieldType;
    }

    const directFieldType = inferDirectProfileFieldType(element);
    if (directFieldType) return directFieldType;

    const placeholderValueFieldType = inferPlaceholderValueFieldType(element);
    if (placeholderValueFieldType) {
      return placeholderValueFieldType;
    }

    const kmcSimpleCertFieldType = inferKmcSimpleCertFieldType(element);
    if (kmcSimpleCertFieldType) {
      return kmcSimpleCertFieldType;
    }

    if (isAddressDetailField(element)) {
      return "addressLine2";
    }

    if (isKnownAddressSearchInput(element)) {
      return "addressLine1";
    }

    if (isResidentRegistrationDigitField(element)) {
      return "residentRegistrationDigit";
    }

    return null;
  }

  function inferNiceCheckplusFieldType(element) {
    if (!isNiceCheckplusCertificationPage() ||
        !(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) ||
        !isFillableElement(element) ||
        isSecurityCodeField(element)) {
      return null;
    }

    const directContext = ContentApp.normalizeLooseToken([
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      readLabelText(element)
    ].filter(Boolean).join(" "));

    if (/(captcha|captchano|securitycode|보안문자|인증번호|인증코드|승인번호|otp)/.test(directContext)) {
      return null;
    }

    if (/(휴대폰|휴대전화|핸드폰|전화번호|mobileno|mobilephone|cellphone|phoneno|phone|telno)/.test(directContext)) {
      return "phone";
    }

    if (/(생년월일|생년월일6자리|birthdate|birthday|birth|mynum1|jumin1|rrn1)/.test(directContext)) {
      return "birthDate";
    }

    if (/(성별|주민번호뒤첫|주민등록번호뒤첫|gender|sex|mynum2|jumin2|rrn2)/.test(directContext)) {
      return "residentRegistrationDigit";
    }

    if (/(^name$|성명|이름|고객명|명의자명|username|usernm|custnm|realname|fullname)/.test(directContext)) {
      return "fullName";
    }

    const controls = getNiceCheckplusIdentityControls();
    const index = controls.indexOf(element);
    if (controls.length === 2) {
      return ["fullName", "phone"][index] || null;
    }

    if (controls.length === 4) {
      return ["fullName", "birthDate", "residentRegistrationDigit", "phone"][index] || null;
    }

    return null;
  }

  function isNiceCheckplusCertificationPage() {
    const host = ContentApp.toSafeText(globalScope.location?.hostname).toLowerCase();
    const path = ContentApp.toSafeText(globalScope.location?.pathname).toLowerCase();
    return (host === "checkplus.co.kr" || host.endsWith(".checkplus.co.kr")) &&
      /^\/cert\/mobilecert\/(?:push|sms)\/certification\/?$/.test(path);
  }

  function getNiceCheckplusIdentityControls() {
    return Array.from(document.querySelectorAll("input, textarea"))
      .filter((control) => isFillableElement(control) && ContentApp.isElementVisible(control))
      .filter((control) => !isSecurityCodeField(control));
  }

  function inferOmniOneFieldType(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement)) {
      return null;
    }

    const fieldId = ContentApp.toSafeText(element.getAttribute("data-id")).toLowerCase();
    const fieldTypes = {
      oacx_name: "fullName",
      oacx_birth: "birthDate",
      oacx_phone0: "carrier",
      oacx_phone2: "phone"
    };

    return fieldTypes[fieldId] || null;
  }

  function inferPlaceholderValueFieldType(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return null;
    }

    // Example values are a strong signal when labels are missing.
    const placeholder = ContentApp.toSafeText(element.placeholder).trim();
    if (/^(?:\+?82[\s-]?)?0?1[016789][\s.-]?(?:\d{3,4}|[x*#0]{3,4})[\s.-]?(?:\d{4}|[x*#0]{4})$/i.test(placeholder)) {
      return "phone";
    }
    if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(placeholder)) {
      return "email";
    }
    if (/^(?:예[):.]?\s*)?(?:홍길동|김철수|김민수|이영희)$/.test(placeholder)) {
      return "fullName";
    }

    const directContext = ContentApp.normalizeLooseToken([
      element.placeholder,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      readLabelText(element),
      readPlaceholderLikeValue(element)
    ].filter(Boolean).join(" "));

    if (/(휴대폰번호|휴대전화번호|핸드폰번호|전화번호|mobilephone|phonenumber|phone|tel)/.test(directContext)) {
      return "phone";
    }

    if (/(^이름$|성명|성함|고객명|명의자명|본인명|realname|fullname|full name|name)/.test(directContext)) {
      return "fullName";
    }

    return null;
  }

  function inferKmcSimpleCertFieldType(element) {
    if (!isKmcSimpleCertPage()) {
      return null;
    }

    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return null;
    }

    const directContext = ContentApp.normalizeLooseToken([
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      readLabelText(element),
      readPlaceholderLikeValue(element)
    ].filter(Boolean).join(" "));

    if (/(휴대폰번호|휴대전화번호|핸드폰번호|전화번호|mobilephone|phonenumber|phone|tel)/.test(directContext)) {
      return "phone";
    }

    if (/(^이름$|성명|성함|고객명|명의자명|본인명|realname|fullname|name)/.test(directContext)) {
      return "fullName";
    }

    const visibleInputs = getVisibleKmcSimpleCertInputs();
    const inputIndex = visibleInputs.indexOf(element);
    if (visibleInputs.length >= 2 && visibleInputs.length <= 4) {
      if (inputIndex === 0) {
        return "fullName";
      }

      if (inputIndex === 1) {
        return "phone";
      }
    }

    return null;
  }

  function isKmcSimpleCertPage() {
    const host = ContentApp.toSafeText(globalScope.location?.hostname).toLowerCase();
    const path = ContentApp.toSafeText(globalScope.location?.pathname).toLowerCase();
    return (host === "kmcert.com" || host.endsWith(".kmcert.com")) &&
      (/simplecert|kmcisapp/.test(path));
  }

  function getVisibleKmcSimpleCertInputs() {
    return Array.from(document.querySelectorAll("input, textarea"))
      .filter((control) => {
        if (!isFillableElement(control) || !ContentApp.isElementVisible(control)) {
          return false;
        }

        if (control instanceof HTMLInputElement) {
          const allowedTypes = new Set(["", "text", "tel", "number", "search"]);
          return allowedTypes.has(control.type);
        }

        return true;
      });
  }

  function readPlaceholderLikeValue(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return "";
    }

    return isPlaceholderLikeValue(element) ? element.value.trim() : "";
  }

  function isPlaceholderLikeValue(element, explicitValue = null) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return false;
    }

    const value = ContentApp.toSafeText(explicitValue ?? element.value).trim();
    if (!value) {
      return false;
    }

    const normalizedValue = ContentApp.normalizeLooseToken(value);
    if (!normalizedValue) {
      return false;
    }

    const placeholder = ContentApp.normalizeLooseToken(element.placeholder);
    if (placeholder && normalizedValue === placeholder) {
      return true;
    }

    const placeholderTokens = new Set([
      "이름",
      "성명",
      "성함",
      "고객명",
      "명의자명",
      "본인명",
      "휴대폰번호",
      "휴대전화번호",
      "핸드폰번호",
      "전화번호",
      "휴대폰",
      "핸드폰",
      "생년월일",
      "주민등록번호",
      "주민번호",
      "이메일",
      "메일주소",
      "통신사",
      "성별",
      "인증번호",
      "보안문자"
    ]);

    return placeholderTokens.has(normalizedValue) ||
      /^(이름|성명|휴대폰번호|휴대전화번호|전화번호|생년월일|인증번호)(입력)?$/.test(normalizedValue);
  }

  function isAddressDetailField(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return false;
    }

    const context = getElementContextText(element);
    const normalized = ContentApp.normalizeLooseToken(context);
    if (!normalized) {
      return false;
    }

    const explicitDetailAddress = [
      "addressdetail",
      "detailaddress",
      "addrdetail",
      "addr2",
      "address2",
      "addressline2",
      "상세주소",
      "주소상세",
      "나머지주소",
      "동호수",
      "동호",
      "호수",
      "호실",
      "층호"
    ];
    if (explicitDetailAddress.some((token) => normalized.includes(token))) {
      return true;
    }

    const hasAddressContext = /(address|addr|주소|배송지)/.test(normalized);
    const hasDetailContext = /(detail|suite|apt|unit|room|floor|상세|나머지|동호|호수|호실)/.test(normalized);
    return hasAddressContext && hasDetailContext;
  }

  function isRecruiterAddressSearchInput(element) {
    if (!isRecruiterHost() || !(element instanceof HTMLInputElement) ||
        !["text", "search"].includes(element.type) || !isFillableElement(element)) {
      return false;
    }

    // Older forms use Postcodify or the Midas address widget. The current
    // React dialog has no search name or ID, but uses a distinct example.
    if (element.matches(".keyword") &&
        element.closest(".postcodify_search_controls")?.querySelector("button.search_button")) {
      return true;
    }
    if (element.matches("[data-address-input]") && element.closest(".midas-address-form")) {
      return true;
    }

    return ContentApp.normalizeLooseToken(element.placeholder) === "예반포대로201국립중앙도서관삼성동25";
  }

  function isKnownAddressSearchInput(element) {
    if (!isAddressSearchProviderPage()) {
      return false;
    }

    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return false;
    }

    if (element instanceof HTMLInputElement) {
      const allowedTypes = new Set(["", "text", "search", "tel"]);
      if (!allowedTypes.has(element.type)) {
        return false;
      }
    }

    const context = ContentApp.normalizeLooseToken(getElementContextText(element));
    if (/(detail|addrdetail|addressdetail|상세주소|상세입력|나머지주소|동호수)/.test(context)) {
      return false;
    }

    if (/(postcode|postal|zipcode|zonecode|zipno|우편번호)/.test(context) && !/(도로명|지번|건물명|주소|검색)/.test(context)) {
      return false;
    }

    if (/(도로명|도로명주소|지번|건물명|주소검색|주소찾기|주소입력|검색어|통합검색|road|jibun|keyword|query|search)/.test(context)) {
      return true;
    }

    const scope = findFieldScope(element);
    const visibleTextInputs = scope
      ? Array.from(scope.querySelectorAll("input, textarea"))
        .filter((control) => ContentApp.isElementVisible(control) && isFillableElement(control))
      : [];

    return visibleTextInputs.length === 1;
  }

  function isAddressSearchProviderPage() {
    const host = ContentApp.toSafeText(globalScope.location?.hostname).toLowerCase();
    if (!host) {
      return false;
    }

    return ADDRESS_SEARCH_PROVIDER_HOSTS.some((providerHost) => {
      return host === providerHost || host.endsWith(`.${providerHost}`);
    });
  }

  function isResidentRegistrationDigitField(element) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return false;
    }

    const maxLength = ContentApp.getElementMaxLength(element);
    if (maxLength > 0 && maxLength > 2) {
      return false;
    }

    const context = [
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label"),
      readLabelText(element),
      readNearbyText(element)
    ]
      .filter(Boolean)
      .join(" ");
    const normalized = ContentApp.normalizeLooseToken(context);

    if (!normalized) {
      return false;
    }

    if (/(주민등록번호|주민번호|민번|rrn|등록번호)/.test(context) && /(뒷|뒤|back|first|첫)/i.test(context)) {
      return true;
    }

    if ((maxLength === 1 || maxLength === 2) && (normalized.includes("주민등록번호") || normalized.includes("주민번호") || normalized.includes("생년월일6자리"))) {
      return true;
    }

    if ((maxLength === 1 || maxLength === 2) && hasBirthDateSiblingControl(element)) {
      return true;
    }

    return false;
  }

  function hasBirthDateSiblingControl(element) {
    let current = element.parentElement;

    while (current && current !== document.body) {
      const controls = Array.from(current.querySelectorAll("input, textarea"))
        .filter((control) => control !== element && ContentApp.isElementVisible(control));
      if (controls.length > 0 && controls.length <= 4) {
        const hasBirthDateLikeControl = controls.some((control) => {
          const text = [
            control.name,
            control.id,
            control.placeholder,
            control.getAttribute("aria-label"),
            readLabelText(control)
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          const normalized = ContentApp.normalizeLooseToken(text);
          const maxLength = ContentApp.getElementMaxLength(control);

          return /생년월일|birth|birthday|dob/.test(text) || normalized.includes("생년월일6자리") || maxLength === 6;
        });

        if (hasBirthDateLikeControl) {
          return true;
        }
      }

      current = current.parentElement;
    }

    return false;
  }

  function readLabelText(element) {
    const fragments = [];
    const addText = (value) => {
      const text = ContentApp.toSafeText(value).replace(/\s+/g, " ").trim();
      if (text && !fragments.includes(text)) {
        fragments.push(text);
      }
    };

    addText(readReferencedText(element, "aria-labelledby"));

    if (element.labels?.length) {
      addText(Array.from(element.labels)
        .map((label) => label.textContent?.trim() || "")
        .join(" "));
    }

    if (element.id) {
      const label = getElementRootScope(element).querySelector(`label[for="${CSS.escape(element.id)}"]`);
      if (label) {
        addText(label.textContent?.trim() || "");
      }
    }

    const wrappingLabel = element.closest("label");
    addText(wrappingLabel?.textContent?.trim() || "");

    return fragments.join(" ");
  }

  function readNearbyText(element) {
    const fragments = [];
    for (const container of getFieldContextContainers(element)) {
      const peers = Array.from(container.querySelectorAll("input, textarea, select"))
        .filter(control => control.type !== "hidden");
      // Shared sections mix labels of unrelated questions. Keep only local text.
      if (peers.some(control => control !== element)) continue;
      const text = readContainerText(container, 140);
      if (text && !fragments.includes(text)) {
        fragments.push(text);
      }

      if (fragments.join(" ").length >= 180) {
        break;
      }
    }

    return fragments.join(" ").replace(/\s+/g, " ").trim().slice(0, 180);
  }

  function getFieldContextContainers(element) {
    const containers = [];
    const addContainer = (container) => {
      if (container && container instanceof Element && !containers.includes(container)) {
        containers.push(container);
      }
    };

    addContainer(element.closest("label"));
    addContainer(element.closest(".field, .form-field, .form-group, .input-group, .input, .row, .form-row, .control, .item, td, th, li"));

    // Climb while the ancestor still belongs to this control alone. React ATS
    // pages (Ninehire, Wanted...) nest the input 7-9 levels below its caption,
    // so a fixed small depth misses the label entirely.
    let current = element.parentElement;
    let depth = 0;
    while (current && current !== document.body && current !== document.documentElement && depth < 14) {
      const hasOtherControl = Array.from(current.querySelectorAll("input, textarea, select"))
        .some((control) => control !== element && control.type !== "hidden");
      if (hasOtherControl) {
        break;
      }

      // Deep ancestors are only useful while they still look like one field
      // block; a long text section is page content, not a caption.
      if (!current.matches("form") && (depth < 5 || (current.textContent || "").trim().length <= 160)) {
        addContainer(current);
      }

      current = current.parentElement;
      depth += 1;
    }

    addContainer(element.closest("tr"));
    return containers;
  }

  function getElementRootScope(element) {
    const root = element?.getRootNode?.();
    return root && (root.nodeType === 9 || root.nodeType === 11) ? root : document;
  }

  function readContainerText(container, maxLength = 160) {
    if (!(container instanceof Element)) {
      return "";
    }

    const fragments = [];
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        const text = node.textContent?.replace(/\s+/g, " ").trim();

        if (!parent || !text) {
          return NodeFilter.FILTER_REJECT;
        }

        if (["SELECT", "OPTION", "INPUT", "TEXTAREA", "BUTTON"].includes(parent.tagName)) {
          return NodeFilter.FILTER_REJECT;
        }

        if (ContentApp.isOverlayElement(parent)) {
          return NodeFilter.FILTER_REJECT;
        }

        return NodeFilter.FILTER_ACCEPT;
      }
    });

    while (walker.nextNode()) {
      fragments.push(walker.currentNode.textContent.replace(/\s+/g, " ").trim());
      if (fragments.join(" ").length >= maxLength) {
        break;
      }
    }

    return fragments.join(" ").replace(/\s+/g, " ").trim().slice(0, maxLength);
  }

  function readReferencedText(element, attributeName) {
    const root = getElementRootScope(element);
    return ContentApp.toSafeText(element.getAttribute(attributeName))
      .split(/\s+/)
      .map((id) => id.trim())
      .filter(Boolean)
      .map((id) => (root.getElementById?.(id) || document.getElementById(id))?.textContent?.trim() || "")
      .filter(Boolean)
      .join(" ");
  }

  function readTableRowText(element) {
    const row = element.closest("tr");
    return row ? readContainerText(row, 180) : "";
  }

  function readFieldsetLegendText(element) {
    const fieldset = element.closest("fieldset");
    const legend = fieldset?.querySelector("legend");
    return legend?.textContent?.trim() || "";
  }

  function readSelectOptionText(element) {
    if (!(element instanceof HTMLSelectElement)) {
      return "";
    }

    return Array.from(element.options)
      .slice(0, 8)
      .map((option) => `${option.value || ""} ${option.textContent || ""}`.trim())
      .join(" ");
  }

  function scoreForMatch(token, rule) {
    if (token === rule) {
      return 14;
    }

    if (token.startsWith(rule) || token.endsWith(rule)) {
      return 10;
    }

    return 6;
  }

  function applyTypeWeights(element, scores) {
    if (element instanceof HTMLSelectElement) {
      const optionText = readSelectOptionText(element);
      if (ContentApp.containsAlias(optionText, ContentApp.SELECT_VALUE_ALIASES.carrier)) {
        scores.carrier += 20;
      }

      if (ContentApp.containsAlias(optionText, ContentApp.SELECT_VALUE_ALIASES.gender)) {
        scores.gender += 20;
      }

      return;
    }

    if (!(element instanceof HTMLInputElement)) {
      return;
    }

    if (element.type === "email") {
      scores.email += 20;
    }

    if (element.type === "tel") {
      scores.phone += 20;
    }

    if (element.type === "date") {
      scores.birthDate += 20;
    }

    if (looksLikePhoneInput(element)) {
      scores.phone += 18;
      scores.carrier = Math.max(0, scores.carrier - 12);
    }
  }

  function looksLikePhoneInput(element) {
    if (!(element instanceof HTMLInputElement)) {
      return false;
    }

    const context = [
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label"),
      readLabelText(element),
      readNearbyText(element)
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    if (/phone|mobile|tel|contact/.test(context)) {
      return true;
    }

    if (hasPhonePrefixSibling(element)) {
      return true;
    }

    const maxLength = ContentApp.getElementMaxLength(element);
    const placeholderDigits = ContentApp.normalizePhoneNumber(element.placeholder || "");
    return Boolean(
      (maxLength > 0 && maxLength <= 8) ||
      (placeholderDigits.length >= 7 && placeholderDigits.length <= 8)
    );
  }

  function hasPhonePrefixSibling(element) {
    const scope = ContentApp.findPhoneGroupScope(element);
    if (!scope) {
      return false;
    }

    return Array.from(scope.querySelectorAll("input, select"))
      .some((control) => control !== element && ContentApp.isElementVisible(control) && ContentApp.isPhonePrefixControl(control));
  }

  // Collected lazily after the suggestion card is shown, so focusing a field
  // in a 200-input résumé page never waits for the whole form to be scanned.
  function collectFillAllFields(element, profile) {
    return inferRelatedFields(findFillScope(element), profile);
  }

  function inferRelatedFields(form, profile) {
    if (!form) {
      return [];
    }

    const elements = Array.from(form.querySelectorAll("input, textarea, select"))
      .filter((element) => isFillableElement(element))
      .slice(0, 160)
      .filter((element) => ContentApp.isElementVisible(element) && !hasUserValue(element) && !shouldIgnoreElement(element));

    const bestMatches = new Map();

    for (const element of elements) {
      const rawType = getAutocompleteProfileFieldType(element) || inferFieldType(element);
      const fieldType = resolveEnglishNameFieldType(element, rawType, profile);
      const fieldValue = fieldType === "englishFullName"
        ? formatEnglishFullNameForElement(element, profile).value
        : ContentApp.getProfileValueForField(fieldType, profile);
      if (!fieldType || !fieldValue || isIncompatibleNameScript(element, fieldType, fieldValue)) {
        continue;
      }

      if (fieldType === "phone" && (ContentApp.isPhonePrefixControl(element) ||
          ContentApp.normalizePhoneValueForElement(element, fieldValue) == null)) {
        continue;
      }

      const candidate = {
        element,
        fieldType,
        value: fieldValue
      };
      const current = bestMatches.get(fieldType);

      if (!current || rankFieldCandidate(candidate) > rankFieldCandidate(current)) {
        bestMatches.set(fieldType, candidate);
      }
    }

    return Array.from(bestMatches.values());
  }

  function rankFieldCandidate(candidate) {
    const { element, fieldType } = candidate;
    let score = 0;

    if (fieldType === "phone") {
      if (element instanceof HTMLInputElement) {
        score += 30;
      }

      if (element instanceof HTMLInputElement && element.type === "tel") {
        score += 12;
      }

      if (looksLikePhoneInput(element)) {
        score += 10;
      }
    }

    if ((fieldType === "carrier" || fieldType === "gender") && element instanceof HTMLSelectElement) {
      score += 20;
    }

    if (fieldType === "birthDate" && element instanceof HTMLInputElement && element.type === "date") {
      score += 16;
    }

    if (fieldType === "residentRegistrationDigit") {
      score += 22;
    }

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      score += 4;
    }

    return score;
  }

  function buildSuggestion(element, fieldType, value, relatedFields = []) {
    return {
      element,
      fieldType,
      rawValue: value,
      value: ContentApp.normalizeValueForField(fieldType, value, element),
      relatedFields
    };
  }

  Object.assign(ContentApp, {
    isFillableElement,
    refreshSuggestion,
    hasUserValue,
    inferSuggestion,
    inferFieldType,
    collectTokens,
    getAutocompleteTokens,
    getAutocompleteProfileFieldType,
    hasCredentialAutocompleteToken,
    shouldIgnoreElement,
    isSecurityCodeField,
    isLoginCredentialContext,
    scoreLoginContext,
    findFieldScope,
    hasVisiblePasswordControl,
    hasLoginActionControl,
    getControlText,
    getElementContextText,
    getScopeContextText,
    inferSpecialFieldType,
    isAddressDetailField,
    isKnownAddressSearchInput,
    isAddressSearchProviderPage,
    isResidentRegistrationDigitField,
    hasBirthDateSiblingControl,
    readLabelText,
    readNearbyText,
    getFieldContextContainers,
    readContainerText,
    readReferencedText,
    readTableRowText,
    readFieldsetLegendText,
    readSelectOptionText,
    scoreForMatch,
    applyTypeWeights,
    looksLikePhoneInput,
    hasPhonePrefixSibling,
    inferRelatedFields,
    collectFillAllFields,
    findFillScope,
    isRecruitingPage,
    isSiteSearchInput,
    isForeignProfileField,
    isIncompatibleNameScript,
    formatEnglishFullNameForElement,
    getOwnHintText,
    getElementRootScope,
    rankFieldCandidate,
    buildSuggestion
  });
})(globalThis);
