(function initPopupView(globalScope) {
  const PopupApp = globalScope.ProfileAutofillPopup || (globalScope.ProfileAutofillPopup = {});
  const { DEFAULT_PROFILE, PROFILE_FIELDS, ProfileDomainService } = PopupApp;

  const CARRIER_BASES = ["SKT", "KT", "LGU+"];
  const MVNO_SUFFIX = " 알뜰폰";
  const TEXT_FIELDS = ["fullName", "email", "company", "postalCode", "addressLine1", "addressLine2"];

  function formatPhone(digits) {
    const value = String(digits || "").replace(/\D/g, "").slice(0, 11);
    if (value.startsWith("02")) {
      if (value.length <= 2) return value;
      if (value.length <= 5) return `${value.slice(0, 2)}-${value.slice(2)}`;
      if (value.length <= 9) return `${value.slice(0, 2)}-${value.slice(2, value.length - 4)}-${value.slice(-4)}`;
      return `${value.slice(0, 2)}-${value.slice(2, 6)}-${value.slice(6, 10)}`;
    }
    if (value.length <= 3) return value;
    if (value.length <= 7) return `${value.slice(0, 3)}-${value.slice(3)}`;
    if (value.length <= 10) return `${value.slice(0, 3)}-${value.slice(3, 6)}-${value.slice(6)}`;
    return `${value.slice(0, 3)}-${value.slice(3, 7)}-${value.slice(7)}`;
  }

  function formatBirthDate(raw) {
    const digits = String(raw || "").replace(/\D/g, "").slice(0, 8);
    if (digits.length <= 4) return digits;
    if (digits.length <= 6) return `${digits.slice(0, 4)}.${digits.slice(4)}`;
    return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6)}`;
  }

  function getInitial(profileRecord) {
    const source = (profileRecord?.profile?.fullName || profileRecord?.name || "").trim();
    return source ? Array.from(source)[0].toUpperCase() : "+";
  }

  class PopupView {
    constructor(doc) {
      this.doc = doc;
      const $ = (id) => doc.getElementById(id);
      this.refs = {
        form: $("profile-form"),
        status: $("status"),
        saveState: $("saveState"),
        saveStateText: $("saveStateText"),
        editorScroll: $("editorScroll"),
        createProfileButton: $("createProfileButton"),
        deleteProfileButton: $("deleteProfileButton"),
        deleteProfileLabel: $("deleteProfileLabel"),
        enableSuggestions: $("enableSuggestions"),
        autoAgreeTerms: $("autoAgreeTerms"),
        profileSelect: $("profileSelect"),
        profileName: $("profileName"),
        profileAvatar: $("profileAvatar"),
        progressBar: $("progressBar"),
        fullName: $("fullName"),
        email: $("email"),
        phone: $("phone"),
        carrier: $("carrier"),
        carrierMvno: $("carrierMvno"),
        company: $("company"),
        gender: $("gender"),
        birthDate: $("birthDate"),
        postalCode: $("postalCode"),
        addressLine1: $("addressLine1"),
        addressLine2: $("addressLine2"),
        pageCard: $("pageCard"),
        pageTitle: $("pageTitle"),
        pageMeta: $("pageMeta"),
        pageAction: $("pageAction")
      };
      this.carrierChips = Array.from(doc.querySelectorAll("[data-carrier]"));
      this.genderItems = Array.from(doc.querySelectorAll("[data-gender]"));
      this.tabs = Array.from(doc.querySelectorAll("[role='tab']"));
      this.panels = Array.from(doc.querySelectorAll("[data-panel]"));
      this.toastTimer = null;

      this.pickerConfigs = {
        profile: {
          key: "profile",
          root: $("profilePicker"),
          trigger: $("profilePickerTrigger"),
          menu: $("profilePickerMenu"),
          valueNode: $("profilePickerValue"),
          metaNode: $("profilePickerMeta")
        }
      };
    }

    bind(controller) {
      const { refs } = this;

      refs.form.addEventListener("submit", (event) => {
        event.preventDefault();
        controller.flushSave();
      });
      refs.form.addEventListener("input", (event) => {
        if (event.target === refs.enableSuggestions || event.target === refs.autoAgreeTerms) {
          return;
        }
        if (event.target === refs.phone) this.reformat(refs.phone, formatPhone);
        if (event.target === refs.birthDate) this.reformat(refs.birthDate, formatBirthDate);
        controller.handleFieldInput();
      });
      refs.form.addEventListener("focusout", () => controller.flushSave());
      refs.enableSuggestions.addEventListener("change", () => controller.handleSettingsChange());
      refs.autoAgreeTerms.addEventListener("change", () => controller.handleSettingsChange());

      this.carrierChips.forEach((chip) => chip.addEventListener("click", () => {
        const base = chip.dataset.carrier;
        const current = this.getCarrierParts();
        this.setCarrier(current.base === base ? "" : base, current.mvno);
        controller.handleFieldInput({ immediate: true });
      }));
      refs.carrierMvno.addEventListener("click", () => {
        const current = this.getCarrierParts();
        this.setCarrier(current.base, !current.mvno);
        controller.handleFieldInput({ immediate: true });
      });
      this.genderItems.forEach((item) => item.addEventListener("click", () => {
        this.setGender(refs.gender.value === item.dataset.gender ? "" : item.dataset.gender);
        controller.handleFieldInput({ immediate: true });
      }));
      this.bindRadioKeys(this.carrierChips);
      this.bindRadioKeys(this.genderItems);

      this.tabs.forEach((tab) => {
        tab.addEventListener("click", () => this.setActiveTab(tab.dataset.tab));
        tab.addEventListener("keydown", (event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const index = this.tabs.indexOf(tab);
          const next = event.key === "Home" ? 0
            : event.key === "End" ? this.tabs.length - 1
              : (index + (event.key === "ArrowLeft" ? -1 : 1) + this.tabs.length) % this.tabs.length;
          this.setActiveTab(this.tabs[next].dataset.tab, true);
        });
      });

      refs.createProfileButton.addEventListener("click", () => controller.handleCreateProfile());
      refs.deleteProfileButton.addEventListener("click", () => controller.handleDeleteProfile());
      refs.pageAction.addEventListener("click", () => controller.handlePageAction());

      const profilePicker = this.pickerConfigs.profile;
      profilePicker.trigger.addEventListener("click", (event) => controller.handlePickerToggle("profile", event));
      profilePicker.menu.addEventListener("click", (event) => controller.handleProfilePickerClick(event));
      profilePicker.trigger.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        controller.openPicker("profile");
        this.focusPickerOption("profile", event.key, true);
      });
      profilePicker.menu.addEventListener("keydown", (event) => {
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          this.focusPickerOption("profile", event.key);
        }
      });

      this.doc.addEventListener("mousedown", (event) => controller.handleDocumentPointerDown(event));
      this.doc.addEventListener("focusin", (event) => controller.handleDocumentPointerDown(event));
      this.doc.addEventListener("keydown", (event) => controller.handleGlobalKeydown(event));
      this.doc.addEventListener("visibilitychange", () => {
        if (this.doc.visibilityState === "hidden") controller.flushSave();
      });
      globalScope.addEventListener?.("pagehide", () => controller.flushSave());
    }

    bindRadioKeys(items) {
      items.forEach((item, index) => item.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
        const next = items[(index + step + items.length) % items.length];
        next.focus();
        next.click();
      }));
    }

    reformat(input, formatter) {
      const before = input.value;
      const caretFromEnd = before.length - (input.selectionEnd ?? before.length);
      const formatted = formatter(before);
      if (formatted !== before) {
        input.value = formatted;
        const caret = Math.max(0, formatted.length - caretFromEnd);
        try { input.setSelectionRange(caret, caret); } catch { /* type=email */ }
      }
    }

    setActiveTab(name, focus = false) {
      this.tabs.forEach((tab) => {
        const selected = tab.dataset.tab === name;
        tab.setAttribute("aria-selected", selected ? "true" : "false");
        tab.tabIndex = selected ? 0 : -1;
        if (selected && focus) tab.focus();
      });
      this.panels.forEach((panel) => {
        const show = panel.dataset.panel === name;
        // Animate only on a tab switch, never on the first paint.
        panel.dataset.animate = show && panel.hidden ? "true" : "false";
        panel.hidden = !show;
      });
      this.refs.editorScroll.scrollTop = 0;
    }

    render(settings, uiState) {
      const activeProfile = ProfileDomainService.getActiveProfile(settings);
      this.applyGlobalSettings(settings);
      this.applyProfile(activeProfile);
      this.renderSummary(settings);
      this.syncDeleteButton(activeProfile, uiState.deleteArmedProfileId);
    }

    // Updates everything except the inputs, so typing never loses the caret.
    renderSummary(settings) {
      const activeProfile = ProfileDomainService.getActiveProfile(settings);
      this.renderProfilePicker(settings.profiles, activeProfile);
      const filled = ProfileDomainService.getFilledFieldCount(activeProfile?.profile);
      const ratio = activeProfile ? Math.round((filled / PROFILE_FIELDS.length) * 100) : 0;
      this.refs.progressBar.style.setProperty("--progress", `${ratio}%`);
      this.refs.progressBar.parentElement.dataset.complete = ratio >= 100 ? "true" : "false";
      this.refs.profileAvatar.textContent = getInitial(activeProfile);
    }

    applyGlobalSettings(settings) {
      this.refs.enableSuggestions.checked = Boolean(settings.enableSuggestions);
      this.refs.autoAgreeTerms.checked = Boolean(settings.autoAgreeTerms);
    }

    applyProfile(profileRecord) {
      const profile = profileRecord?.profile || DEFAULT_PROFILE;
      this.refs.profileName.value = profileRecord?.name || "";
      TEXT_FIELDS.forEach((field) => { this.refs[field].value = profile[field] || ""; });
      this.refs.phone.value = formatPhone(ProfileDomainService.normalizePhoneNumber(profile.phone));
      const birth = ProfileDomainService.normalizeBirthDate(profile.birthDate);
      this.refs.birthDate.value = birth ? birth.replace(/-/g, ".") : "";
      const carrier = String(profile.carrier || "");
      this.setCarrier(CARRIER_BASES.find((base) => carrier.startsWith(base)) || "", carrier.endsWith(MVNO_SUFFIX.trim()));
      this.setGender(profile.gender || "");
    }

    getCarrierParts() {
      const value = this.refs.carrier.value || "";
      return {
        base: CARRIER_BASES.find((base) => value.startsWith(base)) || "",
        mvno: this.refs.carrierMvno.getAttribute("aria-pressed") === "true"
      };
    }

    setCarrier(base, mvno) {
      this.refs.carrier.value = base ? `${base}${mvno ? MVNO_SUFFIX : ""}` : "";
      this.refs.carrierMvno.setAttribute("aria-pressed", mvno ? "true" : "false");
      this.carrierChips.forEach((chip) => {
        const selected = chip.dataset.carrier === base;
        chip.setAttribute("aria-checked", selected ? "true" : "false");
        chip.tabIndex = selected || (!base && chip === this.carrierChips[0]) ? 0 : -1;
      });
    }

    setGender(value) {
      this.refs.gender.value = value;
      this.genderItems.forEach((item, index) => {
        const selected = item.dataset.gender === value;
        item.setAttribute("aria-checked", selected ? "true" : "false");
        item.tabIndex = selected || (!value && index === 0) ? 0 : -1;
      });
    }

    renderProfilePicker(profiles, activeProfile) {
      const config = this.pickerConfigs.profile;
      this.refs.profileSelect.value = activeProfile?.id || "";

      if (!profiles.length) {
        config.valueNode.textContent = "새 프로필";
        config.metaNode.textContent = "정보를 입력하면 자동으로 저장돼요";
        config.trigger.disabled = true;
        const empty = this.doc.createElement("div");
        empty.className = "menu__empty";
        empty.textContent = "저장된 프로필이 없습니다.";
        config.menu.replaceChildren(empty);
        return;
      }

      const describe = (record) => {
        const filled = ProfileDomainService.getFilledFieldCount(record.profile);
        const who = record.profile?.fullName?.trim();
        return `${who ? `${who} · ` : ""}${filled}/${PROFILE_FIELDS.length}개 입력`;
      };

      config.valueNode.textContent = activeProfile?.name || "프로필 선택";
      config.metaNode.textContent = activeProfile ? describe(activeProfile) : `${profiles.length}개 프로필`;
      config.trigger.disabled = profiles.length < 2 && !activeProfile;

      const fragment = this.doc.createDocumentFragment();
      profiles.forEach((record) => {
        const isActive = record.id === activeProfile?.id;
        const option = this.doc.createElement("button");
        option.type = "button";
        option.className = "menu__option";
        option.dataset.profileId = record.id;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", isActive ? "true" : "false");
        option.tabIndex = isActive ? 0 : -1;

        const avatar = this.doc.createElement("span");
        avatar.className = "avatar avatar--sm";
        avatar.textContent = getInitial(record);
        const copy = this.doc.createElement("span");
        copy.className = "menu__copy";
        const title = this.doc.createElement("strong");
        title.className = "menu__title";
        title.textContent = record.name;
        const meta = this.doc.createElement("span");
        meta.className = "menu__meta";
        meta.textContent = describe(record);
        copy.append(title, meta);
        const check = this.doc.createElementNS("http://www.w3.org/2000/svg", "svg");
        check.setAttribute("class", "icon icon--sm menu__check");
        check.setAttribute("aria-hidden", "true");
        const use = this.doc.createElementNS("http://www.w3.org/2000/svg", "use");
        use.setAttribute("href", "#i-check");
        check.appendChild(use);

        option.append(avatar, copy, check);
        fragment.append(option);
      });
      config.menu.replaceChildren(fragment);
    }

    readGlobalSettings() {
      return {
        enableSuggestions: this.refs.enableSuggestions.checked,
        autoAgreeTerms: this.refs.autoAgreeTerms.checked
      };
    }

    readProfileForm() {
      return {
        profileName: this.refs.profileName.value,
        fullName: this.refs.fullName.value.trim(),
        email: this.refs.email.value.trim(),
        phone: ProfileDomainService.normalizePhoneNumber(this.refs.phone.value),
        carrier: this.refs.carrier.value,
        company: this.refs.company.value.trim(),
        gender: this.refs.gender.value,
        birthDate: ProfileDomainService.normalizeBirthDate(this.refs.birthDate.value),
        postalCode: this.refs.postalCode.value.trim(),
        addressLine1: this.refs.addressLine1.value.trim(),
        addressLine2: this.refs.addressLine2.value.trim()
      };
    }

    setSaveState(state) {
      const labels = { idle: "자동 저장", saving: "저장 중", saved: "저장됨", error: "저장 실패" };
      this.refs.saveState.dataset.state = state;
      this.refs.saveStateText.textContent = labels[state] || labels.idle;
    }

    setStatus(message, tone = "idle") {
      const toast = this.refs.status;
      globalScope.clearTimeout(this.toastTimer);
      toast.textContent = message || "";
      toast.dataset.state = tone;
      toast.dataset.visible = message ? "true" : "false";
      if (message) {
        this.toastTimer = globalScope.setTimeout(() => { toast.dataset.visible = "false"; }, tone === "warning" ? 2600 : 2000);
      }
    }

    renderPageStatus(status) {
      const { pageCard, pageTitle, pageMeta, pageAction } = this.refs;
      pageCard.dataset.state = status.state;
      pageTitle.textContent = status.title;
      pageMeta.textContent = status.meta;
      pageAction.hidden = !status.action;
      pageAction.disabled = Boolean(status.busy);
      pageAction.textContent = status.action || "";
      pageAction.classList.toggle("pill-button--quiet", status.state === "offline");
    }

    syncDeleteButton(activeProfile, armedProfileId) {
      const armed = Boolean(armedProfileId && activeProfile?.id === armedProfileId);
      this.refs.deleteProfileButton.disabled = !activeProfile;
      this.refs.deleteProfileButton.dataset.armed = armed ? "true" : "false";
      this.refs.deleteProfileLabel.textContent = armed ? "한 번 더 누르면 삭제돼요" : "이 프로필 삭제";
    }

    focusProfileName() {
      this.setActiveTab("basic");
      this.refs.fullName.focus();
    }

    isPickerDisabled(key) {
      return Boolean(this.pickerConfigs[key]?.trigger.disabled);
    }

    containsPickerTarget(key, target) {
      return Boolean(this.pickerConfigs[key]?.root.contains(target));
    }

    focusPickerTrigger(key) {
      this.pickerConfigs[key]?.trigger.focus();
    }

    focusPickerOption(key, direction, initial = false) {
      const options = Array.from(this.pickerConfigs[key].menu.querySelectorAll("button[role='option']"));
      if (!options.length) {
        return;
      }
      let index = options.indexOf(this.doc.activeElement);
      if (initial) {
        index = options.findIndex((option) => option.getAttribute("aria-selected") === "true");
        if (index < 0) index = direction === "ArrowUp" ? options.length - 1 : 0;
      } else if (direction === "Home") {
        index = 0;
      } else if (direction === "End") {
        index = options.length - 1;
      } else {
        index = (index + (direction === "ArrowUp" ? -1 : 1) + options.length) % options.length;
      }
      options.forEach((option, optionIndex) => { option.tabIndex = optionIndex === index ? 0 : -1; });
      options[index].focus();
    }

    setPickerOpenState(key, isOpen) {
      const config = this.pickerConfigs[key];
      if (!config) return;
      config.root.dataset.open = isOpen ? "true" : "false";
      config.trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
    }

    updatePickerPlacement() {
      // The menu is anchored with CSS; nothing to measure.
    }
  }

  PopupApp.formatPhone = formatPhone;
  PopupApp.formatBirthDate = formatBirthDate;
  PopupApp.PopupView = PopupView;
})(globalThis);
