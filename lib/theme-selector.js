const { CompositeDisposable } = require("lumine");

module.exports = class ThemeSelector {
  constructor(window = lumine.workspace.getMainWindow(), previewState = {}) {
    this.previewState = previewState;
    const document = window.getDocument();
    this.snapshot = null;
    this.selectListHost = lumine.workspace.addSelectList(
      {
        items: [],
        emptyMessage: "No theme packs are registered",
        getItemId: (themePack) => themePack.name,
        search: {
          getFilterText: (themePack) =>
            [themePack.name, ...themePack.light, ...themePack.dark].join(" "),
        },
        source: {
          mode: "snapshot",
          load: () => this.loadThemePacks(),
        },
        renderItem: (themePack, { highlight }) => {
          const element = document.createElement("li");
          element.classList.add("theme-pack", "two-lines");
          if (lumine.themes.isThemePackActive(themePack)) {
            element.classList.add("active");
          }

          const primaryLine = document.createElement("div");
          primaryLine.classList.add("primary-line");
          const status = document.createElement("span");
          status.classList.add("theme-pack-status", "icon", lumine.icons.classNameFor("check"));
          status.setAttribute("aria-hidden", "true");
          primaryLine.appendChild(status);
          const title = document.createElement("span");
          title.classList.add("theme-pack-title");
          title.appendChild(highlight(themePack.name));
          primaryLine.appendChild(title);
          element.appendChild(primaryLine);

          const secondaryLine = document.createElement("div");
          secondaryLine.classList.add("secondary-line", "no-icon");
          secondaryLine.textContent = `Light: ${themePack.light.join(" + ")} · Dark: ${themePack.dark.join(" + ")}`;
          element.appendChild(secondaryLine);
          return element;
        },
        commands: {
          "theme-selector:use-selected-theme-pack": {
            description: "Apply and keep the selected theme pack.",
            didDispatch: (event) => this.confirm(event.detail.item, event.detail),
          },
          "theme-selector:preview": {
            description: "Apply the selected pack without closing, so it can be seen in place.",
            didDispatch: (event) => this.preview(event.detail.item),
          },
        },
        actions: [
          {
            command: "theme-selector:use-selected-theme-pack",
            context: "item",
            primary: true,
            group: "Theme Pack",
            disposition: "close",
            dispatch: "local",
          },
          {
            command: "theme-selector:preview",
            context: "item",
            group: "Theme Pack",
            disposition: "stay",
            dispatch: "local",
          },
          ...["system", "light", "dark"].map((mode) => ({
            command: `theme-selector:use-${mode}-mode`,
            context: "dialog",
            // Disable the action here so pressing its shortcut again cannot fall through.
            enabled: () => lumine.config.get("theme.mode") !== mode,
            disabledReason: `The ${mode} appearance mode is already selected.`,
            group: "Appearance",
            disposition: "stay",
            dispatch: "local",
          })),
        ],
      },
      { className: "theme-selector", window },
    );
    this.selectList = this.selectListHost.getModel();

    this.subscriptions = new CompositeDisposable(
      this.selectListHost.onDidOpen(() => this.captureSnapshot()),
      this.selectListHost.onDidHide(() => this.restoreSnapshot()),
      this.selectListHost.onDidCancel(() => this.restoreSnapshot()),
      lumine.config.onDidChange("theme.mode", () => this.updateModeMessage()),
      lumine.themes.onDidChangeThemePacks(() => {
        if (this.selectListHost.isVisible()) this.selectList.reload();
      }),
    );
  }

  async destroy() {
    this.cancel();
    this.subscriptions.dispose();
    await this.selectListHost.destroy();
  }

  async toggle() {
    if (this.selectListHost.isVisible()) {
      this.cancel();
    } else {
      await this.show();
    }
  }

  async show() {
    if (this.selectListHost.isVisible()) return;
    await this.selectListHost.show();
  }

  captureSnapshot() {
    // The mode is deliberately absent: it is committed as soon as it is picked
    // and survives a cancellation. Only the previewed pack is restored.
    this.snapshot = {
      light: this.getConfiguredPair("theme.light"),
      dark: this.getConfiguredPair("theme.dark"),
    };
  }

  loadThemePacks() {
    const activeThemePack = lumine.themes.getActiveThemePack();
    const themePacks = [...lumine.themes.getThemePacks()];
    if (activeThemePack) {
      themePacks.splice(themePacks.indexOf(activeThemePack), 1);
      themePacks.unshift(activeThemePack);
    }

    return {
      items: themePacks,
      selection: {
        initial: activeThemePack ? { id: activeThemePack.name } : { mode: "none" },
      },
      infoMessage: this.getModeMessage(),
    };
  }

  preview(themePack) {
    if (!this.snapshot || !themePack) return;
    const state = this.previewState;
    if (!state.owner || !this.matchesConfiguredPack(state.applied))
      state.snapshot = {
        light: this.getConfiguredPair("theme.light"),
        dark: this.getConfiguredPair("theme.dark"),
      };
    state.owner = this;
    this.snapshot = state.snapshot;
    const changed = lumine.themes.setThemePack(themePack);
    state.applied = {
      light: this.getConfiguredPair("theme.light"),
      dark: this.getConfiguredPair("theme.dark"),
    };
    // The tick marks whichever pack is applied, so it has to follow the
    // preview rather than stay on the one that was configured.
    if (changed) return this.selectList.refresh();
  }

  confirm(themePack, { keepOpen = false } = {}) {
    if (!themePack) return;
    lumine.themes.setThemePack(themePack);
    this.snapshot = null;
    this.previewState.owner = this.previewState.snapshot = this.previewState.applied = null;
    if (keepOpen) {
      this.captureSnapshot();
      return this.selectList.refresh();
    }
  }

  cancel() {
    this.selectListHost.cancel("toggle");
  }

  restoreSnapshot() {
    const state = this.previewState;
    this.snapshot = null;
    if (state.owner !== this) return;
    const snapshot = state.snapshot,
      applied = state.applied;
    state.owner = state.snapshot = state.applied = null;
    if (!snapshot || !this.matchesConfiguredPack(applied) || this.matchesConfiguredPack(snapshot))
      return;

    lumine.config.transact(() => {
      lumine.config.set("theme.light", snapshot.light);
      lumine.config.set("theme.dark", snapshot.dark);
    });
  }

  getConfiguredPair(keyPath) {
    const pair = lumine.config.get(keyPath);
    return Array.isArray(pair) ? pair.slice() : [];
  }

  matchesConfiguredPack(pack) {
    return (
      pack &&
      this.pairsMatch(this.getConfiguredPair("theme.light"), pack.light) &&
      this.pairsMatch(this.getConfiguredPair("theme.dark"), pack.dark)
    );
  }

  pairsMatch(left, right) {
    return left.length === right.length && left.every((value, index) => value === right[index]);
  }

  getModeMessage() {
    const mode = lumine.config.get("theme.mode");
    const effectiveMode = lumine.themes.isDarkThemeMode() ? "Dark" : "Light";
    const modeLabel = mode === "system" ? `System (${effectiveMode})` : effectiveMode;
    return `Mode: ${modeLabel} · Ctrl+1: system · Ctrl+2: light · Ctrl+3: dark · Shift+Enter: preview`;
  }

  updateModeMessage() {
    if (!this.selectListHost.isVisible()) return;
    this.selectList.setInfoMessage(this.getModeMessage());
  }
};
