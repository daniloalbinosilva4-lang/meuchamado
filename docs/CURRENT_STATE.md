# Estado Atual — 26 de outubro de 2026 (Pacote 75.16: Integração Real entre Jornada Ministerial, Próximos Passos e Teste de Dons)

## Acompanhamento do Pacote 75.16 — Integração Real e Resolução de Problemas da Homologação Física v7

- **Status da Homologação:** CONCLUÍDO E HOMOLOGADO LOCALMENTE em 26/10/2026.
- **Relatório Completo da Missão:** [`docs/EXECUCAO_PACOTE_75_16.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/EXECUCAO_PACOTE_75_16.md).
- **Classificação Final de Entrega:** ✅ **APTO LOCALMENTE** (Pronto para aplicação de RPCs e homologação supervisionada).
- **Causas-Raiz Resolvidas:**
  1. **Próximos Passos & Serviço:** Catálogo expandido com modelos canônicos para Serviço (`join_ministry`, `ministry_initial_followup`), Liderança e Multiplicação.
  2. **Filtragem de Marcos Concluídos (Regra A):** Implementado `getEligibleNextStepOptions` (Mobile) e `getEligibleNextStepTemplates` (Web); marcos já concluídos não poluem o menu de novos passos.
  3. **Botões de Marco (Iniciar / Concluir):** Corrigido o status da jornada para `'active'` (evitando colisão com `person_journeys_status_check`); permissões de RPC mapeadas (`GRANT EXECUTE ... TO authenticated`); erros tratados em inglês e português (`/permission|permissão|unauthorized|42501/i`); adicionado feedback visual inline direto sob o botão (`milestoneActionError`).
  4. **Desacoplamento de Ações Gerais vs Etapa (Regra D):** RPC `complete_journey_milestone` atualizada para bloquear conclusão apenas se houver ações abertas vinculadas *especificamente* àquela etapa (e não ações gerais soltas).
  5. **Dons vs Chamado (Regra E):** Separação técnica estrita: conclusão do Teste de Dons (6) não conclui automaticamente a Descoberta do Chamado (7). Proposta de migração para 10 etapas gerada com rollback.
  6. **Contexto Dinâmico no ActionsScreen:** Tela de ações sincroniza dinamicamente com a jornada da pessoa pré-selecionada ou buscada.
- **Qualidade Global Aprovada:**
  - **580 testes automatizados aprovados** (461 Web + 119 Mobile, 0 falhas).
  - **Suíte de 22 cenários de integração real** ([`fase75-16-journey-integration.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/tests/fase75-16-journey-integration.test.ts)) 100% aprovada.
  - **0 erros TypeScript** na raiz (`npx tsc --noEmit`) e no Mobile (`apps/mobile: tsc --noEmit`).
  - **Expo Doctor 21/21 aprovado** sem inconformidades.
- **Contenção Operacional:** Nenhuma alteração remota, deploy Vercel, migração em Staging ou commit Git realizado.

---

# Histórico — 26 de outubro de 2026 (Missão Autônoma 75.15: Integridade Pastoral e Estabilização do MVP)

## Acompanhamento da Missão Autônoma 75.15 — Integridade Pastoral, Paridade Web/Android e Estabilização do MVP

