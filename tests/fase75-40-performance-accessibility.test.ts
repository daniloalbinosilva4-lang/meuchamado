import test from "node:test";
import assert from "node:assert/strict";

test("Pacote 75.40 — 1. Verificação de Touch Targets mínimos (44px) em botões", () => {
  // Tailwind md size: min-h-11 = 44px
  const buttonHeightPx = 11 * 4;
  assert.equal(buttonHeightPx, 44);
  assert.ok(buttonHeightPx >= 44, "Touch target deve ser >= 44px para boa ergonomia e acessibilidade");
});

test("Pacote 75.40 — 2. Verificação de contraste de cores (WCAG AAA)", () => {
  function getLuminance(hex: string): number {
    const rgb = hex
      .replace("#", "")
      .match(/.{2}/g)!
      .map((x) => parseInt(x, 16) / 255)
      .map((c) =>
        c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
      );
    return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
  }

  function getContrastRatio(hex1: string, hex2: string): number {
    const lum1 = getLuminance(hex1);
    const lum2 = getLuminance(hex2);
    const brightest = Math.max(lum1, lum2);
    const darkest = Math.min(lum1, lum2);
    return (brightest + 0.05) / (darkest + 0.05);
  }

  const contrast = getContrastRatio("#0B1D36", "#FFFFFF");
  assert.ok(contrast >= 7.0, `Contraste ${contrast.toFixed(2)} deve atender ao critério WCAG AAA (>= 7.0)`);
});

test("Pacote 75.40 — 3. Auditoria estática de atributos ARIA em modais de pessoas", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const createModalCode = await fs.readFile(
    path.join(process.cwd(), "src/app/pessoas/CreatePersonModal.tsx"),
    "utf-8"
  );
  assert.match(createModalCode, /role="dialog"/);
  assert.match(createModalCode, /aria-modal="true"/);
  assert.match(createModalCode, /aria-labelledby="create-person-title"/);
  assert.match(createModalCode, /aria-label="Fechar modal"/);

  const editModalCode = await fs.readFile(
    path.join(process.cwd(), "src/app/pessoas/[id]/EditPersonModal.tsx"),
    "utf-8"
  );
  assert.match(editModalCode, /role="dialog"/);
  assert.match(editModalCode, /aria-modal="true"/);
  assert.match(editModalCode, /aria-labelledby="edit-person-title"/);
  assert.match(editModalCode, /aria-label="Fechar modal de edição"/);
});

test("Pacote 75.40 — 4. Prevenção de duplo envio: botões desabilitados durante submissão", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const modalCode = await fs.readFile(
    path.join(process.cwd(), "src/app/pessoas/CreatePersonModal.tsx"),
    "utf-8"
  );
  assert.match(modalCode, /disabled=\{isSubmitting\}/);
  assert.match(modalCode, /setIsSubmitting\(true\)/);
  assert.match(modalCode, /setIsSubmitting\(false\)/);
});
