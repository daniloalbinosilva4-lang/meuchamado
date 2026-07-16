# Fase 2C — Integração da Sessão Pública Segura

## Objetivo

Usar no aplicativo a infraestrutura de sessão pública validada na Fase 2B, substituindo gradualmente a dependência de token público persistente e garantindo recuperação segura do resultado.

## Pré-condições

- Commits da Fase 2B confirmados.
- 60/60 testes pré-cutover mantidos, além de 35/35 pós-cutover e 8/8 de rollback.
- `PUBLIC_RESULT_SESSION_ENABLED=false`.
- Working tree conhecida e alterações preservadas.
- Nenhum ambiente remoto acessado sem aprovação.

## Estado comprovado em 16 de julho de 2026

Concluído localmente:

- `/api/public-test/start` emite e vincula a sessão segura quando a flag está ligada.
- `/api/public-test/finish` exige o vínculo sessão–tentativa no caminho seguro.
- `GET /api/public-test/result` implementa leitura remota autorizada.
- Migração de cutover e rollback de emergência foram preparados e testados.
- Grants pré-cutover, pós-cutover e após rollback foram validados.
- Expiração, revogação, isolamento e concorrência foram validados no PostgreSQL local.
- `/resultado` implementa leitura remota preferencial com fallback local validado.
- O retry de sincronização `pending` é controlado, reutiliza o endpoint idempotente e não ocorre após `401`.
- A confirmação remota remove do navegador token legado, IDs, PII e respostas, preservando somente cache sanitizado do relatório.
- O fluxo legado permanece disponível quando a feature flag está falsa.
- 10/10 testes de cliente, 60/60 testes pré-cutover, 35/35 pós-cutover e 8/8 de rollback passaram localmente.
- TypeScript, lint e build passaram após a integração e a revisão documental.

Ainda pendente:

- concluir monitoramento anônimo e rate limiting;
- validar implantação em ambiente controlado, sem aplicar cutover antes da ativação segura.

A implementação local e reversível da integração está concluída. Ativação, monitoramento e cutover remoto continuam fora deste ciclo e dependem de aprovação explícita.

## Escopo

1. Alterar `/start` para emitir sessão e vincular a tentativa.
2. Alterar `/finish` para exigir vínculo sessão–tentativa e associar o resultado.
3. Usar `GET /api/public-test/result`.
4. Implementar dual-read: remoto preferencial e cache local como fallback controlado.
5. Implementar retry para sincronização `pending`.
6. Remover token e PII desnecessários do navegador após sincronização.
7. Manter implantação por feature flag.
8. Aplicar, somente após aprovação e validação remota do fluxo seguro, o cutover já preparado dos RPCs legados e a revogação de `anon` e `authenticated`.
9. Monitorar somente métricas anônimas.

## Fora do escopo sem aprovação

- Aplicar migração remota.
- Ativar a feature flag.
- Revogar privilégios em produção.
- Publicar na Vercel.
- Fazer backfill de resultados antigos.
- Apagar dados ou estruturas legadas.

## Testes mínimos

- Cookie ausente, inválido, expirado e revogado.
- Sessão não acessa tentativa ou resultado de outra sessão.
- Repetição e concorrência seguras.
- Replay e manipulação rejeitados.
- Resultado excluído deixa de ser retornado.
- Respostas com `no-store`.
- Ausência de token em URL, HTML, JSON e logs.
- Fallback local não amplia autorização.
- Retry não duplica resultado ou evento.
- Feature flag falsa preserva fluxo atual.
- TypeScript, lint, testes e build.

## Rollback

- Manter feature flag falsa ou retorná-la a falso.
- Expirar cookie quando necessário.
- Manter tabelas aditivas sem excluir dados.
- Não reverter nem excluir resultados válidos.
- Remover estruturas novas somente após confirmar ausência de sessões ativas e mediante nova decisão.

## Critério de conclusão

- Implementação integrada e testada localmente.
- Nenhum segredo ou PII indevida no cliente.
- Plano de cutover e rollback revisado.
- Documentação atualizada.
- Relatório entregue.
- Ações remotas separadas e aguardando aprovação explícita.

## Resultado local de 16 de julho de 2026

- Integração cliente concluída sem ativar `PUBLIC_RESULT_SESSION_ENABLED`.
- Nenhum ambiente remoto, deploy, push, backfill ou alteração de dados foi realizado.
- O cookie continua `HttpOnly`; nenhuma credencial de sessão foi adicionada a URL ou JSON.
- A limpeza do navegador só ocorre após um resultado remoto válido e autorizado.
- O cache local inválido é ignorado e o fallback não concede acesso remoto.
- O plano de rollback permanece desligar/manter falsa a feature flag, sem excluir resultados válidos.
