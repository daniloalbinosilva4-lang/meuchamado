# Estado Atual — 21 de outubro de 2026 (Fase 75.5: Homologação de Vínculo e Dons / Decisão Fase 12.B)

## Acompanhamento das Fases 75.4 e 75.5 — Vínculo Seguro e Persistência dos Dons

- **Status da Homologação:** APROVADO localmente em 21/10/2026.
- **Validação de Segurança e Concorrência:** 10/10 cenários reais em banco isolado aprovados (`tests/fase75-5-linkage-and-gifts-homologation.test.ts`), cobrindo criação individual segura, bloqueio cross-tenant, blindagem anti-usurpação (inclusive para owner), idempotência, concorrência (`FOR UPDATE`), ausência de duplicação (`upsert`), resiliência a falhas de rede e isolamento pastoral estrito.
- **Métricas:** 56/56 testes mobile aprovados; 454/454 testes web aprovados; 0 erros no TypeScript (`tsc --noEmit`); 21/21 verificações do Expo Doctor aprovadas; bundle Android Hermes bytecode gerado com sucesso (2.4MB).
- **Pendência Ativa:** Nenhuma alteração remota foi aplicada no Supabase Staging (`pjbglfomvflfbyebsmac`). A aplicação da migração RPC `link_church_membership_person` e o incremento de `versionCode: 3` no APK Android aguardam ordem explícita do proprietário.
- **Decisão de Produto Registrada:** Aprovada a criação futura do módulo Bíblia (Fase 12.B do Roadmap, FUTURO PLANEJADO) com arquitetura multiversão nativa (D-013) e tradução inicial BLIVRE, sem implementação nesta etapa.

---

## Histórico Anterior — 19 de outubro de 2026 (Fase 46B: Publicação Segura da Preview)

## Acompanhamento da Fase 46B — Publicação Segura da Preview e Homologação Online

- **Deployment Online Vercel Preview:** `https://meuchamado-ex8kbf9ir-dan-albino.vercel.app` (ID `dpl_CjfkXjw6XnE27iagvHuMjpxLBeF6`, status `READY`).
- **Checklist de Pré-Implantação:** 10/10 itens aprovados (rate limiting em 5 falhas, bloqueio fail-closed, mitigação de Open Redirect via `sanitizeNextRedirect`, comparação segura em tempo constante, isolamento estrito de Staging).
- **Testes Online na Preview Real:** 12/12 cenários aprovados diretamente na URL pública (bloqueio 307 de páginas não autenticadas, bloqueio 401 de rotas `/api/*`, rate limiting, desbloqueio via senha e cookie seguro, renderização completa desktop e mobile, navegação de páginas públicas e logout).
- **Dupla Camada de Segurança Comprovada:** Sem cookie da barreira o Edge bloqueia (HTTP 401 `preview_barrier_required`); com o cookie da barreira o acesso atinge o backend onde é avaliado pelas regras de tenant e RBAC do Supabase.
- **Supabase Staging:** `shdtswqrwrqyzrcvwcgu.supabase.co` operacional com 29 tabelas e 100% RLS ativo.
- **Preservação de Produção:** Banco de produção (`tzhtvtgzxlfdmeupcgpg`) e domínio oficial `www.meuchamado.org` 100% intocados.
- **Métricas:** 436 testes locais (`npm run test:unit`) + 12 testes online aprovados; 0 erros no ESLint; 64 rotas compiladas no build Turbopack.
- **Parecer:** **GO** para homologação visual pelo proprietário.

---

## Histórico Anterior — 19 de outubro de 2026 (Fase 46A: Segurança da Vercel Preview)

- **Decisão do Proprietário:** Manutenção do plano Vercel Hobby sem custos adicionais.
- **Barreira de Acesso Implementada:** Construída a nível de aplicação em Next.js 16 (`src/proxy.ts`, `src/lib/auth/preview-barrier.ts`, `src/app/api/preview-barrier/route.ts`, `src/app/preview-access/page.tsx`).
- **Escopo da Proteção:** Intercepta 100% das páginas e 100% dos endpoints `/api/*` em ambiente de Preview. Se não autenticado: `/api/*` retorna HTTP 401 JSON e páginas redirecionam HTTP 307 para `/preview-access`.
- **Imunidade de Produção:** A barreira é programaticamente desligada quando `VERCEL_ENV === "production"`. Domínio oficial e produção permanecem 100% intocados.

## Histórico Anterior — 19 de outubro de 2026 (Fases 39 a 45: Recuperação, Staging e Prontidão Consolidada)

