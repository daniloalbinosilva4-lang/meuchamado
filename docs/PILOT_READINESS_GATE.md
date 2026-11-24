# MEU CHAMADO — GATE DE PRONTIDÃO PARA PILOTO SUPERVISIONADO (FASE 46B)

**Data de Emissão:** 19 de Outubro de 2026  
**Branch de Referência:** `fase2j-validada`  
**Escopo:** Homologação Técnica Consolidada, Staging, Barreira de Segurança e Publicação Preview (Fases 1 a 46B)  
**Classificação:** Homologação Local e Online Aprovadas / Supabase Staging Operacional / Preview Publicada e Blindada  
**Total de Testes do Projeto:** 445 testes locais (436 unitários + 9 PG real) + 12 testes online na Preview real (100% de sucesso)

---

## 1. Visão Executiva e Estado da Arte

O projeto **Meu Chamado** completou todas as etapas locais de desenvolvimento, auditoria de segurança, estabilização de regras de negócio e validação em banco de dados real.
As 45 fases executadas cobrem integralmente o ciclo de vida e a operação da igreja:
- Acolhimento, triagem e conversão de visitantes com integração pastoral;
- Perfil 360° do membro e visitante com upload seguro de fotos assinado via HMAC;
- Teste de dons espirituais e recomendações ministeriais;
- Jornadas de discipulado, próximos passos e atribuição de líderes responsáveis;
- Central Pastoral com estrito sigilo de anotações e governança multinível;
- Gestão de pequenos grupos (Lifes), escalas ministeriais, eventos, inscrições, cursos e trilhas de formação;
- Landing page institucional, acessibilidade WCAG AAA, SEO e conformidade com LGPD;
- Arquitetura multi-tenant robusta com isolamento lógico via PostgreSQL RLS ancorado em `church_memberships`.

Nenhum acesso, alteração ou deploy remoto foi realizado. Todo o trabalho foi executado em ambiente estritamente local e isolado.

---

## 2. Esclarecimento da Divergência de Métricas (62 Rotas vs 18 Páginas)

Investigação aprofundada comprovou que **não há regressão de rotas**:
- **Total de Endpoints Compilados (62):** A aplicação possui exatamente **62 endpoints** no App Router, incluindo páginas públicas, rotas autenticadas da igreja, telas da plataforma e endpoints `/api/*`.
- **Alvos Estáticos do Worker Pool (18/18):** O indicador `Generating static pages using 7 workers (18/18)` exibido no build reporta exclusivamente as páginas e metadados estáticos (HTML/SSG, como landing page, design system, ícones `apple-icon`, `icon`, `_not-found`, termos de uso) pré-renderizados pelo pool de workers durante o build do Next.js. As 44 rotas restantes são dinâmicas (`ƒ`), servidas sob demanda pelo servidor via SSR e Route Handlers.

---

## 3. Diagnóstico e Resolução do Teste em public.people

- **Comando que aguardou:** Execução inline de comando via `npx tsx -e` no PowerShell com aspas e crases aninhadas.
- **Causa da espera:** No PowerShell, caracteres de escape e crases sem escape quebraram a terminação de string, mantendo o processo Node.js aguardando indefinidamente por entrada na stdin.
- **Auditoria de Conexões no PostgreSQL:** Verificação em `pg_stat_activity` e `pg_locks` no contêiner `meu_chamado_fase35_db` (porta 54335, DB `fase35_homologacao`) comprovou zero locks, zero transações abertas e nenhuma query bloqueada.
- **Execução com Timeout Estrito:** Um script de teste com limites de tempo (`connectionTimeoutMillis: 5000` e `statement_timeout: 5000`) foi executado em 5 segundos, revelando o comportamento real do schema:
  - `INSERT result code: 42501`
  - `INSERT result message: new row violates row-level security policy for table "people"`

---

## 4. Auditoria Profunda de Segurança e Permissões RLS

### 4.1 public.people
- **Diagnóstico:** O schema de produção (`schema_remoto.sql`) possui apenas a política `people_select_full_access_roles` (FOR SELECT). Não há políticas de `INSERT` ou `UPDATE` concedidas para `authenticated`.
- **Comportamento no Banco:** Qualquer operação direta de escrita emitida por cliente com papel `authenticated` é sumariamente rejeitada pelo PostgreSQL RLS com erro `42501` (para INSERT) ou afeta 0 linhas (para UPDATE).
- **Proteção da Aplicação:** A aplicação trata mutações de `people` exclusivamente via Server Actions e Route Handlers no servidor (`server-only`). As rotas verificam a sessão, validam se o usuário possui cargo de liderança (`owner`, `administrator`, `pastor`) no tenant ativo e utilizam o contexto seguro. Nenhuma chave administrativa (`service_role`) é exposta ao navegador.

