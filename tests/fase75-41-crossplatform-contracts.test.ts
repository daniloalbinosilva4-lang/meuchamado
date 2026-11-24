import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { CANONICAL_PRIORITIES } from "../src/lib/next-step-templates";

test("Pacote 75.41 — 1. app.json preserva paridade de identificadores e versões entre Android e iOS", async () => {
  const appJsonPath = path.join(process.cwd(), "apps/mobile/app.json");
  const content = await fs.readFile(appJsonPath, "utf-8");
  const appJson = JSON.parse(content);

  const expo = appJson.expo;
  assert.equal(expo.android.package, "org.meuchamado.app");
  assert.equal(expo.ios.bundleIdentifier, "org.meuchamado.app");
  assert.equal(expo.android.versionCode, 10);
  assert.equal(expo.ios.buildNumber, "10");
});

test("Pacote 75.41 — 2. Contrato de prioridades canônicas é compatível com Web e Mobile", () => {
  // As prioridades aceitas devem ser exatamente as 4 canônicas
  const expected = ["low", "medium", "high", "urgent"];
  assert.deepEqual([...CANONICAL_PRIORITIES], expected);
});

test("Pacote 75.41 — 3. EAS config suporta perfil de preview para geração de APK Staging", async () => {
  const easJsonPath = path.join(process.cwd(), "apps/mobile/eas.json");
  const content = await fs.readFile(easJsonPath, "utf-8");
  const easJson = JSON.parse(content);

  const preview = easJson.build?.preview;
  assert.ok(preview);
  assert.equal(preview.android?.buildType, "apk");
  assert.equal(preview.distribution, "internal");
  assert.match(preview.env?.EXPO_PUBLIC_SUPABASE_URL, /shdtswqrwrqyzrcvwcgu/);
});
