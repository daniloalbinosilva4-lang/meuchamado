# Segurança e Privacidade

## Princípios

- Negar por padrão.
- Menor privilégio.
- Isolamento por igreja.
- Defesa em profundidade.
- PII mínima no navegador, logs e respostas.
- Segredos somente no servidor e no gerenciador apropriado.
- Segurança comprovada por testes, não apenas intenção.

## Supabase

- RLS obrigatório nas tabelas expostas.
- `FORCE RLS` quando necessário e validado.
- RPCs privilegiados com `SECURITY DEFINER`, `search_path` seguro, owner confiável e grants mínimos.
- Revogar `anon` e `authenticated` quando a operação deva ocorrer somente via servidor.
- Verificar coerência entre pessoa, participante, resultado, sessão e igreja.

## Sessão pública do Teste de Dons

- O token bruto da sessão segura usa cookie `HttpOnly`, `SameSite=Lax`, expiração absoluta e `Secure` em produção.
- O token bruto da sessão segura não é enviado em URL, HTML ou JSON; somente seu digest HMAC de 32 bytes é persistido no banco.
- O pepper é exclusivamente server-side e o código exige no mínimo 32 bytes.
- Sessão vinculada à tentativa e ao resultado correto.
- Proteção contra replay, enumeração e manipulação.
- Resultado remoto com cache local somente como fallback controlado.
- Cabeçalhos `no-store` em respostas privadas.

## Limitações atuais comprovadas

- O `assessmentToken` legado é diferente do token bruto da sessão segura e ainda é retornado em JSON, enviado ao endpoint de conclusão e armazenado no `localStorage` durante o teste ou enquanto uma sincronização precisar de retry.
- Participante, IDs e respostas permanecem temporariamente no `localStorage` durante o teste ou sincronização pendente. Uma confirmação remota válida substitui o resultado por cache sanitizado e remove esses dados.
- Com a feature flag falsa, o fluxo legado continua dependendo do token e do cache locais para preservar rollback.
- O fallback local permite consultar neste navegador um relatório já calculado, mas não concede autorização remota e nunca é enviado como credencial de leitura.
- A migração de cutover bloqueia chamadas legadas diretas de `anon`, `authenticated` e `PUBLIC`, mas está apenas preparada e testada localmente. Com a feature flag desligada, o fluxo legado continua sendo o caminho ativo previsto.
- Rate limiting distribuído, métricas anônimas e a política operacional de retenção ainda precisam ser definidos antes do piloto. Um contador somente em memória não é considerado proteção suficiente para execução serverless.

## Categorias sensíveis

- Dados pastorais e pedidos de oração.
- Saúde emocional e física.
- Crianças e responsáveis.
- Financeiro e contribuições.
- Autenticação e tokens.

Cada categoria exige finalidade, acesso limitado, retenção e auditoria.

## LGPD

- Finalidade e base legal documentadas.
- Coleta mínima.
- Transparência e consentimento quando aplicável.
- Direitos de acesso, correção, portabilidade e exclusão conforme aplicável.
- Plano de incidentes.
- Contratos e operadores avaliados antes de integrações.

## Ações proibidas sem aprovação

- Usar dados reais em testes.
- Copiar banco de produção para ambiente pessoal.
- Expor service role ou segredos.
- Executar migração remota.
- Desligar RLS para contornar erro.
- Registrar tokens ou conteúdo pastoral em logs.
