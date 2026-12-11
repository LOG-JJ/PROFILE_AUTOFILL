(function initContentSettings(globalScope) {
  const ContentApp = globalScope.ProfileAutofillContent || (globalScope.ProfileAutofillContent = {});
  const {
    DEFAULT_PROFILE,
    STORAGE_KEY
  } = ContentApp;

  async function loadSettings() {
    try {
      const storageArea = globalScope.chrome?.storage?.local;
      if (!storageArea?.get) {
        return normalizeSettings(await requestSettingsFromBackground());
      }

      const stored = await storageArea.get(STORAGE_KEY);
      return normalizeSettings(stored[STORAGE_KEY]);
    } catch {
      return normalizeSettings(await requestSettingsFromBackground());
    }
  }

  async function requestSettingsFromBackground() {
    try {
      if (!globalScope.chrome?.runtime?.sendMessage) {
        return null;
      }

      const response = await globalScope.chrome.runtime.sendMessage({
        type: "profile-autofill:get-settings"
      });
      return response?.settings || null;
    } catch {
      return null;
    }
  }

  function normalizeSettings(rawSettings) {
    const hasProfilesArray = Array.isArray(rawSettings?.profiles);
    const profiles = Array.isArray(rawSettings?.profiles)
      ? rawSettings.profiles
        .filter(Boolean)
        .map((profile, index) => normalizeProfileRecord(profile, index))
      : [];

    if (!hasProfilesArray && hasLegacyProfileData(rawSettings)) {
      profiles.push(
        normalizeProfileRecord(
          {
            id: rawSettings?.activeProfileId,
            name: rawSettings?.profileName || "기본 프로필",
            profile: rawSettings?.profile || {}
          },
          0
        )
      );
    }

    const activeProfile = profiles.find((profile) => profile.id === rawSettings?.activeProfileId) || profiles[0];

    return {
      enableSuggestions: true,
      autoAgreeTerms: false,
      activeProfileId: activeProfile?.id || "",
      profiles,
      profile: activeProfile?.profile || normalizeProfile({})
    };
  }

  function normalizeProfileRecord(rawProfile, index) {
    const profileSource = rawProfile?.profile && typeof rawProfile.profile === "object"
      ? rawProfile.profile
      : rawProfile || {};

    const safeId = toSafeText(rawProfile?.id).trim() || `profile-${index + 1}`;
    const safeName = toSafeText(rawProfile?.name).trim() || `프로필 ${index + 1}`;

    return {
      id: safeId,
      name: safeName,
      profile: normalizeProfile(profileSource)
    };
  }

  function hasLegacyProfileData(rawSettings) {
    if (!rawSettings || Array.isArray(rawSettings.profiles)) {
      return false;
    }

    if (toSafeText(rawSettings.profileName).trim()) {
      return true;
    }

    return Object.keys(DEFAULT_PROFILE).some((fieldName) => {
      return Boolean(toSafeText(rawSettings?.profile?.[fieldName]).trim());
    });
  }

  function toSafeText(value) {
    if (value == null) {
      return "";
    }

    if (typeof value === "string") {
      return value;
    }

    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
      return `${value}`;
    }

    if (typeof value === "symbol" || typeof value === "function") {
      return "";
    }

    if (value instanceof HTMLInputElement || value instanceof HTMLTextAreaElement || value instanceof HTMLSelectElement) {
      return typeof value.value === "string" ? value.value : "";
    }

    if (value instanceof Node) {
      return typeof value.textContent === "string" ? value.textContent : "";
    }

    if (typeof value === "object") {
      return "";
    }

    try {
      return `${value}`;
    } catch {
      return "";
    }
  }

  function normalizeProfile(profile) {
    return {
      ...DEFAULT_PROFILE,
      ...(profile || {}),
      englishLastName: toSafeText(profile?.englishLastName).replace(/\s+/g, " ").trim(),
      englishFirstName: toSafeText(profile?.englishFirstName).replace(/\s+/g, " ").trim(),
      phone: normalizePhoneNumber(profile?.phone),
      birthDate: normalizeBirthDate(profile?.birthDate)
    };
  }

  function getProfileValueForField(fieldType, profile) {
    if (!fieldType || !profile) {
      return "";
    }

    if (fieldType === "residentRegistrationDigit") {
      return deriveResidentRegistrationDigit(profile);
    }

    if (fieldType === "englishFamilyName") {
      return toSafeText(profile.englishLastName).trim();
    }

    if (fieldType === "englishGivenName") {
      return toSafeText(profile.englishFirstName).trim();
    }

    if (fieldType === "englishFullName") {
      const first = toSafeText(profile.englishFirstName).trim();
      const last = toSafeText(profile.englishLastName).trim();
      if (first && last) {
        return `${first} ${last}`;
      }
      return first || last || "";
    }

    if (fieldType === "familyName" || fieldType === "givenName") {
      return splitPersonName(profile.fullName)[fieldType] || "";
    }

    return profile[fieldType] || "";
  }

  const KOREAN_COMPOUND_SURNAMES = ["남궁", "황보", "제갈", "사공", "선우", "서문", "독고", "동방", "어금", "망절"];

  // ATS forms (Greenhouse, Lever, Workday...) ask for first/last name
  // separately. Profiles store one full name, so split it predictably.
  function splitPersonName(rawName) {
    const name = toSafeText(rawName).replace(/\s+/g, " ").trim();
    if (!name) {
      return { familyName: "", givenName: "" };
    }

    const isHangul = /[가-힣]/.test(name);
    const parts = name.split(" ");
    if (parts.length > 1) {
      return isHangul
        ? { familyName: parts[0], givenName: parts.slice(1).join(" ") }
        : { familyName: parts[parts.length - 1], givenName: parts.slice(0, -1).join(" ") };
    }

    if (isHangul && name.length >= 2) {
      const surnameLength = name.length >= 3 && KOREAN_COMPOUND_SURNAMES.includes(name.slice(0, 2)) ? 2 : 1;
      return { familyName: name.slice(0, surnameLength), givenName: name.slice(surnameLength) };
    }

    return { familyName: "", givenName: name };
  }

  function normalizePhoneNumber(rawValue) {
    return toSafeText(rawValue).replace(/\D/g, "");
  }

  function normalizeBirthDate(rawValue) {
    if (!rawValue) {
      return "";
    }

    const digits = toSafeText(rawValue).replace(/\D/g, "");
    if (digits.length < 8) {
      return "";
    }

    const year = digits.slice(0, 4);
    const month = digits.slice(4, 6);
    const day = digits.slice(6, 8);
    const monthNumber = Number(month);
    const dayNumber = Number(day);

    if (
      year.length !== 4 ||
      !Number.isInteger(monthNumber) ||
      !Number.isInteger(dayNumber) ||
      monthNumber < 1 ||
      monthNumber > 12 ||
      dayNumber < 1 ||
      dayNumber > 31
    ) {
      return "";
    }

    return `${year}-${month}-${day}`;
  }

  function normalizeBirthDateValueForElement(element, rawValue) {
    const normalized = normalizeBirthDate(rawValue);
    if (!normalized) {
      return "";
    }

    if (element instanceof HTMLInputElement && element.type === "date") {
      return normalized;
    }

    const digits = normalized.replace(/\D/g, "");
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return normalized;
    }

    const context = [
      element.placeholder,
      element.name,
      element.id,
      element.getAttribute("aria-label"),
      ContentApp.readLabelText(element),
      ContentApp.readNearbyText(element)
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const maxLength = ContentApp.getElementMaxLength(element);
    if (
      maxLength > 0 && maxLength <= 6 ||
      /6자리|yymmdd|주민등록번호앞|주민번호앞|생년월일6/.test(context.replace(/\s+/g, ""))
    ) {
      return digits.slice(2);
    }

    if (
      maxLength === 8 ||
      /yyyymmdd|8자리/.test(context.replace(/\s+/g, ""))
    ) {
      return digits;
    }

    return normalized;
  }

  function normalizeResidentRegistrationDigit(rawValue) {
    return toSafeText(rawValue).replace(/\D/g, "").slice(0, 1);
  }

  function deriveResidentRegistrationDigit(profile) {
    const birthDate = normalizeBirthDate(profile?.birthDate);
    if (!birthDate) {
      return "";
    }

    const canonicalGender = ContentApp.getCanonicalFieldValue("gender", profile?.gender);
    if (canonicalGender !== "남성" && canonicalGender !== "여성") {
      return "";
    }

    const year = Number(birthDate.slice(0, 4));
    if (!Number.isInteger(year)) {
      return "";
    }

    if (year >= 2000) {
      return canonicalGender === "남성" ? "3" : "4";
    }

    return canonicalGender === "남성" ? "1" : "2";
  }

  Object.assign(ContentApp, {
    loadSettings,
    normalizeSettings,
    normalizeProfileRecord,
    hasLegacyProfileData,
    toSafeText,
    normalizeProfile,
    getProfileValueForField,
    splitPersonName,
    normalizePhoneNumber,
    normalizeBirthDate,
    normalizeBirthDateValueForElement,
    normalizeResidentRegistrationDigit,
    deriveResidentRegistrationDigit
  });
})(globalThis);