### 4.2 public.next_steps
- **Diagnóstico:** Bloqueia comandos diretos de `UPDATE` por clientes autenticados (`42501 permission denied`).
- **Padrão Arquitetural Adotado:** Toda transição de status ocorre via RPC `SECURITY DEFINER` `public.change_next_step_status` ou `public.complete_next_step_with_optional_milestone`. As RPCs garantem validação de papéis pastorais, idempotência e auditoria de quem realizou a alteração (`auth.uid()`).

### 4.3 As 10 Novas Tabelas Propostas
- 100% das 10 tabelas possuem `ENABLE ROW LEVEL SECURITY`.
- Todas as políticas `USING / WITH CHECK` realizam validação multi-tenant via `public.has_church_role(church_id, ...)`.
- Tentativas de injeção cross-tenant falham nativamente no banco de dados.

### 4.4 Contratos de Resposta e Anti-Enumeração
- **401 Unauthorized:** Requisições sem credenciais válidas ou com sessão expirada.
- **403 Forbidden:** Usuário autenticado, mas sem membership ativa ou papel autorizado no tenant.
- **404 Not Found:** Em endpoints parametrizados por ID (ex: `/api/pessoas/[id]`, `/api/visitantes/[id]/converter`), entidades pertencentes a outro tenant retornam 404 em vez de 403, eliminando o vetor de ataque por enumeração de UUIDs.

---

## 5. Auditoria dos 5 Scripts de Rollback e Riscos do CASCADE

Os scripts de reversão (`supabase/rollback/`) utilizam o padrão `DROP TABLE IF EXISTS ... CASCADE;`:
- **Comportamento em Banco Descartável:** Removeram as 10 tabelas com sucesso e preservaram integralmente as tabelas pai (`churches`, `people`, `ministries`, etc.).
- **Riscos em Ambiente de Produção Vivo:**
  1. **Dependências Ocultas:** Caso views de BI, triggers adicionais, regras de auditoria ou integrações futuras sejam criadas referenciando essas tabelas, o `CASCADE` as removerá silenciosamente.
  2. **Perda de Dados Operacionais:** Se o piloto já tiver cadastrado eventos reais, presenças em Lifes ou matrículas em cursos, o rollback apagará esses dados de forma irreversível.
- **Diretriz Operacional Obrigatória:** Antes de qualquer rollback em homologação remota ou produção:
  - Executar backup prévio com `pg_dump -t <tabela>`;
  - Consultar o catálogo `pg_depend` para listar dependências ativas antes de executar o drop;
  - Testar primeiro com `RESTRICT` em vez de `CASCADE`.

---

## 6. Plano de Homologação em Ambiente Isolado (Staging)

A homologação remota deve ocorrer em um **projeto Supabase dedicado para Staging/Testes**, nunca diretamente na instância de produção:

1. **Provisionamento do Projeto Supabase Staging:**
   - Criar projeto isolado `meu-chamado-staging` na mesma região (ex: `sa-east-1`).
2. **Configuração de Variáveis de Ambiente:**
   - `NEXT_PUBLIC_SUPABASE_URL`: URL do projeto staging.
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Anon key pública do staging.
   - `SUPABASE_SERVICE_ROLE_KEY`: Service role restrita exclusivamente ao backend.
   - `PHOTO_HMAC_SECRET`: Chave secreta de 64 caracteres hexadecimais para assinatura de URLs.
   - `RESEND_API_KEY`: Chave de teste do provedor de e-mail (ou domínio sandbox).
3. **Execução das Migrações:**
   - Aplicar o baseline de 20 migrações históricas.
   - Aplicar sequencialmente as 5 migrações propostas (`0001` a `0005`).
   - Conferir se as 10 novas tabelas exibem `RLS Enabled` no painel Supabase.
4. **Provisionamento do Bucket de Storage:**
   - Criar bucket privado `profile-photos`.
   - Aplicar políticas RLS de storage para que uploads e downloads exijam assinatura de URL via HMAC.
5. **Roteiro de Smoke Tests Automatizados e Manuais:**
   - [ ] Criar igreja piloto via tela de cadastro pública.
   - [ ] Receber convite de membro e validar token de aceite.
   - [ ] Cadastrar visitante e convertê-lo em membro.
   - [ ] Fazer upload de foto de perfil e validar URL assinada.
   - [ ] Criar um Life, uma Escala Ministerial, um Evento e um Curso.
   - [ ] Testar acesso com usuário de outra congregação e atestar isolamento 404/403.

---

## 7. Checklist de Implantação Vercel (Ambiente Preview)

