# Arquitetura

## Stack atual

- Next.js 16.2.10 com App Router.
- React 19.2.4 e TypeScript 5.
- Tailwind CSS v4.
- Recharts 3.9.
- Supabase: PostgreSQL, Auth e serviços associados.
- Vercel para publicação.

As versões completas e seus intervalos estão em `package.json` e `package-lock.json`.

## Princípios

- Monólito modular no MVP.
- PostgreSQL padrão e portável.
- Multi-tenant por igreja com RLS.
- Componentes e regras reutilizáveis.
- APIs server-side para ações privilegiadas.
- Cliente nunca recebe segredos ou autoridade indevida.
- Migrações versionadas e reproduzíveis.
- Feature flags para cutovers relevantes.
- Observabilidade sem exposição de PII ou tokens.

## Domínios funcionais

- Pessoas.
- Desenvolvimento.
- Relacionamentos.
- Missão.
- Cuidado.
- Administração.
- Inteligência.

## Centro arquitetural

Pessoa → eventos da jornada → estado derivado → próximo passo → ação acompanhada.

## Ambientes

- Local: desenvolvimento e testes com Supabase local.
- Homologação: validação controlada antes de produção.
- Produção: Vercel e Supabase remotos, com aprovação explícita.

## Sessão pública do Teste de Dons — estado implementado

- `POST /api/public-test/start` e `POST /api/public-test/finish` possuem dois caminhos selecionados por `PUBLIC_RESULT_SESSION_ENABLED`.
- Com a flag desligada, as rotas server-side usam o cliente SSR público para chamar os RPCs legados.
- Com a flag ligada, usam um cliente administrativo marcado como `server-only` para chamar os wrappers de sessão segura.
- `GET /api/public-test/result` implementa a leitura remota autorizada pelo cookie da sessão, e a página `/resultado` o consulta antes de considerar o cache local validado.
- Sincronizações locais `pending` reutilizam o endpoint idempotente de conclusão; uma resposta `401` bloqueia retry para preservar expiração e revogação.
- Após confirmação remota, o navegador mantém somente o cache sanitizado do relatório e remove token legado, IDs, PII e respostas.
- O token bruto da sessão fica em cookie `HttpOnly`; o banco recebe somente o digest HMAC calculado no servidor.
- A migração de cutover e o rollback estão versionados, mas não foram aplicados em ambiente remoto.

## Regras

- Não acessar Supabase remoto durante testes locais sem autorização.
- Não usar dados reais em ambiente local.
- Não acoplar módulos futuros prematuramente.
- Manter caminhos de rollback.