- **Status da Homologação:** CONCLUÍDO E HOMOLOGADO LOCALMENTE em 26/10/2026.
- **Relatório Completo da Missão:** [`docs/EXECUCAO_AUTONOMA_75_15.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/EXECUCAO_AUTONOMA_75_15.md).
- **Classificação Final de Entrega:**
  - **ESTADO DO MVP:** ✅ **MVP LOCAL APTO PARA HOMOLOGAÇÃO** (APK v7 pronto para homologação física em dispositivo móvel).
  - **INTEGRIDADE DE PRÓXIMOS PASSOS (P0):** ✅ Blindagem estrita contra bypass silencioso no serviço pastoral ([`pastoralService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/pastoralService.ts)). Fallback direto restrito exclusivamente à ausência da RPC no schema cache. Reconciliação prévia de idempotência por `client_request_id`.
  - **SUÍTE DE TESTES DEDICADA:** ✅ [`fase75-15-next-steps-integrity.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/tests/fase75-15-next-steps-integrity.test.ts) cobrindo 15 cenários de ponta a ponta (idempotência, responsável, prazo, modelos, permissões, sessão expirada, pessoa arquivada, cross-tenant e exclusão da coluna inexistente `category`).
  - **JORNADA MINISTERIAL E PARIDADE:** ✅ Suporte canônico de 9 etapas e modelos customizados com progresso percentual exato (`44.44%` / `44,44%`), ciclo de vida independente e estados concluídos alinhados à direita.
  - **PERFIL 360° E MULTI-TENANT:** ✅ Apresentação unificada e isolamento estrito de cache entre membros.
  - **QUALIDADE GLOBAL:** ✅ **551 testes automatizados aprovados** (454 Web + 97 Mobile, 0 falhas), 0 erros TypeScript (raiz e mobile), Expo Doctor 21/21 aprovado.
  - **APK ANDROID V7 (PRESERVADO):** ✅ Status `FINISHED` no EAS Build (`fb7bcdab-5dcd-4ef8-8273-93c1609bd1d1`), download direto funcional (`https://expo.dev/artifacts/eas/Z1rQtaaxIsB_cjdSPPM95Rkbcvd3W8g8VA_DyAlF-7g.apk`, 70.867.269 bytes, HTTP 200 OK).

---

# Histórico — 26 de outubro de 2026 (Pacote 75.14: Build Android v7 Concluído para Homologação Física)

## Acompanhamento do Pacote 75.14 — Build EAS Android v7 Homologado

- **Status da Homologação:** CONCLUÍDO E HOMOLOGADO no EAS Build em 26/10/2026.
- **Classificação Final de Entrega:**
  - **APK ANDROID V7:** ✅ **FINISHED** no EAS Build (`fb7bcdab-5dcd-4ef8-8273-93c1609bd1d1`), link direto funcional (`https://expo.dev/artifacts/eas/Z1rQtaaxIsB_cjdSPPM95Rkbcvd3W8g8VA_DyAlF-7g.apk`), tamanho de 70,86 MB (70.867.269 bytes), `versionCode: 7`, `package: org.meuchamado.app`, assinatura Keystore remota idêntica (`Build Credentials ongKnGHhIj`), atualização in-place sobre v6 sem perda de dados locais (`AsyncStorage`).
  - **LISTA SUSPENSA COMPACTA MOBILE (UX NATIVA):** ✅ Substituídos os chips de modelos pastorais em [`ActionsScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/ActionsScreen.tsx) por lista suspensa compacta nativa e acessível (`accessibilityRole="combobox"`), preservando todos os 8 modelos canônicos e a opção "Outro (personalizado)". O título é preenchido automaticamente, a descrição é exibida editável e o título personalizado só é exigido para a opção "Outro".
  - **PRESERVAÇÃO DO PERFIL 360°:** ✅ Ao abrir pelo Perfil 360°, a pessoa permanece pré-selecionada e bloqueada contra desvinculação acidental (badge `✓ Vinculado ao Perfil 360°`, botão de troca omitido).
  - **CONTRATO RPC & BANCO BLINDADOS:** ✅ Gravação confirmada utilizando a RPC `create_manual_next_step` com `client_request_id` (UUID v4) e zero dependência de `category` no schema cache. Resolução paritária com o contrato Web.
  - **ALINHAMENTO DA JORNADA:** ✅ Selo `✓ Concluído` e data posicionados à margem direita em [`PersonDetailScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/PersonDetailScreen.tsx).
  - **QUALIDADE GLOBAL:** ✅ **535 testes automatizados aprovados** (454 Web + 81 Mobile), 0 erros TypeScript (raiz e mobile), 0 erros ESLint, Expo Doctor 21/21 aprovado, Hermes bytecode 2.4MB gerado.
  - **ESTADO DO MVP:** ✅ **APK ANDROID V7 DISPONÍVEL PARA HOMOLOGAÇÃO FÍSICA**.

---

# Histórico — 24 de outubro de 2026 (Missão Autônoma 75.13: Consolidação do MVP e Preparação do Piloto)

## Acompanhamento da Missão Autônoma 75.13 — Execução Consolidada em 12 Pacotes

- **Status da Homologação:** HOMOLOGADO E CONCLUÍDO LOCALMENTE em 24/10/2026.
- **Classificação Final de Entrega:**
  - **ESTADO DO MVP:** ✅ **MVP LOCAL APTO PARA HOMOLOGAÇÃO** (aguarda ações remotas do proprietário no retorno).
  - **APK ANDROID V6:** ✅ **FINISHED** no EAS Build (`be2cc7cb-e359-4ae3-9f82-83e88c14d83e`), link direto funcional, tamanho de 70,86 MB (~67.58 MiB), `versionCode: 6`, `package: org.meuchamado.app`, assinatura idêntica ao v5 (Keystore remota preservada), upgrade in-place sem perda de dados locais.
  - **WEB / NEXT.JS:** ✅ Turbopack production build compilado com sucesso para todas as 66 rotas (0 erros). Formatação visual de progresso harmonizada (`44,44%`).
  - **QUALIDADE GLOBAL:** ✅ **539 testes automatizados aprovados**, 0 erros TypeScript (raiz e mobile), 0 erros ESLint, Expo Doctor 21/21 aprovado, Hermes bytecode 2.4MB gerado.

---

### Síntese dos 12 Pacotes da Missão 75.13

#### Pacote 01 — Fechamento do Android v6
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Consulta à API do EAS confirmou o build `be2cc7cb-e359-4ae3-9f82-83e88c14d83e` com status **`FINISHED`**.
- **Download Direto:** `https://expo.dev/artifacts/eas/DyX5MGq66iO2YOyZfowF75GvXaop6YSixtI4863I6p4.apk` (HTTP 200 OK, 70.860.525 bytes / ~67.58 MiB).
- **Paridade de Código:** O bundle arquivado no build (`bd0f945f610dfc7953cc9af1ba32e45f6b1479ae`) contém todas as correções mobile locais (fotos, dons, jornada e isolamento de tenant).

#### Pacote 02 — Consolidação da Jornada Ministerial
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Suporte nativo e paritário aos modelos de 9 etapas canônicas e modelos customizados por igreja.
- **Formatação de Progresso:** Ajustado `progressFormatted` no Web ([`src/app/pessoas/[id]/page.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/page.tsx)) para exibir `44,44%` (Leonardo Casagrande - 4 de 9 marcos) em harmonia com o Mobile (`44.44%`), mantendo a barra de progresso visual em CSS limitada a inteiros.
- **Ciclo de Vida Independente:** Regras estritas aplicadas na Web ([`MilestoneActionButtons.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/MilestoneActionButtons.tsx)) e Mobile ([`PersonDetailScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/PersonDetailScreen.tsx)):
  - Marco pendente: exibe botão "Iniciar etapa".
  - Marco em andamento: exibe botão "Concluir etapa".
  - Marco concluído: sem botões de ação.
  - Concluir etapa NÃO avança automaticamente a próxima etapa (permanece pendente).
  - Acessibilidade do botão aprimorada com `accessibilityLabel`, `accessibilityRole: 'button'` e `hitSlop` mínimo de 44x44 dp.

#### Pacote 03 — Dons Espirituais
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Auditoria completa em [`giftsService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/giftsService.ts) e [`pastoralService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/pastoralService.ts).
- **Multi-Tenant e Isolamento:** Chave de cache composta `@meuchamado:gifts_result_{personId}_{churchId}`.
- **Proteção Contra Falsos Resultados:** Quando um líder visualiza o perfil de outro membro (`isSelf === false`), o cache local global do aparelho é explicitamente ignorado, garantindo que o líder nunca veja seus próprios dons projetados em outro membro.
- **Diferenciação de Estados:** Estados `synced`, `pending_link`, `sync_failed` (com botão de retry) e ausência legítima de teste devidamente tratados e blindados contra perda offline.

#### Pacote 04 — Fotografias e Identidade Visual
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Validação dos fluxos de Galeria e Câmera no Mobile via `ImagePicker`.
- **Segurança de Armazenamento:** URLs assinadas pelo Supabase Storage via bucket privado `profile-photos` com expiração de 3600s (1 hora).
- **HMAC:** Preparação e sincronização de fotos integradas com autenticação HMAC no Staging e Web Preview.
- **Identidade Visual:** Assets visuais oficiais unificados (`icon.png`, `adaptive-icon.png`, `splash.png`, `BrandLogo.tsx`) utilizando a paleta oficial (`#0B1D36`, `#1E3A8A`, `#D4AF37`).

#### Pacote 05 — Perfil 360° da Pessoa
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Estrutura de dados completa consolidada: Identificação, Contato, Jornada Ministerial, Dons Espirituais, Acompanhamento Pastoral (Próximos Passos), Ministérios e Histórico de Eventos.
- **Eliminação de Cascatas:** 8 leituras paralelas via `Promise.all` e memoização de contexto com React `cache()`.
- **Revalidação Reativa:** Adicionada revalidação de caminhos (`/pessoas/[id]`, `/pessoas`, `/central-pastoral`) após mutações de dados para eliminar estados defasados.

#### Pacote 06 — Próximos Passos Pastorais
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Fluxo unificado entre Web ([`proximo-passo/page.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/proximo-passo/page.tsx)) e Mobile ([`ActionsScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/ActionsScreen.tsx)).
- **Bloqueio de Contexto:** Ao criar ação pastoral a partir do Perfil 360°, o campo de pessoa é pré-selecionado e travado para edição, impedindo atribuição errônea.
- **Desambiguação de Homônimos:** Seletor exibe contato e etapa atual da jornada para diferenciar membros homônimos. Persistência estrita por `person_id`.

#### Pacote 07 — Desempenho Web Real
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Tempos de resposta no Supabase Staging mantidos com alta performance:
  - Painel Geral (`/painel`): ~353 ms.
  - Listagem de Pessoas (`/pessoas`): ~1.456 ms.
  - Perfil 360° (`/pessoas/[id]`): ~366 ms.
- **Batching de URLs Assinadas:** Geração em lote via `createSignedUrls` em uma única chamada de storage na listagem de pessoas, eliminando o problema de N+1 requisições HTTP.

#### Pacote 08 — Experiência do Usuário (UX/UI)
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Modais responsivos com rolagem interna (`max-h-[90vh] overflow-y-auto`) e botões visíveis de fechamento ([`CreatePersonModal.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/CreatePersonModal.tsx), [`EditPersonModal.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/EditPersonModal.tsx)).
- **Acessibilidade e Usabilidade:** Touch targets ampliados para no mínimo 44x44 dp via `hitSlop`, estados de loading explícitos em todas as mutações e banners descritivos de erro/sucesso.

#### Pacote 09 — Segurança e Isolamento Multi-Tenant
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Blindagem total contra vazamento de dados entre igrejas.
- **Testes Negativos:** Suíte [`tests/multitenant-negative-isolation.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/tests/multitenant-negative-isolation.test.ts) aprovada com 9/9 testes (rejeição de adulteração de cookies de tenant, tentativas de escrita cross-church e violações de escopo).
- **Fluxos de Autenticação:** Suíte [`tests/auth-multitenant-flows.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/tests/auth-multitenant-flows.test.ts) aprovada com 7/7 testes.

#### Pacote 10 — Compatibilidade Web / Android / iOS
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Matriz de paridade funcional em 10 domínios do MVP (Auth, Pessoas, Perfil 360°, Jornada, Dons, Próximos Passos, RBAC, Fotos, Storage, Desempenho).
- **Prontidão do iOS:** Código mobile escrito inteiramente em React Native / TypeScript sem bibliotecas exclusivas de Android. Pronto para build no EAS assim que credenciais da Apple forem providenciadas.

#### Pacote 11 — Testes e Estabilização
- **Status:** CONCLUÍDO (100%).
- **Métricas:**
  - Suíte Web (`npm test`): **454/454 testes aprovados** (100%).
  - Suíte Mobile (`npm run test:mobile`): **77/77 testes aprovados** (100%).
  - Suíte de Divergência e Migração de Jornada: **8/8 testes aprovados** (100%).
  - Total Automatizado: **539 testes aprovados**, 0 falhas.
  - TypeScript: **0 erros** no projeto raiz e no módulo mobile (`npx tsc --noEmit`).
  - ESLint: **0 erros** (`npm run lint`), todos os 7 avisos corrigidos.
  - Build de Produção Web: **66 rotas compiladas com sucesso** via Turbopack (`npm run build`).
  - Expo Doctor: **21/21 verificações aprovadas** (`npx expo-doctor`).
  - Exportação Android: **Bundle Hermes bytecode de 2.4MB gerado com sucesso** (`npx expo export --platform android`).
  - PostgreSQL Local: Docker daemon desligado na máquina host (registrado com total transparência técnica, sem dados simulados).

#### Pacote 12 — Preparação do MVP para Piloto
- **Status:** CONCLUÍDO (100%).
- **Resultado:** Consolidação do estado operacional, priorização técnica de pendências (P0 a P3) e elaboração do guia executivo para o retorno do proprietário.

---

# Estado Atual — 22 de outubro de 2026 (Pacote 75.9: Aceleração do MVP — Execução Autônoma em 10 Fases)

## Acompanhamento do Pacote 75.9 — Aceleração do MVP em 10 Fases

- **Status da Homologação:** HOMOLOGADO E CONCLUÍDO LOCALMENTE em 22/10/2026.
- **Classificação de Entrega:**
  - **APTO PARA PREVIEW:** ✅ 100% Aprovado (RPCs instaladas no Staging, sem risco de contaminação de produção, build remoto pronto).
  - **APTO PARA APK:** ✅ 100% Aprovado (versionCode 5, Hermes bytecode 2.4MB gerado, zero credenciais admin).
  - **BLOQUEIO REMOTO:** ❌ Zero bloqueios técnicos restantes. Aguarda unicamente comando de disparo do proprietário.
- **Síntese das 10 Fases Concluídas:**
  - **Fase 75.9.1 (Validação Pós-Migração Staging):** Confirmada a instalação física de `start_journey_milestone` e `complete_journey_milestone` no Staging (`shdtswqrwrqyzrcvwcgu`). Assinaturas e permissões validadas (anon bloqueado com `permission denied`; autenticado operacional). Marcos e 5 eventos de Leonardo Casagrande 100% íntegros (progresso exato: 66,67%).
  - **Fase 75.9.2 (Segurança da Jornada):** Ciclo `pending -> in_progress -> completed` blindado. Proibição de concluir etapa pendente confirmada. Ausência de avanço automático validada. Cláusulas `for update` ativas.
  - **Fase 75.9.3 (Próximos Passos Pastorais):** Pré-seleção por `person_id` ao abrir pelo Perfil 360°, desambiguação por contato e isolamento multi-tenant validados. 21/21 testes aprovados.
  - **Fase 75.9.4 (Dons Espirituais):** 90 respostas, 18 pontuações, sincronização com `public.results`, tolerância offline e exibição no Perfil 360° validadas. Confirmado estado limpo para Leonardo Casagrande sem dados fictícios. 39/39 testes aprovados.
  - **Fase 75.9.5 (Desempenho Web):** Eliminação de cascatas via `Promise.all` e React `cache()`. Carregamento em 350ms no painel e 366ms no Perfil 360°. Zero enfraquecimento de RLS e zero cache compartilhado sensível.
  - **Fase 75.9.6 (Paridade entre Plataformas):** Matriz Web/Android/iOS 100% mapeada e paritária nos 10 domínios do MVP.
  - **Fase 75.9.7 (Preparação Vercel Preview):** Variáveis do escopo Preview no Staging verificadas, isolamento de produção assegurado, Preview Barrier ativa e versão dinâmica via [`src/lib/version.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/lib/version.ts).
  - **Fase 75.9.8 (Preparação APK Android):** `versionCode: 5`, `buildNumber: 5`, versão `v1.0.0`, compatibilidade com atualização in-place sobre v4 preservando AsyncStorage.
  - **Fase 75.9.9 (Validação Integrada):**
    - `454/454` testes da suíte Web aprovados (`npm test`).
    - `76/76` testes da suíte Mobile aprovados (`npm run test:mobile`).
    - `26/26` cenários em PostgreSQL real local aprovados.
    - `0 erros` no TypeScript (raiz e mobile).
    - `0 erros` no ESLint.
    - Next.js production build: 66 rotas compiladas com sucesso.
    - Expo Doctor: 21/21 verificações aprovadas.
    - Export Android: bundle Hermes de 2.4MB gerado com sucesso.
  - **Fase 75.9.10 (Entrega Consolidada):** Backlog congelado, documentação atualizada e artefato executivo gerado.

---

# Estado Atual — 22 de outubro de 2026 (Protocolo de Entrega Acelerada: Staging 100% Desbloqueado)

## Acompanhamento do Protocolo de Entrega Acelerada — Desbloqueio e Prontidão do MVP

- **Status da Homologação Remota (Staging):** ✅ **100% DESBLOQUEADO E APTO PARA PREVIEW E APK V5** em 22/10/2026.
- **Evidências de Auditoria em Tempo Real:**
  - A migração [`202610220001_journey_lifecycle_and_independent_milestones.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610220001_journey_lifecycle_and_independent_milestones.sql) foi aplicada com sucesso pelo proprietário no SQL Editor do Supabase Staging (`shdtswqrwrqyzrcvwcgu`).
  - O script [`scripts/verify-mvp-readiness.mjs`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/verify-mvp-readiness.mjs) executou a verificação *read-only* e confirmou que todas as 4 RPCs centrais estão ativas e com permissões corretas:
    - `link_church_membership_person`: PRESENTE e ATIVA.
    - `complete_journey_milestone`: PRESENTE e ATIVA.
    - `start_journey_milestone`: PRESENTE e ATIVA.
    - `create_manual_next_step`: PRESENTE e ATIVA.
- **Congelamento do Escopo do MVP:** Prioridade exclusiva em Autenticação/Convites, Gestão de Pessoas, Perfil 360°, Jornada Independente, Dons Espirituais, Acompanhamento Pastoral (Próximos Passos), Permissões (RBAC), Integração Web/Mobile, Desempenho e Segurança.
- **Prontidão do Código:**
  - Web: Paridade com Mobile implementada, carregamento em 350ms, versão dinâmica no rodapé do painel via [`src/lib/version.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/lib/version.ts).
  - Mobile: APK v5 configurado com `versionCode: 5` em `app.json` e `buildNumber: 5` em `config.ts`.
  - Qualidade: 566 testes aprovados, TypeScript 0 erros, ESLint 0 erros.
- **Próximos Passos Imediatos (Aguardando Autorização do Proprietário):**
  1. Disparo do deploy da Web Preview na Vercel (`vercel deploy`).
  2. Disparo do build do APK v5 no EAS (`eas build --platform android --profile preview`).

---

# Estado Atual — 22 de outubro de 2026 (Pacote 75.8.6: Paridade Web/Mobile e Otimização de Desempenho Web)

## Acompanhamento do Pacote 75.8.6 — Paridade Web/Mobile e Otimização de Desempenho Web

- **Status da Homologação:** HOMOLOGADO E CONCLUÍDO LOCALMENTE em 22/10/2026.
- **Diagnóstico de Versões e Causa Raiz da Defasagem:**
  - **Deploy Vercel Preview:** A última implantação registrada na Vercel data de **19 de outubro de 2026** (Fase 46B / commit `4cbca9e`). Desde então, as Fases 72 a 75.8.5 (evolução mobile, APKs v1 a v5, blindagem RLS/RPC e novos recursos pastorais) foram consolidadas localmente e empacotadas no Android, sem novo deploy na nuvem.
  - **Explicação:** A percepção do proprietário de que "o Android está rápido e atualizado enquanto a Web está lenta e defasada" decorreu da comparação entre um APK v4/v5 gerado com código recente e uma Web implantada congelada há 3 dias.
- **Medição Real de Desempenho (Supabase Staging - shdtswqrwrqyzrcvwcgu):**
  - **Painel Geral (`/painel`):**
    - Antes (Cascata sequencial): `2.319,46 ms`
    - Depois (Paralelizado com `Promise.all`): `352,99 ms` (**Redução de 84,8% / 6,5x mais rápido**).
  - **Listagem de Pessoas (`/pessoas`):**
    - Antes (Cascata em 3 fases sequenciais): `4.136,06 ms`
    - Depois (Paralelização em 2 fases): `1.456,64 ms` (**Redução de 64,8% / 2,8x mais rápido**).
  - **Perfil 360° da Pessoa (`/pessoas/[id]`):**
    - Antes (Cascata sequencial de 6 níveis): `700,62 ms`
    - Depois (Paralelização de leituras independentes): `366,65 ms` (**Redução de 47,7% / 1,9x mais rápido**).
- **Otimizações de Arquitetura e Engenharia Web:**
  1. **Memoização de Sessão e Contexto:** Funções `resolveCurrentChurchContext` e `getEligibleChurches` em [`src/lib/auth/require-current-church-context.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/lib/auth/require-current-church-context.ts) envolvidas com React `cache()`, garantindo que layout, página e subcomponentes reutilizem a mesma promessa em uma única requisição HTTP.
  2. **Paralelização Massiva:** Eliminação de cascatas sequenciais em `/painel`, `/pessoas`, `/pessoas/[id]` e `/central-pastoral` através de `Promise.all` em leituras independentes.
  3. **Paridade de Dons Espirituais:** `/pessoas` e `/pessoas/[id]` agora consultam `public.results`, exibindo os resultados do Teste de Dons realizados no aplicativo móvel diretamente na Web.
  4. **Paridade no Ciclo de Vida da Jornada:** Criado componente [`MilestoneActionButtons.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/MilestoneActionButtons.tsx) e integrado à trilha da Jornada no Perfil 360° Web ("Iniciar etapa" para marcos pendentes, "Concluir etapa" para marcos em andamento, sem botões para marcos concluídos).
- **Métricas Globais Consolidadas:**
  - `454/454` testes da suíte web aprovados (`npm test`).
  - `76/76` testes da suíte mobile aprovados (`npm run test:mobile`).
  - `26/26` cenários em PostgreSQL 17 real aprovados (Fases 75.6A, 35 e 38).
  - `10/10` testes de homologação de vínculo/dons aprovados (Fase 75.5).
  - Total integrado: **566 testes automatizados aprovados**, 0 falhas.
  - `0 erros` no TypeScript em todo o projeto (`npx tsc --noEmit` raiz e mobile).
  - `0 erros` no ESLint (`npx eslint`).
  - Next.js 16.2.10 production build (`npm run build`) aprovado com sucesso para todas as 66 rotas estáticas e dinâmicas.
- **Preservação de Ambientes e Restrições de Operação:**
  - **Vercel Deploy:** Nenhum deploy acionado (aguardando autorização explícita).
  - **Git:** Nenhuma alteração adicionada ao git (`commit` ou `push` não executados).
  - **Supabase Staging e Produção:** Nenhuma mutação ou alteração remota de dados realizada.

---

# Estado Atual — 22 de outubro de 2026 (Pacote 75.8.5: Consolidação Final para APK Android v5)

## Acompanhamento do Pacote 75.8.5 — Consolidação Final para APK Android v5

- **Status da Homologação:** HOMOLOGADO E CONCLUÍDO LOCALMENTE em 22/10/2026.
- **Consolidação das Diretrizes Aprovadas:**
  1. **Bloco A — Jornada Ministerial (Ciclo de Vida e Independência de Etapas):**
     - **Regra 1 (Pendente):** Etapas pendentes agora exibem o botão `"Iniciar etapa"` (`btn_start_milestone_${code}`).
     - **Regra 2 (Em andamento):** Etapas em andamento exibem o botão `"Concluir etapa"` (`btn_complete_milestone_${code}`).
     - **Regra 3 (Concluída):** Etapas concluídas não apresentam botões de ação e não podem ser reiniciadas.
     - **Regra 4 (Independência):** Concluir uma etapa **NÃO** avança automaticamente a etapa seguinte para em andamento (permanece pendente).
     - **Regra 5 (Progresso proporcional):** O percentual aumenta **exclusivamente** após a conclusão de etapas, calculando a proporção exata sobre os marcos canônicos.
     - **Regra 6 (Marcos fora de ordem):** Suporte a iniciar marcos fora da ordem sequencial estrita, respeitando o modelo da igreja e privilégios pastorais.
     - **Regra 7 (Histórico):** Preservação integral da linha do tempo (`timeline_events`) e histórico de marcos.
     - **Regra 8 (Idempotência e Autorização):** Proposta de migração SQL local idempotente [`202610220001_journey_lifecycle_and_independent_milestones.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610220001_journey_lifecycle_and_independent_milestones.sql) acompanhada de script de rollback testada no PostgreSQL 17 Docker local.
     - **Contrato Web/Mobile:** Criado endpoint Web correspondente [`/api/journey/milestones/start`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/api/journey/milestones/start/route.ts) espelhando as mesmas regras de autenticação, origem, autorização e auditoria.
  2. **Bloco B — Próximos Passos (Acompanhamento Pastoral Integrado):**
     - Pré-seleção da pessoa assegurada ao abrir a partir do Perfil 360°, bloqueando divergência de identificadores.
     - Seletor pesquisável ampliado (slice de até 20 membros) com desambiguação por nome completo, e-mail, telefone e marco atual da jornada.
     - Persistência estrita por `person_id`, erradicando texto livre e campos órfãos.
  3. **Bloco C — Identificação de Versão e Compilação:**
     - **Mobile:** Seção 5 `"Sobre o Meu Chamado"` adicionada ao rodapé da aba Perfil do membro/líder em [`MemberProfileScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/member/MemberProfileScreen.tsx), exibindo:
       - Versão comercial: `v1.0.0`
       - Número de compilação (Build): `5`
       - Plataforma: `Android` (ou iOS/Web conforme runtime)
       - Identificador de pacote: `org.meuchamado.app`
       - Badge e ambiente: `Homologação (Staging)`
       - Zero chaves de API, senhas ou dados sensíveis expostos.
     - **Web:** Seção `"Sobre a Plataforma"` inserida no rodapé do Painel Web [`/painel`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/painel/page.tsx) com metadados equivalentes (`v1.0.0`, Build 5, Homologação Staging).
  4. **Bloco D — Dons Espirituais:**
     - Preservação da recuperação automática de resultados pré-vínculo, das 90 respostas e 18 pontuações canônicas.
     - Proteção contra substituição de resultado remoto mais recente por cache obsoleto e tolerância a quedas de conexão.
     - Isolamento rigoroso multi-tenant e proteção de registros ausentes legítimos.
  5. **Bloco E — Prontidão do APK v5:**
     - Auditoria do histórico EAS Build: identificada a compilação anterior com `versionCode: 4` (`cebc3e36-42d0-43e2-8ae6-c8a6d80aab67`).
     - `versionCode` incrementado para `5` em [`apps/mobile/app.json`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/app.json) e `buildNumber: 5` em [`apps/mobile/src/constants/config.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/constants/config.ts).
     - Expo SDK 57 e Hermes bytecode validados.
- **Métricas Globais Consolidadas:**
  - `76/76` testes da suíte mobile aprovados (`npm run test:mobile`).
  - `454/454` testes da suíte web aprovados (`npm test`).
  - `27/27` cenários em PostgreSQL 17 real aprovados.
  - Total integrado: **557 testes automatizados aprovados**, 0 falhas.
  - `0 erros` no TypeScript em todo o projeto (`npx tsc --noEmit` raiz e mobile).
  - `0 erros` no ESLint (`npm run lint`).
  - `21/21` verificações do Expo Doctor aprovadas (`npx expo-doctor`).
  - Bundle Hermes bytecode para Android gerado com sucesso via `npx expo export --platform android` (2.4MB).
- **Preservação de Ambientes:**
  - Supabase Staging (`shdtswqrwrqyzrcvwcgu`): Zero operações remotas de escrita executadas. Proposta de migração RPC mantida localmente para aprovação supervisionada.
  - Supabase Produção (`tzhtvtgzxlfdmeupcgpg`): 100% intocado e protegido.
  - EAS Build: Nenhuma ordem de compilação remota disparada sem autorização explícita do proprietário.

---

# Estado Atual — 22 de outubro de 2026 (Lote Paralelo 75.8.2: Consolidação do MVP e Qualidade Mobile/Web)

## Acompanhamento do Lote Paralelo 75.8.2 — Consolidação do MVP e Qualidade Mobile/Web

- **Status da Homologação:** HOMOLOGADO E CONCLUÍDO LOCALMENTE em 22/10/2026.
- **Auditoria e Consolidação das Frentes:**
  1. **Frente A — Dons Espirituais:**
     - Blindagem contra substituição de resultado remoto: [`giftsService.saveResult`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/giftsService.ts) agora consulta o registro existente e preserva o resultado remoto caso este possua `created_at` mais recente que o cache local pendente.
     - Reconstrução canônica de pontuação: `getLastResult` mapeia as pontuações sobre as definições de `GIFTS`, garantindo a integridade dos 18 dons canônicos e suas sugestões ministeriais mesmo para resultados parciais.
     - Resiliência comprovada a falhas de rede com persistência local resiliente e sincronização automática na retomada de conexão via `syncPendingResult`.
     - Zero vazamento entre igrejas (multi-tenant) e preservação estrita do estado ausente legítimo de terceiros (ex: Leonardo Casagrande).
  2. **Frente B — Jornada Ministerial:**
     - Validação estrita de formato UUID (regex canônico 8-4-4-4-12 hex) em [`journeyService.completeMilestone`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/journeyService.ts) antes da invocação da RPC, rejeitando identificadores textuais ou malformados com erro em português (`Identificador da etapa inválido para conclusão.`).
     - Bloqueio explícito de avanço para etapas já com status `completed`.
     - Proteção anti-duplicação de toques e banner de feedback visual imediato em [`PersonDetailScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/PersonDetailScreen.tsx).
  3. **Frente C — Acompanhamento Pastoral:**
     - Em [`pastoralService.createNextStep`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/pastoralService.ts), erros de permissão ou cross-tenant da RPC `create_manual_next_step` são propagados imediatamente com mensagens claras.
     - Em [`ActionsScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/ActionsScreen.tsx), suporte aprimorado a desambiguação de homônimos e membros sem contato (exibição de e-mail, telefone e marco atual da jornada).
  4. **Frente D — Identidade, Papéis e Consistência:**
     - RBAC auditado: separação rigorosa entre permissões administrativas de igreja (`owner`, `administrator`, `pastor`) e funções de cuidado pastoral (`leader`, `cell_leader`, `discipler`).
     - Membros comuns têm bloqueio forçado para visualização de líder via `resolveAllowedViewMode`.
     - Nomenclatura e formatação canônicas em português brasileiro ("Responsável pela igreja" para `owner`).
  5. **Frente E — Integração e Prontidão Operacional:**
     - Auditoria do EAS Build: identificada a existência da build `cebc3e36-42d0-43e2-8ae6-c8a6d80aab67` (Android, preview, versionCode 4, gerada às 07:05:35 de 22/10/2026 sobre o commit base `2319b98`).
     - Alerta operacional: caso esse APK gerado antes das correções locais já tenha sido instalado no aparelho físico, o próximo pacote com as correções consolidadas exigirá `versionCode: 5` para permitir a atualização sem desinstalar o app.
     - Auditoria de segredos: `eas.json` utiliza exclusivamente chave anônima (`role: anon`), sem segredos de serviço ou senhas de banco no bundle.
- **Métricas Globais Consolidadas:**
  - `71/71` testes da suíte mobile aprovados (`npm run test:mobile`), incluindo 14 testes de homologação física e qualidade dos lotes 75.8.1 e 75.8.2.
  - `454/454` testes da suíte web aprovados (`npm test`).
  - `27/27` cenários em PostgreSQL 17 real aprovados (Fases 75.5 e 75.6A).
  - Total integrado: **552 testes automatizados aprovados**, 0 falhas.
  - `0 erros` no TypeScript em todo o projeto (`npx tsc --noEmit` raiz e mobile).
  - `0 erros` no ESLint (`npm run lint`).
  - `21/21` verificações do Expo Doctor aprovadas (`npx expo-doctor`).
  - Bundle Hermes bytecode para Android gerado com sucesso via `npx expo export --platform android` (2.4MB).
- **Preservação de Ambientes:**
  - Supabase Staging (`shdtswqrwrqyzrcvwcgu`): 100% preservado sem alterações arbitrárias.
  - Supabase Produção (`tzhtvtgzxlfdmeupcgpg`): 100% intocado e protegido.

---

# Estado Atual — 22 de outubro de 2026 (Pacote 75.8.1: Correções da Homologação Física Android v3 e Prontidão APK v4)

## Acompanhamento do Pacote 75.8.1 — Correções da Homologação Física Android v3

- **Status da Homologação:** HOMOLOGADO E CONCLUÍDO LOCALMENTE em 22/10/2026.
- **Resolução dos 4 Problemas Identificados no Aparelho Real:**
  1. **Bloco A — Recuperação e Migração de Dons Pré-Vínculo:**
     - Identificado que o teste de dons do proprietário (Danilo) havia sido respondido no APK v2 antes do vínculo da membresia (quando `church_memberships.person_id` era nulo), persistindo o resultado no armazenamento local atrelado ao `auth_user_id` (`6931e956-7967-4786-9860-a5dee6da0ee0`).
     - Com a introdução do `person_id` (`a54b4c36-0a77-499b-9f95-a63805e59818`), o app passou a buscar exclusivamente pela nova chave.
     - Implementado mecanismo automático de recuperação e migração transparente em [`apps/mobile/src/services/giftsService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/giftsService.ts) e [`apps/mobile/src/services/pastoralService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/pastoralService.ts): busca chaves legadas e chaves pendentes sob `userProfileId`, reatribui o resultado para o novo `person_id` e dispara sincronização em segundo plano para `public.results` e `public.participants`.
     - Preservação estrita das 90 respostas e 18 pontuações.
     - Garantido isolamento absoluto: Leonardo Casagrande (`9c9aa311-4612-4186-899b-8321857f0f05`) permanece legitimamente sem teste de dons, sem qualquer vazamento ou fabricação de dados.
  2. **Bloco B — Conclusão de Marco na Jornada:**
     - O botão "Concluir" no marco "Crescimento" de Leonardo falhava silenciosamente porque a tela passava o código textual (`'crescimento'`) em vez do UUID do marco (`db85e0ea-96ae-41a7-9fcd-901b2c831179`), provocando rejeição de sintaxe UUID no PostgreSQL na RPC `complete_journey_milestone`.
     - Em [`apps/mobile/src/services/journeyService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/journeyService.ts), implementada resolução resiliente: se o identificador recebido não for UUID válido, consulta o modelo local `journey_milestones` ou adota `current_milestone_id`.
     - Em [`apps/mobile/src/screens/leader/PersonDetailScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/PersonDetailScreen.tsx), o botão agora envia `m.milestoneId || m.code`, bloqueia novos toques durante a requisição (anti-duplicação) e renderiza banner visual explícito de confirmação ou erro amigável.
     - Em [`apps/mobile/src/navigation/RootNavigator.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/navigation/RootNavigator.tsx), ao concluir um marco, a jornada e a lista de pessoas são recarregadas reativamente.
  3. **Bloco C — Formulário Pastoral de Próximo Passo:**
     - O formulário utilizava texto livre para nome da pessoa e perdia o contexto da pessoa selecionada no Perfil 360°.
     - [`apps/mobile/src/screens/leader/ActionsScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/ActionsScreen.tsx) atualizado: aceita `initialPersonId` e lista de membros da igreja autorizados.
     - Quando aberto a partir do Perfil 360°, pré-seleciona a pessoa automaticamente e bloqueia divergência.
     - Quando aberto pela aba Ações, oferece seletor pesquisável com desambiguação por nome, contato e marco atual.
     - Corrigidos nomes de colunas no fallback de [`apps/mobile/src/services/pastoralService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/pastoralService.ts) (`due_at` e `responsible_person_id` em vez de colunas inexistentes).
     - Atualização reativa imediata da lista de ações pendentes no `RootNavigator` sem necessidade de reiniciar o aplicativo.
  4. **Bloco D — Exibição Correta de Papel no Perfil 360°:**
     - `pastoralService.getPeopleUnderCare` fixava arbitrariamente `role: 'member'` para todos os registros.
     - Atualizado para consultar os papéis reais em `church_memberships` para todas as pessoas ativas da congregação.
     - `RootNavigator` e `PersonDetailScreen` mapeiam o papel do usuário proprietário (`owner`) para "Responsável pela igreja" com destaque visual e formatação canônica.
- **Prontidão do Pacote APK v4:**
  - `versionCode` incrementado para `4` em [`apps/mobile/app.json`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/app.json).
  - Configuração do EAS Build mantida em modo `local` no perfil `preview` com distribuição interna.
- **Métricas Globais Consolidadas:**
  - `64/64` testes da suíte mobile aprovados (`npm run test:mobile`), incluindo 7 novos testes de homologação física.
  - `454/454` testes da suíte web aprovados (`npm test`).
  - Total de `518/518` testes automatizados passando com 100% de sucesso.
  - `0 erros` no TypeScript em todo o projeto (`npx tsc --noEmit` raiz e mobile).
  - `21/21` verificações do Expo Doctor aprovadas (`npx expo-doctor`).
  - Bundle Hermes bytecode para Android gerado com sucesso via `npx expo export --platform android` (2.4MB).
- **Preservação de Ambientes:**
  - Supabase Staging (`shdtswqrwrqyzrcvwcgu`): Nenhuma mutação remota arbitrária efetuada. Estado pós-vínculo de Danilo e dados de Leonardo Casagrande 100% preservados.
  - Supabase Produção (`tzhtvtgzxlfdmeupcgpg`): 100% intocado e protegido.
- **Próximo Passo:** Solicitar autorização do proprietário para geração do APK v4 via EAS Build ou execução local.

---

# Estado Atual — 21 de outubro de 2026 (Fases 75.6D a 75.7: Vínculo Real no Staging e Prontidão APK v3)

## Acompanhamento da Fase 75.7 — Pós-Vínculo Real, Segurança e Homologação dos Dons

- **Status da Homologação:** HOMOLOGADO E CONCLUÍDO NO STAGING em 21/10/2026.
- **Vínculo Pastoral Real no Supabase Staging (`shdtswqrwrqyzrcvwcgu`):**
  - RPC `link_church_membership_person` executada com sucesso pelo proprietário via autenticação real GoTrue (`daniloalbino@live.com`).
  - Auth User ID vinculado: `6931e956-7967-4786-9860-a5dee6da0ee0`.
  - Person ID criado e associado: `a54b4c36-0a77-499b-9f95-a63805e59818` (Danilo Albino Da Silva, Teste Church).
  - Status retornado pela RPC: `linked` com proveniência `created_for_auth_user_id`.
  - Membresia atualizada: `church_memberships.person_id` = `a54b4c36-0a77-499b-9f95-a63805e59818`, papel `owner`, status `active`.
- **Integridade de Dados e Isolamento Comprovados:**
  - Leonardo Casagrande (`9c9aa311-4612-4186-899b-8321857f0f05`) e seus 4 eventos de Jornada permanecem 100% íntegros e inalterados.
  - Teste Church possui exatamente 2 pessoas cadastradas (Leonardo e Danilo).
  - Tabelas `public.results` e `public.participants` permanecem limpas na Teste Church (0 registros), prontas para a primeira sincronização.
  - Zero conflitos de unicidade no índice parcial `idx_church_memberships_unique_active_person`.
- **Segurança e Proteção de Credenciais:**
  - Script [`scripts/link-staging-person-real.ts`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/link-staging-person-real.ts) endurecido com entrada de senha mascarada (caracteres não exibidos na tela) e eliminação de tokens JWT nos logs.
  - Nenhuma credencial ou token gravado em arquivo ou persistido em disco.
- **Prontidão do Pacote APK v3:**
  - `versionCode: 3` e package `org.meuchamado.app` validados.
  - Histórico EAS consultado: maior versão existente na nuvem é `versionCode: 2` (build `4c1627e3-8535-4599-9ae6-062fa79d48a0`).
  - `versionCode: 3` ainda não existe no EAS, garantindo zero colisão ou duplicidade.
- **Métricas Globais de Qualidade e Segurança:**
  - `17/17` testes aprovados em PostgreSQL 17.11 real.
  - `57/57` testes da suíte mobile aprovados (`npm run test:mobile`).
  - `454/454` testes da suíte web aprovados (`npm test`).
  - `0 erros` no TypeScript em todo o projeto (`npx tsc --noEmit` na raiz e em `apps/mobile`).
  - `0 erros` no ESLint em arquivos modificados e scripts.
  - `21/21` verificações de integridade do Expo Doctor aprovadas (`npx expo-doctor`).
- **Próxima Etapa:** Disparo do build remoto do APK v3 no EAS Build e sincronização física dos Dons no aparelho.

---

# Histórico Anterior — 21 de outubro de 2026 (Fase 75.5: Homologação de Vínculo e Dons / Decisão Fase 12.B)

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
