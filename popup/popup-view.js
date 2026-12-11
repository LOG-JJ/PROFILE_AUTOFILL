(function initPopupView(globalScope) {
  const PopupApp = globalScope.ProfileAutofillPopup || (globalScope.ProfileAutofillPopup = {});
  const { DEFAULT_PROFILE, PROFILE_FIELDS, ProfileDomainService } = PopupApp;

  const CARRIER_BASES = ["SKT", "KT", "LGU+"];
  const MVNO_SUFFIX = " 알뜰폰";
  const BASIC_FIELDS = ["fullName", "englishLastName", "englishFirstName", "phone", "birthDate", "email", "company", "gender", "carrier"];
  const ADDRESS_FIELDS = ["postalCode", "addressLine1", "addressLine2"];
  const TEXT_FIELDS = ["fullName", "englishLastName", "englishFirstName", "email", "company", "postalCode", "addressLine1", "addressLine2"];
  const COPY_LABELS = {
    fullName: "이름",
    englishLastName: "영문 성",
    englishFirstName: "영문 이름",
    phone: "휴대폰 번호",
    birthDate: "생년월일",
    email: "이메일",
    company: "회사",
    postalCode: "우편번호",
    addressLine1: "도로명 주소",
    addressLine2: "상세 주소"
  };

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

  function countFields(profile, fieldList) {
    if (!profile) return 0;
    return fieldList.filter((name) => Boolean(String(profile[name] || "").trim())).length;
  }

  function createSvgIcon(href, cls = "icon") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", cls);
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", href);
    svg.appendChild(use);
    return svg;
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
        themeToggle: $("themeToggle"),
        profileSelect: $("profileSelect"),
        profileCountBadge: $("profileCountBadge"),
        basicCount: $("basicCount"),
        addressCount: $("addressCount"),
        fullName: $("fullName"),
        englishLastName: $("englishLastName"),
        englishFirstName: $("englishFirstName"),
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
        pageAction: $("pageAction"),
        sheetLayer: $("sheetLayer"),
        sheetScrim: $("sheetScrim"),
        sheetContent: $("sheetContent")
      };
      this.carrierChips = Array.from(doc.querySelectorAll("[data-carrier]"));
      this.genderItems = Array.from(doc.querySelectorAll("[data-gender]"));
      this.tabs = Array.from(doc.querySelectorAll("[role='tab']"));
      this.panels = Array.from(doc.querySelectorAll("[data-panel]"));
      this.copyButtons = Array.from(doc.querySelectorAll("[data-copy]"));
      this.toastTimer = null;
      this.sheetOpen = false;

      this.pickerConfigs = {
        profile: {
          key: "profile",
          root: $("profilePicker"),
          trigger: $("profilePickerTrigger"),
          menu: $("profilePickerMenu"),
          valueNode: $("profilePickerValue")
        }
      };
    }

    bind(controller) {
      this.controller = controller;
      const { refs } = this;

      refs.form.addEventListener("submit", (event) => {
        event.preventDefault();
        controller.flushSave();
      });
      refs.form.addEventListener("input", (event) => {
        if (event.target === refs.phone) this.reformat(refs.phone, formatPhone);
        if (event.target === refs.birthDate) this.reformat(refs.birthDate, formatBirthDate);
        this.syncCopyButton(event.target);
        controller.handleFieldInput();
      });
      refs.form.addEventListener("focusout", () => controller.flushSave());

      this.copyButtons.forEach((button) => {
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => {
          const field = button.dataset.copy;
          const value = refs[field]?.value?.trim();
          if (!value) return;
          this.copyToClipboard(value);
          this.setStatus(`${COPY_LABELS[field] || "값"} 복사했어요`, "success");
        });
      });

      this.carrierChips.forEach((chip) => chip.addEventListener("click", () => {
        const base = chip.dataset.carrier;
        const current = this.getCarrierParts();
        this.setCarrier(current.base === base ? "" : base, current.mvno);
        controller.handleFieldInput({ immediate: true });
      }));
      refs.carrierMvno.addEventListener("click", () => {
        const current = this.getCarrierParts();
        this.setCarrier(current.base || "SKT", !current.mvno);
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

      refs.pageAction.addEventListener("click", () => controller.handlePageAction());
      refs.themeToggle?.addEventListener("click", () => controller.toggleTheme());
      refs.sheetScrim.addEventListener("click", () => this.closeSheet());
      globalScope.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
        if (!this.doc.documentElement.dataset.theme) {
          this.applyTheme("system");
        }
      });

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
      this.doc.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && this.sheetOpen) {
          event.preventDefault();
          this.closeSheet();
          return;
        }
        controller.handleGlobalKeydown(event);
      });
      this.doc.addEventListener("visibilitychange", () => {
        if (this.doc.visibilityState === "hidden") controller.flushSave();
      });
      globalScope.addEventListener?.("pagehide", () => controller.flushSave());
    }

    copyToClipboard(text) {
      try {
        if (globalScope.navigator?.clipboard?.writeText) {
          void globalScope.navigator.clipboard.writeText(text).catch(() => {});
          return;
        }
      } catch {
        // Ignore clipboard errors in non-secure test frames.
      }
    }

    syncCopyButton(input) {
      if (!input || typeof input.closest !== "function") return;
      const btn = input.closest(".ds-input-box")?.querySelector(".ds-copy-btn");
      if (btn) {
        btn.classList.toggle("has-val", Boolean(input.value && input.value.trim()));
      }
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
        try { input.setSelectionRange(caret, caret); } catch { /* ignore */ }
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
        panel.dataset.animate = show && panel.hidden ? "true" : "false";
        panel.hidden = !show;
      });
    }

    render(settings) {
      const activeProfile = ProfileDomainService.getActiveProfile(settings);
      this.applyTheme(settings.theme);
      this.applyProfile(activeProfile);
      this.renderSummary(settings);
    }

    getEffectiveTheme(theme = "system") {
      if (theme === "dark" || theme === "light") {
        return theme;
      }
      return globalScope.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
    }

    applyTheme(theme = "system") {
      const normalized = theme === "light" || theme === "dark" ? theme : "system";
      const root = this.doc.documentElement;
      if (normalized === "system") {
        delete root.dataset.theme;
      } else {
        root.dataset.theme = normalized;
      }
      try {
        if (normalized === "system") {
          globalScope.localStorage?.removeItem("paa_theme");
        } else {
          globalScope.localStorage?.setItem("paa_theme", normalized);
        }
      } catch {
        // Ignore storage errors in restricted contexts.
      }

      const effective = this.getEffectiveTheme(normalized);
      if (this.refs.themeToggle) {
        this.refs.themeToggle.dataset.effectiveTheme = effective;
        const label = effective === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환";
        this.refs.themeToggle.setAttribute("aria-label", label);
        this.refs.themeToggle.setAttribute("title", label);
      }
    }

    renderSummary(settings) {
      const activeProfile = ProfileDomainService.getActiveProfile(settings);
      this.renderProfilePicker(settings.profiles, activeProfile);
      this.refs.basicCount.textContent = String(countFields(activeProfile?.profile, BASIC_FIELDS));
      this.refs.addressCount.textContent = String(countFields(activeProfile?.profile, ADDRESS_FIELDS));
    }

    applyProfile(profileRecord) {
      const profile = profileRecord?.profile || DEFAULT_PROFILE;
      TEXT_FIELDS.forEach((field) => {
        this.refs[field].value = profile[field] || "";
        this.syncCopyButton(this.refs[field]);
      });
      this.refs.phone.value = formatPhone(ProfileDomainService.normalizePhoneNumber(profile.phone));
      this.syncCopyButton(this.refs.phone);
      const birth = ProfileDomainService.normalizeBirthDate(profile.birthDate);
      this.refs.birthDate.value = birth ? birth.replace(/-/g, ".") : "";
      this.syncCopyButton(this.refs.birthDate);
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
      const multi = profiles.length > 1;
      this.refs.profileSelect.value = activeProfile?.id || "";

      if (!activeProfile) {
        config.valueNode.textContent = "내 정보";
        this.refs.profileCountBadge.hidden = true;
      } else if (!multi) {
        config.valueNode.textContent = activeProfile.profile?.fullName?.trim() || activeProfile.name || "내 정보";
        this.refs.profileCountBadge.hidden = true;
      } else {
        config.valueNode.textContent = activeProfile.name;
        this.refs.profileCountBadge.textContent = String(profiles.length);
        this.refs.profileCountBadge.hidden = false;
      }

      const fragment = this.doc.createDocumentFragment();
      const heading = this.doc.createElement("div");
      heading.className = "pop-section-label";
      heading.textContent = multi ? "프로필 전환" : "현재 프로필";
      fragment.appendChild(heading);

      if (!profiles.length) {
        const empty = this.doc.createElement("div");
        empty.className = "pop-section-label";
        empty.textContent = "저장된 프로필이 없어요";
        fragment.appendChild(empty);
      } else {
        profiles.forEach((record) => {
          const isActive = record.id === activeProfile?.id;
          const filled = ProfileDomainService.getFilledFieldCount(record.profile);
          const who = record.profile?.fullName?.trim();
          const option = this.doc.createElement("button");
          option.type = "button";
          option.className = "pop-item tds-press";
          option.dataset.profileId = record.id;
          option.setAttribute("role", "menuitemradio");
          option.setAttribute("aria-selected", isActive ? "true" : "false");

          const avatar = this.doc.createElement("span");
          avatar.className = "pop-item__avatar";
          avatar.textContent = getInitial(record);

          const copy = this.doc.createElement("span");
          copy.className = "pop-item__copy";
          const title = this.doc.createElement("span");
          title.className = "pop-item__name";
          title.textContent = record.name;
          const meta = this.doc.createElement("span");
          meta.className = "pop-item__meta tds-num";
          meta.textContent = `${who ? `${who} · ` : ""}${filled}/${PROFILE_FIELDS.length} 입력`;
          copy.append(title, meta);

          const check = createSvgIcon("#i-check", "icon icon--sm pop-item__check");
          option.append(avatar, copy, check);
          fragment.appendChild(option);
        });
      }

      const divider = this.doc.createElement("div");
      divider.className = "pop-divider";
      fragment.appendChild(divider);

      const addBtn = this.doc.createElement("button");
      addBtn.type = "button";
      addBtn.id = "createProfileButton";
      addBtn.className = "pop-item pop-item--accent tds-press";
      addBtn.dataset.profileAction = "create";
      addBtn.setAttribute("role", "menuitem");
      addBtn.append(createSvgIcon("#i-plus", "icon icon--sm"), this.createSpan("다른 프로필 추가"));
      fragment.appendChild(addBtn);

      if (activeProfile) {
        const renameBtn = this.doc.createElement("button");
        renameBtn.type = "button";
        renameBtn.id = "renameProfileButton";
        renameBtn.className = "pop-item tds-press";
        renameBtn.dataset.profileAction = "rename";
        renameBtn.setAttribute("role", "menuitem");
        renameBtn.append(createSvgIcon("#i-edit", "icon icon--sm"), this.createSpan("프로필 이름 바꾸기"));
        fragment.appendChild(renameBtn);

        const deleteBtn = this.doc.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.id = "deleteProfileButton";
        deleteBtn.className = "pop-item pop-item--danger tds-press";
        deleteBtn.dataset.profileAction = "delete";
        deleteBtn.setAttribute("role", "menuitem");
        deleteBtn.append(
          createSvgIcon("#i-trash", "icon icon--sm"),
          this.createSpan(multi ? "이 프로필 삭제" : "저장된 정보 삭제")
        );
        fragment.appendChild(deleteBtn);
      }

      config.menu.replaceChildren(fragment);
    }

    createSpan(text) {
      const span = this.doc.createElement("span");
      span.textContent = text;
      return span;
    }

    // ---- Daystow Bottom Sheets (Add / Rename / Delete) -----------------

    openSheet(buildBody) {
      const { sheetLayer, sheetContent } = this.refs;
      sheetContent.replaceChildren();
      const handle = this.doc.createElement("div");
      handle.className = "ds-sheet__handle";
      sheetContent.appendChild(handle);
      buildBody(sheetContent);
      this.sheetOpen = true;
      sheetLayer.classList.add("is-open");
      sheetLayer.setAttribute("aria-hidden", "false");
    }

    closeSheet() {
      if (!this.sheetOpen) return;
      this.sheetOpen = false;
      this.refs.sheetLayer.classList.remove("is-open");
      this.refs.sheetLayer.setAttribute("aria-hidden", "true");
    }

    openCreateProfileSheet(onConfirm) {
      this.openSheet((root) => {
        const head = this.buildSheetHeader("다른 프로필 추가");
        const desc = this.doc.createElement("p");
        desc.className = "ds-sheet__desc tds-t7";
        desc.textContent = "가족 대리 입력이나 업무용 연락처를 따로 둘 때만 추가해요.";

        const presets = this.doc.createElement("div");
        presets.className = "ds-pills";
        presets.style.marginBottom = "14px";

        const field = this.doc.createElement("div");
        field.className = "ds-field";
        const label = this.doc.createElement("label");
        label.className = "ds-label tds-t7";
        label.htmlFor = "sheetProfileNameInput";
        label.textContent = "프로필 이름";
        const box = this.doc.createElement("div");
        box.className = "ds-input-box";
        const input = this.doc.createElement("input");
        input.id = "sheetProfileNameInput";
        input.className = "ds-input tds-t6";
        input.placeholder = "예: 가족, 회사 업무용";
        input.maxLength = 20;
        input.autocomplete = "off";
        box.appendChild(input);
        field.append(label, box);

        ["가족", "회사 업무용"].forEach((preset) => {
          const pill = this.doc.createElement("button");
          pill.type = "button";
          pill.className = "ds-pill tds-t7 tds-press";
          pill.textContent = preset;
          pill.addEventListener("click", () => {
            input.value = preset;
            input.focus();
          });
          presets.appendChild(pill);
        });

        const submit = () => {
          const value = input.value.trim();
          this.closeSheet();
          onConfirm(value);
        };
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        });

        const actions = this.buildSheetActions("추가하기", "primary", submit);
        root.append(head, desc, presets, field, actions);
        globalScope.setTimeout(() => input.focus(), 60);
      });
    }

    openRenameProfileSheet(currentName, onConfirm) {
      this.openSheet((root) => {
        const head = this.buildSheetHeader("프로필 이름 바꾸기");
        const field = this.doc.createElement("div");
        field.className = "ds-field";
        const label = this.doc.createElement("label");
        label.className = "ds-label tds-t7";
        label.htmlFor = "sheetRenameInput";
        label.textContent = "새 이름";
        const box = this.doc.createElement("div");
        box.className = "ds-input-box";
        const input = this.doc.createElement("input");
        input.id = "sheetRenameInput";
        input.className = "ds-input tds-t6";
        input.value = currentName || "";
        input.maxLength = 20;
        input.autocomplete = "off";
        box.appendChild(input);
        field.append(label, box);

        const submit = () => {
          const next = input.value.trim();
          if (!next) return;
          this.closeSheet();
          onConfirm(next);
        };
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        });

        const actions = this.buildSheetActions("저장하기", "primary", submit);
        root.append(head, field, actions);
        globalScope.setTimeout(() => {
          input.focus();
          input.select();
        }, 60);
      });
    }

    openDeleteProfileSheet(profileName, isMulti, onConfirm) {
      this.openSheet((root) => {
        const title = isMulti ? `‘${profileName}’ 프로필을 삭제할까요?` : "저장된 정보를 모두 삭제할까요?";
        const head = this.buildSheetHeader(title);
        const desc = this.doc.createElement("p");
        desc.className = "ds-sheet__desc tds-t7";
        desc.textContent = "입력해 둔 정보가 모두 지워지며 다시 되돌릴 수 없어요.";

        const actions = this.buildSheetActions("삭제하기", "danger", () => {
          this.closeSheet();
          onConfirm();
        });
        root.append(head, desc, actions);
      });
    }

    buildSheetHeader(titleText) {
      const head = this.doc.createElement("div");
      head.className = "ds-sheet__head";
      const title = this.doc.createElement("h2");
      title.className = "ds-sheet__title tds-t4";
      title.textContent = titleText;
      const closeBtn = this.doc.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "ds-sheet__close tds-press";
      closeBtn.setAttribute("aria-label", "닫기");
      closeBtn.appendChild(createSvgIcon("#i-x", "icon"));
      closeBtn.addEventListener("click", () => this.closeSheet());
      head.append(title, closeBtn);
      return head;
    }

    buildSheetActions(confirmLabel, tone, onConfirm) {
      const row = this.doc.createElement("div");
      row.className = "ds-sheet-cta-row";
      const cancel = this.doc.createElement("button");
      cancel.type = "button";
      cancel.className = "ds-cta ds-cta--weak tds-t6 tds-cta-press";
      cancel.textContent = "취소";
      cancel.addEventListener("click", () => this.closeSheet());

      const confirm = this.doc.createElement("button");
      confirm.type = "button";
      confirm.id = "sheetConfirmButton";
      confirm.className = `ds-cta ${tone === "danger" ? "ds-cta--danger" : ""} tds-t6 tds-cta-press`;
      confirm.textContent = confirmLabel;
      confirm.addEventListener("click", onConfirm);

      row.append(cancel, confirm);
      return row;
    }

    // ---- Form Read / Status / Page Notice -------------------------------

    readProfileForm() {
      return {
        fullName: this.refs.fullName.value.trim(),
        englishLastName: this.refs.englishLastName.value.trim(),
        englishFirstName: this.refs.englishFirstName.value.trim(),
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
        this.toastTimer = globalScope.setTimeout(() => {
          toast.dataset.visible = "false";
        }, tone === "warning" ? 2400 : 1900);
      }
    }

    // Show the slim notice strip ONLY for abnormal page states (offline / excluded / unsupported).
    renderPageStatus(status) {
      const { pageCard, pageTitle, pageAction } = this.refs;
      const showNotice = status.state === "offline" || status.state === "excluded" || status.state === "unsupported";
      pageCard.dataset.state = status.state;
      pageCard.hidden = !showNotice;
      pageTitle.textContent = status.title || "";
      pageAction.hidden = !status.action || status.state !== "offline";
      pageAction.disabled = Boolean(status.busy);
      pageAction.textContent = status.action || "";
    }

    focusFirstField() {
      this.setActiveTab("basic");
      this.refs.fullName.focus();
    }

    isPickerDisabled() {
      return false;
    }

    containsPickerTarget(key, target) {
      return Boolean(this.pickerConfigs[key]?.root.contains(target));
    }

    focusPickerTrigger(key) {
      this.pickerConfigs[key]?.trigger.focus();
    }

    focusPickerOption(key, direction, initial = false) {
      const options = Array.from(this.pickerConfigs[key].menu.querySelectorAll("button[role='menuitemradio'], button[role='menuitem']"));
      if (!options.length) return;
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
      options[index].focus();
    }

    setPickerOpenState(key, isOpen) {
      const config = this.pickerConfigs[key];
      if (!config) return;
      config.root.dataset.open = isOpen ? "true" : "false";
      config.trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
    }
  }

  PopupApp.formatPhone = formatPhone;
  PopupApp.formatBirthDate = formatBirthDate;
  PopupApp.PopupView = PopupView;
})(globalThis);
