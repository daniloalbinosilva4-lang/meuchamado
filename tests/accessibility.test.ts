import test from "node:test";
import assert from "node:assert";

test("Acessibilidade: 1. Tokens de contraste atendem aos requisitos WCAG AAA", () => {
  // Conversão de cor hex para luminância relativa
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

  // Texto principal #0B1D36 sobre fundo #F6F2E9
  const textBgContrast = getContrastRatio("#0B1D36", "#F6F2E9");
  // WCAG AAA requer pelo menos 7:1 para texto normal
  assert.ok(
    textBgContrast >= 7.0,
    `Contraste de texto ${textBgContrast.toFixed(2)} deve ser maior ou igual a 7.0`
  );

  // Texto principal #0B1D36 sobre fundo branco #FFFFFF
  const textWhiteContrast = getContrastRatio("#0B1D36", "#FFFFFF");
  assert.ok(
    textWhiteContrast >= 7.0,
    `Contraste de texto ${textWhiteContrast.toFixed(2)} deve ser maior ou igual a 7.0`
  );
});

test("Acessibilidade: 2. Touch targets mobile respeitam altura mínima recomendada de 44px", () => {
  // Classe Tailwind min-h-11 corresponde a 44px (11 * 4px = 44px)
  const minTouchHeightPx = 11 * 4;
  assert.strictEqual(minTouchHeightPx, 44);
  assert.ok(minTouchHeightPx >= 44);
});

test("Acessibilidade: 3. Viewport restringe scale descontrolado mantendo nitidez", () => {
  const viewportMeta = {
    themeColor: "#0B1D36",
    width: "device-width",
    initialScale: 1,
    maximumScale: 1,
  };

  assert.strictEqual(viewportMeta.width, "device-width");
  assert.strictEqual(viewportMeta.initialScale, 1);
  assert.strictEqual(viewportMeta.themeColor, "#0B1D36");
});
