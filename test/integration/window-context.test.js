const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("theme previews in editor windows", () => {
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("one-theme");
    await lumine.packages.activatePackage("aura-theme");
    await lumine.packages.activatePackage("theme-selector");
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("theme-selector");
    await lumine.workspace.discardEditorWindows();
  });
  it("keeps window-local queries without letting an older cancellation undo a newer confirmation", async () => {
    const workspace = lumine.workspace;
    const first = await workspace.open();
    const extra = await workspace.openEditorWindow({ show: false });
    const second = workspace.buildTextEditor();
    extra.getEditorContainer().getActivePane().activateItem(second, { activatePane: true });
    await lumine.commands.dispatch(first.getElement(), "theme-selector:toggle");
    await lumine.commands.dispatch(second.getElement(), "theme-selector:toggle");
    const main = lumine.packages.getActivePackage("theme-selector").mainModule;
    const local = main.getSelector(workspace.getMainWindow());
    const remote = main.getSelector(extra);
    assert.equal(local.selectListHost.isVisible(), true);
    assert.equal(remote.selectList.getElement().ownerDocument, extra.getDocument());
    await local.selectList.setQuery("local");
    await remote.selectList.setQuery("remote");
    assert.equal(local.selectList.getQuery(), "local");
    const packs = lumine.themes.getThemePacks();
    local.preview(packs.find((pack) => pack.name === "One"));
    remote.preview(packs.find((pack) => pack.name === "Aura"));
    local.confirm(packs.find((pack) => pack.name === "One"));
    const light = [...lumine.config.get("theme.light")];
    const dark = [...lumine.config.get("theme.dark")];
    remote.cancel();
    assert.deepEqual(lumine.config.get("theme.light"), light);
    assert.deepEqual(lumine.config.get("theme.dark"), dark);
  });
});
