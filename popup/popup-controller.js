(function initPopupController(globalScope) {
  const PopupApp = globalScope.ProfileAutofillPopup || (globalScope.ProfileAutofillPopup = {});
  const { ProfileDomainService } = PopupApp;

  const SAVE_DEBOUNCE_MS = 350;

  // Korean particles depend on the last syllable: 을/를, 으로/로.
  function withParticle(word, pair) {
    const text = String(word || "");
    const code = text.charCodeAt(text.length - 1) - 0xac00;
    const hasFinal = code >= 0 && code <= 11171 && code % 28 !== 0;
    const finalIsRieul = hasFinal && code % 28 === 8;
    if (pair === "을/를") return `'${text}'${hasFinal ? "을" : "를"}`;
    if (pair === "으로/로") return `'${text}'${hasFinal && !finalIsRieul ? "으로" : "로"}`;
    return `'${text}'`;
  }

  class PopupController {
    constructor(view, repository, pageBridge = PopupApp.PageBridge ? new PopupApp.PageBridge() : null) {
      this.view = view;
      this.repository = repository;
      this.pageBridge = pageBridge;
      this.state = {
        settings: ProfileDomainService.normalizeSettings(null),
        saveTimer: null,
        savedTimer: null,
        dirty: false,
        savePromise: Promise.resolve(),
        openPickerKey: "",
        tab: null,
        page: { state: "checking" }
      };
    }

    async init() {
      this.view.bind(this);
      this.state.settings = await this.repository.load();
      this.render();
      void this.refreshPageStatus();
    }

    render() {
      this.view.render(this.state.settings);
    }

    async toggleTheme() {
      const current = this.view.getEffectiveTheme(this.state.settings.theme);
      const next = current === "dark" ? "light" : "dark";
      this.state.settings = { ...this.state.settings, theme: next };
      this.view.applyTheme(next);
      await this.persistSettings();
    }

    // ---- Autosave -------------------------------------------------------

    handleFieldInput({ immediate = false } = {}) {
      this.state.dirty = true;
      this.view.setSaveState("saving");
      globalScope.clearTimeout(this.state.saveTimer);
      this.state.saveTimer = globalScope.setTimeout(() => void this.flushSave(), immediate ? 0 : SAVE_DEBOUNCE_MS);
    }

    flushSave() {
      globalScope.clearTimeout(this.state.saveTimer);
      if (!this.state.dirty) {
        return this.state.savePromise;
      }

      this.state.dirty = false;
      this.applyFormStateToSettings({ createIfMissing: true });
      this.state.savePromise = this.persistSettings()
        .then(() => {
          this.view.renderSummary(this.state.settings);
          this.markSaved();
        })
        .catch(() => {
          this.state.dirty = true;
          this.view.setSaveState("error");
        });
      return this.state.savePromise;
    }

    markSaved() {
      this.view.setSaveState("saved");
      globalScope.clearTimeout(this.state.savedTimer);
      this.state.savedTimer = globalScope.setTimeout(() => this.view.setSaveState("idle"), 1600);
    }

    // ---- Profiles -------------------------------------------------------

    async createProfile(preferredName = "") {
      await this.flushSave();
      this.closeAllPickers();

      const sanitized = ProfileDomainService.sanitizeProfileName(preferredName);
      const newProfile = ProfileDomainService.createEmptyProfileRecord(this.state.settings.profiles, sanitized);
      this.state.settings.profiles = [...this.state.settings.profiles, newProfile];
      this.state.settings.activeProfileId = newProfile.id;

      await this.persistSettings();
      this.render();
      this.view.focusFirstField();
      this.setStatus(`${withParticle(newProfile.name, "을/를")} 추가했어요`, "success");
    }

    async renameActiveProfile(nextName) {
      const active = ProfileDomainService.getActiveProfile(this.state.settings);
      const sanitized = ProfileDomainService.sanitizeProfileName(nextName);
      if (!active || !sanitized) {
        return;
      }

      await this.flushSave();
      this.state.settings.profiles = this.state.settings.profiles.map((profile) => (
        profile.id === active.id ? { ...profile, name: sanitized, updatedAt: Date.now() } : profile
      ));
      await this.persistSettings();
      this.render();
      this.setStatus("프로필 이름을 바꿨어요", "success");
    }

    async deleteActiveProfile() {
      const activeProfile = ProfileDomainService.getActiveProfile(this.state.settings);
      if (!activeProfile) {
        return;
      }

      globalScope.clearTimeout(this.state.saveTimer);
      this.state.dirty = false;

      const wasMulti = this.state.settings.profiles.length > 1;
      const index = this.state.settings.profiles.findIndex((profile) => profile.id === activeProfile.id);
      const remaining = this.state.settings.profiles.filter((profile) => profile.id !== activeProfile.id);
      const next = remaining.length ? remaining[Math.min(index, remaining.length - 1)] : null;

      this.state.settings.profiles = remaining;
      this.state.settings.activeProfileId = next?.id || "";

      await this.persistSettings();
      this.render();
      this.setStatus(
        wasMulti ? `${withParticle(activeProfile.name, "을/를")} 삭제했어요` : "저장된 정보를 삭제했어요",
        "success"
      );
    }

    handlePickerToggle(key, event) {
      event.preventDefault();
      if (this.state.openPickerKey === key) {
        this.closePicker(key);
        return;
      }
      this.openPicker(key);
    }

    async handleProfilePickerClick(event) {
      const actionButton = event.target.closest("button[data-profile-action]");
      if (actionButton) {
        const action = actionButton.dataset.profileAction;
        this.closePicker("profile");
        const active = ProfileDomainService.getActiveProfile(this.state.settings);
        if (action === "create") {
          this.view.openCreateProfileSheet((name) => void this.createProfile(name));
        } else if (action === "rename" && active) {
          this.view.openRenameProfileSheet(active.name, (name) => void this.renameActiveProfile(name));
        } else if (action === "delete" && active) {
          this.view.openDeleteProfileSheet(active.name, this.state.settings.profiles.length > 1, () => void this.deleteActiveProfile());
        }
        return;
      }

      const option = event.target.closest("button[data-profile-id]");
      if (!option) {
        return;
      }

      const targetId = option.dataset.profileId;
      this.closePicker("profile");
      this.view.focusPickerTrigger("profile");
      if (!targetId || targetId === this.state.settings.activeProfileId) {
        return;
      }

      await this.flushSave();
      this.state.settings.activeProfileId = targetId;
      await this.persistSettings();
      this.render();
      const active = ProfileDomainService.getActiveProfile(this.state.settings);
      this.setStatus(`${withParticle(active?.name || "프로필", "으로/로")} 전환했어요`, "success");
    }

    handleDocumentPointerDown(event) {
      if (!this.state.openPickerKey) {
        return;
      }
      if (this.view.containsPickerTarget(this.state.openPickerKey, event.target)) {
        return;
      }
      this.closeAllPickers();
    }

    handleGlobalKeydown(event) {
      if (event.key !== "Escape" || !this.state.openPickerKey) {
        return;
      }
      const key = this.state.openPickerKey;
      event.preventDefault();
      this.closeAllPickers();
      this.view.focusPickerTrigger(key);
    }

    openPicker(key) {
      this.closeAllPickers(key);
      this.state.openPickerKey = key;
      this.view.setPickerOpenState(key, true);
    }

    closePicker(key) {
      this.view.setPickerOpenState(key, false);
      if (this.state.openPickerKey === key) {
        this.state.openPickerKey = "";
      }
    }

    closeAllPickers(exceptKey = "") {
      Object.keys(this.view.pickerConfigs).forEach((key) => {
        if (key !== exceptKey) {
          this.closePicker(key);
        }
      });
    }

    // ---- Current page (Slim diagnostic strip for abnormal pages only) ---

    async refreshPageStatus() {
      const bridge = this.pageBridge;
      if (!bridge || !globalScope.chrome?.tabs) {
        this.renderPage({ state: "ready", title: "" });
        return;
      }

      const tab = await bridge.getActiveTab();
      this.state.tab = tab;
      const info = bridge.describeTab(tab);
      if (info.reason === "excluded") {
        this.renderPage({ state: "excluded", title: ".dev 사이트에서는 자동 입력이 꺼져 있어요" });
        return;
      }
      if (!tab || !info.supported) {
        this.renderPage({ state: "unsupported", title: "이 페이지에서는 자동 입력을 쓸 수 없어요" });
        return;
      }

      try {
        const result = await bridge.probe(tab.id);
        this.state.page.host = info.host;
        if (!result.alive) {
          this.renderPage({
            state: "offline",
            title: "페이지 연결이 잠깐 끊겼어요",
            action: "다시 연결"
          });
          return;
        }

        this.renderPage({ state: "ready", title: "" });
      } catch {
        this.renderPage({
          state: info.host === "로컬 파일" ? "offline" : "unsupported",
          title: info.host === "로컬 파일" ? "파일 URL 액세스 권한이 필요해요" : "이 페이지에서는 자동 입력을 쓸 수 없어요"
        });
      }
    }

    async handlePageAction() {
      const tab = this.state.tab;
      const page = this.state.page;
      if (!tab || !this.pageBridge || page.state !== "offline") {
        return;
      }

      this.renderPage({ ...page, busy: true, title: "다시 연결하는 중..." });
      try {
        await this.pageBridge.reconnect(tab.id);
        this.setStatus("페이지를 다시 연결했어요", "success");
      } catch {
        this.setStatus("이 페이지는 새로고침이 필요해요", "warning");
      }
      await this.refreshPageStatus();
    }

    renderPage(page) {
      this.state.page = { ...this.state.page, ...page };
      this.view.renderPageStatus({ action: "", busy: false, ...page });
    }

    // ---- Settings model -------------------------------------------------

    applyFormStateToSettings({ createIfMissing = false } = {}) {
      let activeProfile = ProfileDomainService.getActiveProfile(this.state.settings);
      const formValues = this.view.readProfileForm();
      if (!activeProfile) {
        if (!createIfMissing) {
          return null;
        }

        activeProfile = ProfileDomainService.createEmptyProfileRecord(
          this.state.settings.profiles,
          ProfileDomainService.getNextProfileName(this.state.settings.profiles)
        );
        this.state.settings.profiles = [...this.state.settings.profiles, activeProfile];
        this.state.settings.activeProfileId = activeProfile.id;
      }

      const nextProfile = {
        ...activeProfile,
        name: activeProfile.name || ProfileDomainService.getNextProfileName(this.state.settings.profiles),
        updatedAt: Date.now(),
        profile: ProfileDomainService.normalizeProfile({
          fullName: formValues.fullName,
          englishLastName: formValues.englishLastName,
          englishFirstName: formValues.englishFirstName,
          email: formValues.email,
          phone: formValues.phone,
          carrier: formValues.carrier,
          company: formValues.company,
          gender: formValues.gender,
          birthDate: formValues.birthDate,
          postalCode: formValues.postalCode,
          addressLine1: formValues.addressLine1,
          addressLine2: formValues.addressLine2
        })
      };

      this.state.settings.profiles = this.state.settings.profiles.some((profile) => profile.id === nextProfile.id)
        ? this.state.settings.profiles.map((profile) => (profile.id === nextProfile.id ? nextProfile : profile))
        : [...this.state.settings.profiles, nextProfile];
      this.state.settings.activeProfileId = nextProfile.id;
      return nextProfile;
    }

    async persistSettings() {
      this.state.settings = ProfileDomainService.normalizeSettings(this.state.settings);
      await this.repository.save(this.state.settings);
    }

    setStatus(message, tone = "idle") {
      this.view.setStatus(message, tone);
    }
  }

  PopupApp.withParticle = withParticle;
  PopupApp.PopupController = PopupController;
})(globalThis);
