(function initPopupConstants(globalScope) {
  const PopupApp = globalScope.ProfileAutofillPopup || (globalScope.ProfileAutofillPopup = {});

  PopupApp.STORAGE_KEY = "profileAutofillSettings";
  PopupApp.DEFAULT_STATUS_MESSAGE = "입력하면 자동으로 저장돼요.";
  PopupApp.PROFILE_FIELDS = [
    "fullName",
    "englishLastName",
    "englishFirstName",
    "email",
    "phone",
    "carrier",
    "company",
    "gender",
    "birthDate",
    "postalCode",
    "addressLine1",
    "addressLine2"
  ];

  PopupApp.DEFAULT_PROFILE = Object.freeze({
    fullName: "",
    englishLastName: "",
    englishFirstName: "",
    email: "",
    phone: "",
    carrier: "",
    company: "",
    gender: "",
    birthDate: "",
    postalCode: "",
    addressLine1: "",
    addressLine2: ""
  });

  PopupApp.DEFAULT_SETTINGS = Object.freeze({
    enableSuggestions: true,
    autoAgreeTerms: false,
    theme: "system",
    activeProfileId: "",
    profiles: []
  });
})(globalThis);