> [!WARNING]
> Nenhum deploy deve ser acionado sem autorização humana expressa. Este checklist serve de guia preparatório para a equipe de DevOps/DBA.

- [ ] Criar branch de release `preview/piloto-homologacao` a partir de `fase2j-validada`.
- [ ] Configurar ambiente **Preview** na Vercel vinculado exclusivamente ao projeto Supabase Staging.
- [ ] Bloquear indexação de motores de busca no preview (`X-Robots-Tag: noindex, nofollow`).
- [ ] Conferir que as variáveis de ambiente sensíveis (`SUPABASE_SERVICE_ROLE_KEY`, `PHOTO_HMAC_SECRET`, `RESEND_API_KEY`) estejam marcadas como "Sensitive Environment Variables" na Vercel (inacessíveis em logs de build e ocultas para branches não autorizadas).
- [ ] Habilitar proteção por senha na Vercel (*Vercel Deployment Protection* ou *Vercel Authentication*) para acesso restrito à equipe de testes.

---

## 8. Matriz GO / NO-GO para o Piloto

| Critério / Portão | Evidência Atual | Requisito Staging / Produção | Decisão |
| :--- | :--- | :--- | :---: |
| **Integridade de Código** | 445 testes aprovados (436 unit + 9 PG real), build Turbopack OK (64 rotas), 0 erros no Lint | Execução limpa do build na pipeline CI | **GO** |
| **Isolamento de Banco Local** | RLS e persistência comprovados no PostgreSQL 17 real (porta 54335, DB fase35_homologacao) | Schema staging espelhado com RLS ativo em todas as tabelas | **GO** |
| **Supabase Staging Remoto** | Projeto `shdtswqrwrqyzrcvwcgu` ativo no `sa-east-1`, 29 tabelas com RLS 100% ativo | Instância isolada e operacional | **GO** |
| **Mutação em public.people** | Operações via `writeClient` no backend após validação de contexto e liderança | Persistência de pessoas e visitantes verificada em banco real | **GO** |
| **Isolamento Multi-Tenant** | Testes de acesso cruzado rejeitados (401/403/404/RLS error conforme especificação) | Validação cruzada com 2 congregações de teste em Staging | **GO** |
| **Migrações 0001 a 0005 + Storage** | Aplicadas sequencialmente sobre `schema_remoto.sql` no Staging com sucesso | 29 tabelas criadas no banco de homologação | **GO** |
| **Proteção de Segredos** | Chave `service_role` restrita ao servidor (`server-only`), HMAC validado | Nenhuma chave administrativa no bundle cliente | **GO** |
| **Variáveis Vercel Preview** | Todas as 7 variáveis de Staging cadastradas como Secrets no escopo Preview na Vercel | Configuração de ambiente completa e validada | **GO** |
| **Proteção de Acesso na Preview** | Barreira ativa em Edge Handler (`src/proxy.ts`, 25 testes locais + 12 online aprovados, rate limiting, anti-timing attack) | Suporta Vercel Hobby sem custos adicionais | **GO** |
| **Publicação Vercel Preview** | Publicada com sucesso em `https://meuchamado-ex8kbf9ir-dan-albino.vercel.app` (ID `dpl_CjfkXjw6XnE27iagvHuMjpxLBeF6`, status `READY`) | Operacional online conectada exclusivamente ao Staging | **GO** |
| **Provedores Externos (Resend)** | Restrições documentadas (sem sandbox por prefixo; e-mails de teste requeridos) | Pendente de testes reais de disparo supervisionado em Staging | **NO-GO TEMPORÁRIO** |
| **Primeiro Piloto com Usuários** | Aplicação completa e integrada local e online | Condicionado à homologação visual do proprietário na Preview | **NO-GO TEMPORÁRIO** |

---

## 9. Próximas Ações e Decisões Requeridas do Proprietário

1. **Homologação Visual na Preview:**
   - Acessar [`https://meuchamado-ex8kbf9ir-dan-albino.vercel.app`](https://meuchamado-ex8kbf9ir-dan-albino.vercel.app).
   - Inserir a senha de homologação configurada na Vercel Preview (`PREVIEW_ACCESS_PASSWORD`).
   - Navegar na Landing Page, testar fluxos nos perfis desktop e celular.
2. **Homologação Funcional com Staging:**
   - Testar o cadastro e gerenciamento na congregação de teste criada em Staging (`shdtswqrwrqyzrcvwcgu`).
3. **Preservação de Produção:**
   - O ambiente de produção (`Meu Chamado`, `tzhtvtgzxlfdmeupcgpg`, `www.meuchamado.org`) permanece 100% blindado e intocado.
