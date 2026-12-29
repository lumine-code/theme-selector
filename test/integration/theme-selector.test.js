const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const packageRoot = path.resolve(__dirname, "../..");

describe("theme-selector", () => {
  const primaryModifier = process.platform === "darwin" ? "cmd" : "ctrl";
  let selector;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    lumine.config.set("theme.mode", "light");
    lumine.config.set("theme.light", ["one-day-ui", "one-day-syntax"]);
    lumine.config.set("theme.dark", ["one-night-ui", "one-night-syntax"]);

    await lumine.packages.activatePackage("one-theme");
    await lumine.packages.activatePackage("aura-theme");
    await lumine.packages.activatePackage("vscode-theme");
    const pack = await lumine.packages.activatePackage(packageRoot);
    selector = pack.mainModule.getSelector();
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("theme-selector");
    await lumine.packages.deactivatePackage("vscode-theme");
    await lumine.packages.deactivatePackage("aura-theme");
    await lumine.packages.deactivatePackage("one-theme");
  });

  it("lists registered packs and marks the configured pack as active", async () => {
    await selector.show();

    assert.deepEqual(
      selector.selectList.getItems().map(({ name }) => name),
      ["One", "Aura", "VS Code Modern"],
    );
    const activeItem = selector.selectList.getElement().querySelector("li.active");
    assert.ok(activeItem.textContent.includes("One"));
    const status = activeItem.querySelector(".primary-line > .theme-pack-status.icon.icon-check");
    const title = activeItem.querySelector(".primary-line > .theme-pack-title");
    assert.notEqual(status, null);
    assert.equal(title.textContent, "One");
    assert.equal(status.offsetTop, title.offsetTop);
    assert.equal(getComputedStyle(status).visibility, "visible");
    assert.notEqual(activeItem.querySelector(".secondary-line.no-icon"), null);
    assert.equal(
      getComputedStyle(
        selector.selectList.getElement().querySelector("li:not(.active) .theme-pack-status"),
      ).visibility,
      "hidden",
    );
  });

  it("leaves the theme alone while navigating", async () => {
    await selector.show();
    const aura = lumine.themes.getThemePacks().find(({ name }) => name === "Aura");

    await selector.selectList.selectItem(aura);

    // Moving the selection is not a decision; the window keeps the theme it
    // had until the pack is previewed or confirmed.
    assert.deepEqual(lumine.config.get("theme.light"), ["one-day-ui", "one-day-syntax"]);
    assert.deepEqual(lumine.config.get("theme.dark"), ["one-night-ui", "one-night-syntax"]);
  });

  it("previews the selected pack on demand and restores config when cancelled", async () => {
    await selector.show();
    const aura = lumine.themes.getThemePacks().find(({ name }) => name === "Aura");

    await selector.selectList.selectItem(aura);
    await lumine.commands.dispatch(selector.selectList.getElement(), "theme-selector:preview");
    assert.deepEqual(lumine.config.get("theme.light"), ["aura-day-ui", "aura-day-syntax"]);
    assert.deepEqual(lumine.config.get("theme.dark"), ["aura-night-ui", "aura-night-syntax"]);

    selector.selectListHost.cancel();
    assert.deepEqual(lumine.config.get("theme.light"), ["one-day-ui", "one-day-syntax"]);
    assert.deepEqual(lumine.config.get("theme.dark"), ["one-night-ui", "one-night-syntax"]);
  });

  it("moves the tick onto the previewed pack", async () => {
    await selector.show();
    const aura = lumine.themes.getThemePacks().find(({ name }) => name === "Aura");

    await selector.selectList.selectItem(aura);
    await lumine.commands.dispatch(selector.selectList.getElement(), "theme-selector:preview");
    await selector.selectList.refresh();

    assert.ok(
      selector.selectList.getElement().querySelector("li.active").textContent.includes("Aura"),
    );
  });

  it("retains a theme chosen elsewhere between two previews", async () => {
    await selector.show();
    const packs = lumine.themes.getThemePacks();
    const aura = packs.find(({ name }) => name === "Aura");
    const other = packs.find(({ name }) => name === "VS Code Modern");
    selector.preview(aura);
    lumine.themes.setThemePack(other);
    selector.preview(aura);
    selector.cancel();
    assert.deepEqual(lumine.config.get("theme.light"), other.light);
    assert.deepEqual(lumine.config.get("theme.dark"), other.dark);
  });

  it("does not redraw the list a second time for an unchanged preview", async (t) => {
    await selector.show();
    const aura = lumine.themes.getThemePacks().find(({ name }) => name === "Aura");
    selector.preview(aura);
    const redraw = t.mock.method(selector.selectList, "refresh");
    selector.preview(aura);
    assert.equal(redraw.mock.callCount(), 0);
    selector.cancel();
    assert.deepEqual(lumine.config.get("theme.light"), ["one-day-ui", "one-day-syntax"]);
  });

  it("offers the primary, preview, and appearance-mode actions with their keybindings", async () => {
    await selector.show();

    const actions = selector.selectList.getAvailableActions();
    const byCommand = new Map(actions.map((action) => [action.command, action]));
    assert.deepEqual(
      [...byCommand.keys()].filter((command) => command !== "select-list:toggle-keep-open"),
      [
        "theme-selector:use-selected-theme-pack",
        "theme-selector:preview",
        "theme-selector:use-system-mode",
        "theme-selector:use-light-mode",
        "theme-selector:use-dark-mode",
      ],
    );

    const primary = byCommand.get("theme-selector:use-selected-theme-pack");
    assert.equal(primary.description, "Apply and keep the selected theme pack.");
    assert.equal(primary.primary, true);

    const preview = byCommand.get("theme-selector:preview");
    assert.equal(preview.name, "Preview");
    assert.deepEqual(preview.keystrokes, ["shift-enter"]);
    assert.equal(preview.context, "item");

    assert.deepEqual(byCommand.get("theme-selector:use-system-mode").keystrokes, [
      `${primaryModifier}-1`,
    ]);
    assert.deepEqual(byCommand.get("theme-selector:use-light-mode").keystrokes, [
      `${primaryModifier}-2`,
    ]);
    assert.deepEqual(byCommand.get("theme-selector:use-dark-mode").keystrokes, [
      `${primaryModifier}-3`,
    ]);
    assert.equal(byCommand.get("theme-selector:use-system-mode").context, "dialog");
  });

  it("offers appearance-mode actions without Settings View or a selected pack", async () => {
    assert.equal(lumine.packages.isPackageActive("settings-view"), false);
    await selector.show();
    const model = selector.selectList;
    await model.setItems([]);

    assert.deepEqual(
      model
        .getAvailableActions()
        .map((action) => action.command)
        .filter((command) => command !== "select-list:toggle-keep-open"),
      [
        "theme-selector:use-system-mode",
        "theme-selector:use-light-mode",
        "theme-selector:use-dark-mode",
      ],
    );

    const light = "theme-selector:use-light-mode";
    const dark = "theme-selector:use-dark-mode";
    const { status, reason } = await model.getActionAvailability(light);
    assert.deepEqual(
      { status, reason },
      {
        status: "disabled",
        reason: "The light appearance mode is already selected.",
      },
    );
    assert.equal((await model.runAction(dark)).status, "success");
    assert.equal(lumine.config.get("theme.mode"), "dark");
    assert.equal(selector.selectListHost.isVisible(), true);
    assert.ok(model.getInfoMessage().includes("Mode: Dark"));
    assert.equal((await model.getActionAvailability(light)).status, "available");
    assert.equal((await model.getActionAvailability(dark)).status, "disabled");
  });

  it("keeps the previewed pack when confirmed", async () => {
    await selector.show();
    const vscode = lumine.themes.getThemePacks().find(({ name }) => name === "VS Code Modern");

    await selector.selectList.selectItem(vscode);
    await selector.selectList.confirmSelection();

    assert.deepEqual(lumine.config.get("theme.light"), ["vscode-day-ui", "vscode-day-syntax"]);
    assert.deepEqual(lumine.config.get("theme.dark"), ["vscode-night-ui", "vscode-night-syntax"]);
    assert.equal(selector.selectListHost.isVisible(), false);
  });

  it("restores the latest committed pack after further previews in keep-open mode", async () => {
    await selector.show();
    const model = selector.selectList;
    await model.runAction("select-list:toggle-keep-open");
    const packs = lumine.themes.getThemePacks();
    for (const name of ["Aura", "VS Code Modern"]) {
      await model.selectItem(packs.find((pack) => pack.name === name));
      await model.confirmSelection();
      assert.equal(selector.selectListHost.isVisible(), true);
      assert.ok(model.getElement().querySelector("li.active").textContent.includes(name));
    }

    await model.selectItem(packs.find((pack) => pack.name === "One"));
    await model.runAction("theme-selector:preview");
    assert.deepEqual(lumine.config.get("theme.light"), ["one-day-ui", "one-day-syntax"]);
    selector.selectListHost.cancel();
    assert.deepEqual(lumine.config.get("theme.light"), ["vscode-day-ui", "vscode-day-syntax"]);
    assert.deepEqual(lumine.config.get("theme.dark"), ["vscode-night-ui", "vscode-night-syntax"]);
  });

  for (const back of ["breadcrumb", "shift-escape"]) {
    it(`restores the committed pack after a later preview and ${back} back`, async () => {
      const parent = lumine.workspace.addInputDialog({}, { crumb: "Parent" });
      try {
        await parent.show();
        await selector.selectListHost.show({ crumb: "Themes" });
        const model = selector.selectList;
        await model.runAction("select-list:toggle-keep-open");
        const packs = lumine.themes.getThemePacks();
        await model.selectItem(packs.find((pack) => pack.name === "Aura"));
        await model.confirmSelection();
        await model.selectItem(packs.find((pack) => pack.name === "VS Code Modern"));
        await model.runAction("theme-selector:preview");
        assert.deepEqual(lumine.config.get("theme.light"), ["vscode-day-ui", "vscode-day-syntax"]);

        if (back === "breadcrumb") {
          assert.equal(lumine.workspace.popModal(), true);
        } else {
          const target = model.getQueryEditor().getElement();
          assert.equal(
            lumine.keymaps.findKeyBindings({ keystrokes: "shift-escape", target })[0].command,
            "modal:go-back",
          );
          await lumine.commands.dispatch(target, "modal:go-back");
        }

        assert.equal(parent.isVisible(), true);
        assert.equal(selector.selectListHost.isVisible(), false);
        assert.deepEqual(lumine.config.get("theme.light"), ["aura-day-ui", "aura-day-syntax"]);
        assert.deepEqual(lumine.config.get("theme.dark"), ["aura-night-ui", "aura-night-syntax"]);
        selector.selectListHost.cancel();
        assert.deepEqual(lumine.config.get("theme.light"), ["aura-day-ui", "aura-day-syntax"]);
      } finally {
        await parent.destroy();
      }
    });
  }

  it("keeps the selected mode while restoring a previewed pack on cancellation", async () => {
    await selector.show();
    const aura = lumine.themes.getThemePacks().find(({ name }) => name === "Aura");

    await selector.selectList.selectItem(aura);
    await selector.selectList.runAction("theme-selector:preview");
    assert.deepEqual(lumine.config.get("theme.dark"), ["aura-night-ui", "aura-night-syntax"]);
    await selector.selectList.runAction("theme-selector:use-dark-mode");

    selector.selectListHost.cancel();
    assert.equal(lumine.config.get("theme.mode"), "dark");
    assert.deepEqual(lumine.config.get("theme.light"), ["one-day-ui", "one-day-syntax"]);
    assert.deepEqual(lumine.config.get("theme.dark"), ["one-night-ui", "one-night-syntax"]);
  });

  it("switches modes with the query editor shortcuts and consumes the current mode's shortcut", async () => {
    await selector.show();
    const target = selector.selectList.getQueryEditor().getElement();
    const matchedCommands = [];
    const subscription = lumine.keymaps.onDidMatchBinding(({ binding }) => {
      matchedCommands.push(binding.command);
    });

    try {
      const steps = [
        ["2", "light"],
        ["3", "dark"],
        ["2", "light"],
        ["1", "system"],
      ];
      for (const [digit, mode] of steps) {
        const event = new KeyboardEvent("keydown", {
          key: digit,
          code: `Digit${digit}`,
          ctrlKey: primaryModifier === "ctrl",
          metaKey: primaryModifier === "cmd",
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(event, "target", { value: target });
        lumine.keymaps.handleKeyboardEvent(event);
        assert.equal(lumine.config.get("theme.mode"), mode);
      }
      assert.deepEqual(
        matchedCommands,
        steps.map(([, mode]) => `theme-selector:use-${mode}-mode`),
      );
    } finally {
      subscription.dispose();
    }
  });

  it("scopes the appearance-mode commands to the selector and disposes them on deactivation", async () => {
    await selector.show();
    const panel = selector.selectListHost.getPanel().getElement();
    const command = "theme-selector:use-dark-mode";
    assert.equal(lumine.commands.canDispatch(lumine.workspace.getElement(), command), false);
    assert.equal(lumine.commands.canDispatch(panel, command), true);

    await lumine.packages.deactivatePackage("theme-selector");

    assert.equal(lumine.commands.canDispatch(panel, command), false);
  });
});
