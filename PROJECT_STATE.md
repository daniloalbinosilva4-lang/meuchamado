# Estado do Projeto — Meu Chamado (Documento Complementar)

> [!NOTE]
> Este documento é **complementar**. O documento oficial de estado operacional do projeto é [`docs/CURRENT_STATE.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/CURRENT_STATE.md), e o histórico detalhado de migrações e homologações anteriores está consolidado em [`docs/PROJECT_STATE.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/PROJECT_STATE.md). Este arquivo existe para orientar desenvolvedores e agentes sobre o momento atual do projeto sem duplicar ou contradizer suas fontes primárias de verdade.

---

## 1. Situação Atual da Engenharia (21 de outubro de 2026)

### A. Homologação das Fases 75.4 e 75.5 (Concluídas e Aprovadas Localmente)
- **Vínculo Seguro de Pessoas e Persistência de Dons:** Implementação concluída localmente no app móvel e validada com suíte completa de testes.
- **Auditoria de Segurança da RPC (`link_church_membership_person`):**
  - Script preparado em [`supabase/proposed_rpc/202610210001_link_church_membership_person.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610210001_link_church_membership_person.sql) com rollback em [`supabase/proposed_rpc/202610210001_link_church_membership_person_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610210001_link_church_membership_person_rollback.sql).
  - Blindagem anti-usurpação estrita: nem mesmo o papel de `owner` pode tomar o cadastro de outro membro se os dados de contato divergirem.
  - Proteção contra concorrência via `FOR UPDATE` e índice único parcial `idx_church_memberships_unique_active_person`.
- **Métricas de Validação Local:**
  - `10/10` cenários reais de banco isolado aprovados (`tests/fase75-5-linkage-and-gifts-homologation.test.ts`).
  - `56/56` testes da suíte mobile aprovados (`npm run test:mobile`).
  - `454/454` testes da suíte web aprovados (`npm run test:unit`).
  - `21/21` verificações de integridade do Expo Doctor aprovadas.
  - Empacotamento Android (Metro Bundler Hermes bytecode) aprovado sem erros.
- **Pendência Ativa (Sem Alterações nesta Fase):**
  - A aplicação da migração RPC no banco de dados remoto Supabase Staging (`pjbglfomvflfbyebsmac`) e a geração do APK `versionCode: 3` via EAS Build permanecem aguardando autorização expressa do proprietário.

---

## 2. Decisão de Produto Aprovada: Módulo Bíblia Multiversão (Fase 12.B)

- **Posicionamento:** Registrado no Roadmap oficial ([`docs/ROADMAP.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/ROADMAP.md)) como **FASE 12.B — BÍBLIA E LEITURA DAS ESCRITURAS** com classificação **FUTURO PLANEJADO** (evolução entre Versões 1.0 e 2.0 pós-estabilização do MVP).
- **Decisão Arquitetural Vinculante:** Registrada formalmente em [`docs/DECISIONS.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/DECISIONS.md) (**D-013**). O módulo Bíblia **não poderá ser acoplado à BLIVRE**.
- **Tradução Inicial:** Bíblia Livre (BLIVRE), sob licença Creative Commons Atribuição (CC BY).
- **Diretrizes Arquiteturais:**
  - Modelagem multiversão nativa (Traduções, Idiomas, Livros, Capítulos, Versículos, Texto por Tradução, Licenças, Fontes, Revisões e Status).
  - A referência bíblica canônica (Livro/Capítulo/Versículo) é neutra e desacoplada da tradução, preservando anotações, destaques, estudos e sermões ao alternar versões.
  - A preferência de tradução configurada pela liderança da igreja orienta a comunidade, mas não impede a escolha pessoal de outra tradução autorizada pelo membro no aplicativo.
  - Suporte a variações de versificação e bases textuais (ex: TR vs Texto Crítico).
- **Backlog de Versões Futuras sob Licenciamento:** NVI, NVT, NAA e correlatas, condicionadas a contrato formal de licenciamento comercial e estrito respeito a cotas de reprodução.
- **Status:** **Exclusivamente Documental**. Nenhuma tabela, migração, API ou tela bíblica foi implementada nesta etapa, preservando integralmente o foco no MVP.
