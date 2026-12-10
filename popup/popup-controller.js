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
        deleteConfirmTimer: null,
        deleteArmedProfileId: "",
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
      this.view.render(this.state.settings, {
        deleteArmedProfileId: this.state.deleteArmedProfileId
      });

      if (this.state.openPickerKey && this.view.isPickerDisabled(this.state.openPickerKey)) {
        this.closePicker(this.state.openPickerKey);
      }
    }

    // ---- Autosave -------------------------------------------------------

    handleFieldInput({ immediate = false } = {}) {
      this.state.dirty = true;
      this.clearDeleteConfirmation();
      this.view.setSaveState("saving");
      globalScope.clearTimeout(this.state.saveTimer);
      this.state.saveTimer = globalScope.setTimeout(() => void this.flushSave(), immediate ? 0 : SAVE_DEBOUNCE_MS);
    }

    async handleSettingsChange() {
      this.syncGlobalSettingsFromView();
      await this.persistSettings();
      this.markSaved();
      void this.refreshPageStatus();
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
          this.view.syncDeleteButton(ProfileDomainService.getActiveProfile(this.state.settings), this.state.deleteArmedProfileId);
          this.markSaved();
          if (this.state.page.state === "ready" || this.state.page.state === "empty") {
            void this.refreshPageStatus();
          }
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
      this.state.savedTimer = globalScope.setTimeout(() => this.view.setSaveState("idle"), 1800);
    }

    // ---- Profiles -------------------------------------------------------

    async handleCreateProfile() {
      await this.flushSave();
      this.closeAllPickers();
      this.clearDeleteConfirmation();

      const newProfile = ProfileDomainService.createEmptyProfileRecord(this.state.settings.profiles);
      this.state.settings.profiles = [...this.state.settings.profiles, newProfile];
      this.state.settings.activeProfileId = newProfile.id;

      await this.persistSettings();
      this.render();
      this.view.focusProfileName();
      this.setStatus(`${withParticle(newProfile.name, "을/를")} 만들었어요`, "success");
    }

    async handleDeleteProfile() {
      const activeProfile = ProfileDomainService.getActiveProfile(this.state.settings);
      if (!activeProfile) {
        return;
      }

      this.closeAllPickers();
      if (this.state.deleteArmedProfileId !== activeProfile.id) {
        this.armDeleteConfirmation(activeProfile);
        return;
      }

      globalScope.clearTimeout(this.state.saveTimer);
      this.state.dirty = false;
      this.clearDeleteConfirmation();
      this.syncGlobalSettingsFromView();

      const index = this.state.settings.profiles.findIndex((profile) => profile.id === activeProfile.id);
      const remaining = this.state.settings.profiles.filter((profile) => profile.id !== activeProfile.id);
      const next = remaining.length ? remaining[Math.min(index, remaining.length - 1)] : null;

      this.state.settings.profiles = remaining;
      this.state.settings.activeProfileId = next?.id || "";

      await this.persistSettings();
      this.render();
      this.setStatus(next ? `${withParticle(activeProfile.name, "을/를")} 삭제했어요` : "모든 프로필을 삭제했어요", "success");
      void this.refreshPageStatus();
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
      this.clearDeleteConfirmation();
      this.state.settings.activeProfileId = targetId;
      await this.persistSettings();
      this.render();
      const active = ProfileDomainService.getActiveProfile(this.state.settings);
      this.setStatus(`${withParticle(active?.name || "프로필", "으로/로")} 전환했어요`, "success");
      void this.refreshPageStatus();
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
      if (this.view.isPickerDisabled(key)) {
        return;
      }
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

    // ---- Current page ---------------------------------------------------

    async refreshPageStatus() {
      const bridge = this.pageBridge;
      if (!bridge || !globalScope.chrome?.tabs) {
        this.renderPage({ state: "unsupported", title: "미리보기 모드", meta: "확장 프로그램에서 열면 페이지 상태가 보여요" });
        return;
      }

      const tab = await bridge.getActiveTab();
      this.state.tab = tab;
      const info = bridge.describeTab(tab);
      if (info.reason === "excluded") {
        this.renderPage({ state: "excluded", title: ".dev 사이트에서는 자동 입력이 꺼져 있어요", meta: info.host });
        return;
      }
      if (!tab || !info.supported) {
        this.renderPage({
          state: "unsupported",
          title: "이 페이지에서는 쓸 수 없어요",
          meta: info.host ? `${info.host} · 브라우저 보호 페이지` : "웹 페이지에서 열어 주세요"
        });
        return;
      }

      try {
        const result = await bridge.probe(tab.id);
        this.state.page.host = info.host;
        if (!result.alive) {
          this.renderPage({
            state: "offline",
            title: "연결이 끊겼어요",
            meta: "새로고침 없이 다시 연결할 수 있어요",
            action: "다시 연결"
          });
          return;
        }

        if (!ProfileDomainService.getActiveProfile(this.state.settings)) {
          this.renderPage({ state: "empty", title: "프로필을 먼저 입력해 주세요", meta: info.host });
          return;
        }

        if (result.count > 0) {
          this.renderPage({
            state: "ready",
            title: `입력할 수 있는 칸 ${result.count}개`,
            meta: info.host,
            action: "모두 채우기"
          });
          return;
        }

        this.renderPage({ state: "empty", title: "연결됨 · 채울 칸이 아직 없어요", meta: `${info.host} · 입력칸을 누르면 추천이 떠요` });
      } catch {
        this.renderPage({
          state: info.host === "로컬 파일" ? "offline" : "unsupported",
          title: info.host === "로컬 파일" ? "파일 접근 권한이 필요해요" : "이 페이지에 접근할 수 없어요",
          meta: info.host === "로컬 파일" ? "확장 프로그램 세부정보 → 파일 URL 액세스 허용" : info.host
        });
      }
    }

    async handlePageAction() {
      const tab = this.state.tab;
      const page = this.state.page;
      if (!tab || !this.pageBridge) {
        return;
      }

      if (page.state === "offline") {
        this.renderPage({ ...page, busy: true, title: "연결하는 중" });
        try {
          await this.pageBridge.reconnect(tab.id);
          this.setStatus("다시 연결했어요", "success");
        } catch {
          this.setStatus("이 페이지는 새로고침이 필요해요", "warning");
        }
        await this.refreshPageStatus();
        return;
      }

      if (page.state === "ready") {
        await this.flushSave();
        this.renderPage({ ...page, busy: true });
        try {
          const filled = await this.pageBridge.fillPage(tab.id);
          this.renderPage({
            state: "done",
            title: filled > 0 ? `${filled}칸을 채웠어요` : "채울 빈칸이 없어요",
            meta: "제출 전에 내용을 확인해 주세요"
          });
        } catch {
          this.setStatus("이 페이지에서는 채울 수 없어요", "warning");
          await this.refreshPageStatus();
        }
      }
    }

    renderPage(page) {
      this.state.page = { ...this.state.page, ...page };
      this.view.renderPageStatus({ action: "", busy: false, ...page });
    }

    // ---- Settings model -------------------------------------------------

    syncGlobalSettingsFromView() {
      const next = this.view.readGlobalSettings();
      this.state.settings.enableSuggestions = next.enableSuggestions;
      this.state.settings.autoAgreeTerms = next.autoAgreeTerms;
    }

    applyFormStateToSettings({ createIfMissing = false } = {}) {
      this.syncGlobalSettingsFromView();

      let activeProfile = ProfileDomainService.getActiveProfile(this.state.settings);
      const formValues = this.view.readProfileForm();
      if (!activeProfile) {
        if (!createIfMissing) {
          return null;
        }

        activeProfile = ProfileDomainService.createEmptyProfileRecord(
          this.state.settings.profiles,
          ProfileDomainService.sanitizeProfileName(formValues.profileName)
            || ProfileDomainService.getNextProfileName(this.state.settings.profiles)
        );
        this.state.settings.profiles = [...this.state.settings.profiles, activeProfile];
        this.state.settings.activeProfileId = activeProfile.id;
      }

      const nextProfile = {
        ...activeProfile,
        name: ProfileDomainService.sanitizeProfileName(formValues.profileName)
          || activeProfile.name
          || ProfileDomainService.getNextProfileName(this.state.settings.profiles),
        updatedAt: Date.now(),
        profile: ProfileDomainService.normalizeProfile({
          fullName: formValues.fullName,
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

    armDeleteConfirmation(activeProfile) {
      globalScope.clearTimeout(this.state.deleteConfirmTimer);
      this.state.deleteArmedProfileId = activeProfile.id;
      this.view.syncDeleteButton(activeProfile, this.state.deleteArmedProfileId);
      this.state.deleteConfirmTimer = globalScope.setTimeout(() => this.clearDeleteConfirmation(), 3000);
    }

    clearDeleteConfirmation() {
      globalScope.clearTimeout(this.state.deleteConfirmTimer);
      this.state.deleteConfirmTimer = null;
      if (!this.state.deleteArmedProfileId) {
        return;
      }
      this.state.deleteArmedProfileId = "";
      this.view.syncDeleteButton(ProfileDomainService.getActiveProfile(this.state.settings), "");
    }
  }

  PopupApp.withParticle = withParticle;
  PopupApp.PopupController = PopupController;
})(globalThis);