- **Recuperação Operacional:** Identificada a causa do travamento anterior (encerramento pendente da CLI Vercel no Windows por background workers de checagem de versão). Implementado executor com auto-kill rápido (`✓ Added`).
- **Supabase Staging (`shdtswqrwrqyzrcvwcgu`):** Criado no `sa-east-1` (PostgreSQL 17.11); aplicados `schema_remoto.sql` + 5 migrações propostas (`0001` a `0005`) + bucket e políticas de storage + intents de foto (29 tabelas em `public` com 100% RLS ativo).
- **Vercel Preview (`dan-albino/meuchamado`):** Todas as 5 variáveis do ambiente Preview configuradas e validadas (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PHOTO_VALIDATION_SECRET`).
- **Restrição de Acesso da Preview:** Documentada a ausência de *Vercel Deployment Protection* (senha no edge) no plano Hobby da Vercel. Conforme instrução estrita, o deploy público foi retido aguardando deliberação do usuário.
- **Auditoria Funcional & Perfil 360°:** Integrado botão de conversão direta de visitante em membro no cabeçalho do perfil 360° (`ConvertVisitorButton`), com badges estilizados semanticamente por situação.
- **Novos Testes Negativos Multi-Tenant:** Testes 8 e 9 adicionados (proteção contra injeção de tenant no cadastro e anti-enumeração 404 na edição).
- **Preservação de Produção:** Banco de produção (`tzhtvtgzxlfdmeupcgpg`) e domínio oficial `www.meuchamado.org` 100% intocados.

---

## Histórico Anterior — 18 de outubro de 2026 (Fase 38: Pré-Implantação de Staging)

## Acompanhamento da Fase 3 — aceite do operador em 09/10/2026

- Atribuição de responsável e filtros da Central Pastoral validados.
- Criação, início e conclusão de Próximos Passos validados.
- Acesso “Meu painel” e fotos nas listagens validados no Android.
- Batismo visível após Life, pendente sem confirmação real e sem alteração do percentual da jornada.
- Commit publicado: `8d3d57e8bfa50c3110b9eb043e586f89f9b746f9` (`fix(journey): show baptism milestone in legacy timelines`).
- Deployment `Nwke8rTjR4dEJEw9MpviqeStn4mx`: `READY`, com alias `www.meuchamado.org`.

## Próxima entrega prevista

Fechamento de MVP por validação integrada: testes end-to-end, segurança, acessibilidade e desempenho, seguido da preparação de homologação e piloto. Não há teste de iPhone registrado neste aceite.

## Pendências reais

- Validação no iPhone não realizada.
- Restam os itens de fechamento do MVP previstos no roadmap; não é necessária nova funcionalidade de Central Pastoral, Próximos Passos, “Meu painel”, fotos nas listagens ou exibição visual de Batismo neste ciclo.

## Histórico anterior

## Repositório

`C:\Projetos\Meu-Chamado-Codex`

## Baselines conhecidos

- `86d8151 chore: baseline seguro da fase 2B`
- `3ac3853 test: validar fase 2B com RPCs legados reais`
- `37fdedf chore: preparar cutover seguro da fase 2B`

Os três commits foram confirmados no Git durante a auditoria documental de 16 de julho de 2026.

## Fase 2B

- Aprovada para preparação de implantação.
- 60/60 asserções passaram.
- Concorrência de `ensure`, `start` e `finish` passou.
- Expiração persistida foi validada.
- Privilégios foram testados.
- TypeScript, lint e build passaram.
- Nenhum deploy ou acesso remoto foi realizado.

## Segurança validada localmente

- RPCs novos restritos ao `service_role`.
- `anon` e `authenticated` sem execução dos RPCs protegidos.
- `anon` sem acesso ao schema privado.
- Relações de sessão, tentativa e resultado protegidas conforme testes locais.

## Fase 2C — preparação do cutover

- Migração `202607150002_public_result_session_cutover.sql` preparada sem alteração de dados ou lógica interna dos RPCs.
- Rollback de emergência mantido fora de `supabase/migrations`.
- Estado pré-cutover: 60/60 asserções aprovadas.
- Estado pós-cutover: 35/35 asserções aprovadas.
- Rollback: 8/8 asserções aprovadas e contagens de dados inalteradas.
- Concorrência pós-cutover de `ensure`, `start` e `finish` permaneceu idempotente.
- TypeScript, lint e build passaram antes do commit `37fdedf`.
- Nenhuma migração de cutover foi aplicada remotamente.

## Integração atual do aplicativo

- As APIs de início e conclusão já possuem caminhos legado e seguro controlados pela feature flag.
- O endpoint `GET /api/public-test/result` existe e usa a sessão segura no servidor.
- A página `/resultado` consulta primeiro o endpoint remoto e usa somente um cache local validado como fallback.
- Sincronizações `pending` têm uma tentativa automática idempotente e uma ação manual; respostas `401` não disparam retry.
- A confirmação remota substitui o cache por `scores`, ordenação dos dons e data, removendo `assessmentToken`, IDs, participante, PII e respostas do navegador.
- Com a feature flag falsa, o endpoint remoto permanece indisponível e o fluxo legado continua usando o cache local.
- O cliente possui 10/10 testes locais para validação, manipulação, fallback, retry, revogação, minimização, cookie e contratos seguros das APIs.
- A atualização de `/resultado` foi verificada no navegador local sem erro de hidratação.
- TypeScript, lint e build passaram após o fechamento local da integração.

## Estado de ativação

- `PUBLIC_RESULT_SESSION_ENABLED=false`.
- Sessão segura ainda não ativada em produção.
- Fluxo público legado permanece relevante até o cutover.

## Próxima fase registrada em 16 de julho de 2026

Autorizar um checkpoint Git local da Fase 2C quando o diff for aprovado. Depois, em ação separada e com aprovação explícita, validar implantação controlada, monitoramento/rate limiting e o cutover remoto. A feature flag, migrações e permissões remotas permanecem inalteradas.

## Regra de atualização

Após cada ciclo, registrar data, commit, testes, funcionalidades, feature flags, bloqueios e próxima ação. Não apagar histórico importante; mover estados anteriores para uma seção de histórico.
