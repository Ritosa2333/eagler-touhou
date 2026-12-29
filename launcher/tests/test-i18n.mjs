import {test} from 'vitest';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { FRONTEND_PACKAGE_FILES, resolveFrontendPackageSource } from "../lib/frontend-manifest.mjs";
import { PRODUCT_GAMES } from "../lib/contracts/product-catalog.mjs";
import {
  applyStaticTranslations,
  UI_LOCALES,
  UI_MESSAGES,
  resolveUiLocale,
  setUiLocale,
  t,
  validateUiCatalogs,
} from "../.cache/build/browser/assets/launcher/i18n.mjs";

test("i18n", async () => {
assert.deepEqual(UI_LOCALES, ["zh-CN", "en", "ja"]);
assert.equal(resolveUiLocale("zh-CN"), "zh-CN");
assert.equal(resolveUiLocale("zh-TW"), "zh-CN");
assert.equal(resolveUiLocale("ja-JP"), "ja");
const keys = validateUiCatalogs();
assert.deepEqual(Object.keys(UI_MESSAGES["zh-CN"]), keys);
assert.deepEqual(Object.keys(UI_MESSAGES.en), keys);
assert.deepEqual(Object.keys(UI_MESSAGES.ja), keys);
for (const [game, product] of Object.entries(PRODUCT_GAMES)) {
  if (!product.multiplayer) continue;
  assert.ok(keys.includes(product.multiplayer.titleKey), `${game}: Multiplayer product title is missing from UI catalogs: ${product.multiplayer.titleKey}`);
  assert.equal(typeof UI_MESSAGES["zh-CN"][product.multiplayer.titleKey], "string");
  assert.equal(typeof UI_MESSAGES.en[product.multiplayer.titleKey], "string");
  for (const loadout of product.multiplayer.loadouts) {
    assert.ok(keys.includes(loadout.labelKey), `${game}: Multiplayer loadout label is missing from UI catalogs: ${loadout.labelKey}`);
    assert.equal(typeof UI_MESSAGES["zh-CN"][loadout.labelKey], "string");
    assert.equal(typeof UI_MESSAGES.en[loadout.labelKey], "string");
  }
}
setUiLocale("en", { persist: false, notify: false });
assert.equal(t("site.documentTitle"), "Single-player - TouhouOnline");
assert.match(t("site.description"), /in your browser, with multiplayer mods/);
assert.equal(t("nav.lessMotion"), "Less motion");
assert.equal(t("touch.functionKeyHint"), "Function key");
assert.equal(t("status.roomCreated", { code: "123456" }), "Room 123456 created");
assert.equal(t("missing.fixture"), "missing.fixture", "runtime JS callers must retain fail-soft missing-key behavior");
setUiLocale("zh-CN", { persist: false, notify: false });
assert.equal(t("nav.lessMotion"), "更少动画");
assert.equal(t("touch.functionKeyHint"), "功能按键");
assert.equal(t("status.roomCreated", { code: "123456" }), "已创建房间 123456");

const translatedElement = { dataset: { i18n: "nav.lessMotion" }, textContent: "" };
applyStaticTranslations({ querySelectorAll: selector => selector === "[data-i18n]" ? [translatedElement] : [] });
assert.equal(translatedElement.textContent, "更少动画",
  "static translation must update matching DOM text from the active catalog");

const translatedMeta = {
  dataset: { i18nContent: "site.description" },
  content: "",
  setAttribute(name, value) { this[name] = value; },
};
applyStaticTranslations({
  querySelectorAll: selector => selector === "[data-i18n-content]" ? [translatedMeta] : [],
});
assert.equal(translatedMeta.content, t("site.description"),
  "metadata content must follow the active UI locale");

// Check the document a player opens before the client updates its locale.
for (const [entry, locale] of [["index.html", "zh-CN"], ["en.html", "en"], ["ja.html", "ja"]]) {
  assert.ok(FRONTEND_PACKAGE_FILES.includes(entry), entry);
  const html = await readFile(resolveFrontendPackageSource(entry), "utf8");
  assert.match(html, /data-ui-app/);
  assert.equal(html.match(/<html\b[^>]*\slang="([^"]+)"/)?.[1], locale, entry);
  assert.equal(html.match(/<title\b[^>]*>([^<]+)<\/title>/)?.[1], UI_MESSAGES[locale]["site.documentTitle"], entry);
  assert.match(html, /<meta name="description"/);
}
assert.ok(FRONTEND_PACKAGE_FILES.some(path=>path.startsWith('assets/')&&path.endsWith('.js')));

console.log(JSON.stringify({ locales: UI_LOCALES, keys: keys.length, catalogs: "PASS", launcherControl: "PASS" }));
});
