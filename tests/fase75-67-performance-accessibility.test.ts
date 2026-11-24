import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

describe("Pacote 75.67 — Performance e Acessibilidade (WCAG e Otimização de Consultas)", () => {
  it("elimina N+1 em páginas de listagem com consultas paralelas ou em lote (Promise.all)", async () => {
    // 1. Escalas: busca voluntários e ministérios em paralelo
    const escalasCode = await fs.readFile(
      path.join(process.cwd(), "src/app/escalas/page.tsx"),
      "utf-8"
    );
    assert.match(
      escalasCode,
      /Promise\.all/,
      "A página de escalas deve carregar voluntários e ministérios em paralelo com Promise.all"
    );

    // 2. Lifes: carrega líderes e contagens em paralelo
    const lifesCode = await fs.readFile(
      path.join(process.cwd(), "src/app/lifes/page.tsx"),
      "utf-8"
    );
    assert.match(
      lifesCode,
      /Promise\.all/,
      "A página de pequenos grupos deve carregar líderes e contagem de participantes em lote com Promise.all"
    );

    // 3. Eventos: busca inscrições usando operador IN em lote
    const eventosCode = await fs.readFile(
      path.join(process.cwd(), "src/app/eventos/page.tsx"),
      "utf-8"
    );
    assert.match(
      eventosCode,
      /\.in\("event_id",\s*eventIds\)/,
      "A página de eventos deve carregar inscrições em lote via .in('event_id', eventIds), sem consultas por item (N+1)"
    );
  });

  it("garante conformidade de contraste de cores do tema Meu Chamado com WCAG AAA", () => {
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

    // Texto Azul Profundo (#0B1D36) sobre Fundo Areia Nobre (#F6F2E9)
    const textOnBeige = getContrastRatio("#0B1D36", "#F6F2E9");
    assert.ok(
      textOnBeige >= 7.0,
      `Contraste texto-areia (${textOnBeige.toFixed(2)}) deve atender WCAG AAA (>= 7.0)`
    );

    // Texto Azul Profundo (#0B1D36) sobre Branco (#FFFFFF)
    const textOnWhite = getContrastRatio("#0B1D36", "#FFFFFF");
    assert.ok(
      textOnWhite >= 7.0,
      `Contraste texto-branco (${textOnWhite.toFixed(2)}) deve atender WCAG AAA (>= 7.0)`
    );
  });

  it("verifica semântica e atributos ARIA nos modais e formulários principais", async () => {
    const createModal = await fs.readFile(
      path.join(process.cwd(), "src/app/pessoas/CreatePersonModal.tsx"),
      "utf-8"
    );
    assert.match(createModal, /role="dialog"/);
    assert.match(createModal, /aria-modal="true"/);
    assert.match(createModal, /aria-labelledby=/);

    const editModal = await fs.readFile(
      path.join(process.cwd(), "src/app/pessoas/[id]/EditPersonModal.tsx"),
      "utf-8"
    );
    assert.match(editModal, /role="dialog"/);
    assert.match(editModal, /aria-modal="true"/);
    assert.match(editModal, /aria-labelledby=/);
  });
});
