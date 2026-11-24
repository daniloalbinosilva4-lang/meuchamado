import test from "node:test";
import assert from "node:assert";
import { MODULES_REGISTRY } from "../src/lib/modules";

test("Experiência do Usuário: 1. Todos os módulos registrados possuem rotas válidas e nomes descritivos", () => {
  assert.ok(MODULES_REGISTRY.length >= 6);

  const routeIds = MODULES_REGISTRY.map((m) => m.id);
  assert.ok(routeIds.includes("pessoas"));
  assert.ok(routeIds.includes("central-pastoral"));
  assert.ok(routeIds.includes("visitantes"));
  assert.ok(routeIds.includes("ministerios"));
  assert.ok(routeIds.includes("admin"));

  for (const mod of MODULES_REGISTRY) {
    assert.ok(mod.href.startsWith("/"));
    assert.ok(mod.name.length > 0);
    assert.ok(mod.description.length > 0);
  }
});

test("Experiência do Usuário: 2. Filtro de papéis por módulo respeita controle de acesso (RBAC)", () => {
  const memberModules = MODULES_REGISTRY.filter((m) => !m.allowedRoles || m.allowedRoles.includes("member"));
  const pastorModules = MODULES_REGISTRY.filter((m) => !m.allowedRoles || m.allowedRoles.includes("pastor"));
  const ownerModules = MODULES_REGISTRY.filter((m) => !m.allowedRoles || m.allowedRoles.includes("owner"));

  // Membro comum vê apenas módulos abertos (Pessoas, Central Pastoral, Teste)
  assert.ok(memberModules.some((m) => m.id === "pessoas"));
  assert.ok(memberModules.some((m) => m.id === "central-pastoral"));
  assert.strictEqual(memberModules.some((m) => m.id === "ministerios"), false);
  assert.strictEqual(memberModules.some((m) => m.id === "visitantes"), false);
  assert.strictEqual(memberModules.some((m) => m.id === "admin"), false);

  // Pastor vê ministérios e visitantes
  assert.ok(pastorModules.some((m) => m.id === "ministerios"));
  assert.ok(pastorModules.some((m) => m.id === "visitantes"));

  // Owner vê todos os módulos incluindo admin
  assert.ok(ownerModules.some((m) => m.id === "admin"));
  assert.ok(ownerModules.some((m) => m.id === "visitantes"));
  assert.ok(ownerModules.some((m) => m.id === "ministerios"));
});

test("Experiência do Usuário: 3. Ordenação lógica dos módulos na navegação", () => {
  const sorted = [...MODULES_REGISTRY].sort((a, b) => a.order - b.order);
  assert.strictEqual(sorted[0]?.id, "pessoas");
  assert.strictEqual(sorted[1]?.id, "central-pastoral");
  assert.strictEqual(sorted[2]?.id, "visitantes");
  assert.strictEqual(sorted[3]?.id, "ministerios");
});
