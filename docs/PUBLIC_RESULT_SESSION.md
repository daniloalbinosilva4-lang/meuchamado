# Sessão pública segura de resultados

## Estado da implementação

A Fase 2A prepara, de forma aditiva, a infraestrutura para vincular um
navegador a tentativas específicas do Teste de Dons. Ela permanece desligada
por padrão por meio de `PUBLIC_RESULT_SESSION_ENABLED=false`.

Esta fase não altera a página `/resultado`, não migra resultados antigos, não
altera as políticas RLS das tabelas públicas existentes e não revoga os RPCs
legados usados pelo fluxo público atual.

## Arquitetura

O navegador recebe um token opaco aleatório de 32 bytes no cookie HttpOnly
`mc_result_session`. O token bruto não é enviado em URL, não vai para
`localStorage`, não é registrado em logs e não é persistido no banco. O
servidor calcula HMAC-SHA-256 com um pepper exclusivo do servidor e envia ao
Supabase somente o digest de 32 bytes.

O schema `private` contém:

- `private.public_result_sessions`: digest, estado, atividade e expirações da
  sessão;
- `private.public_result_session_assessments`: vínculo exclusivo entre a
  sessão, uma tentativa (`participant_id`) e, depois da conclusão, seu
  resultado (`result_id`).

As duas tabelas têm RLS habilitado e forçado, não possuem políticas públicas e
não concedem acesso a `PUBLIC`, `anon` ou `authenticated`. A aplicação acessa
os dados apenas por RPCs `SECURITY DEFINER`, com `search_path` vazio, usando o
cliente server-only com papel `service_role`.

O schema, as tabelas e todas as funções desta fase possuem owner `postgres`
definido explicitamente. A migração aborta antes de criar os objetos se esse
papel não existir ou se `rolbypassrls` não estiver habilitado. O `BYPASSRLS` é
necessário porque `FORCE ROW LEVEL SECURITY` também submete o owner da tabela
ao RLS; sem um owner confiável com bypass, as funções `SECURITY DEFINER` não
conseguiriam operar nas tabelas privadas sem policies.

Uma trigger privada valida todo insert ou update de `participant_id` e
`result_id`, inclusive escritas privilegiadas. Quando existe `result_id`, ele
deve apontar para uma linha de `public.results` com o mesmo `participant_id`.
O wrapper de conclusão repete essa validação antes de gravar o vínculo.

## Modelo de ameaça

O desenho protege principalmente contra:

- enumeração de UUIDs de participantes e resultados;
- acesso horizontal a um resultado pertencente a outra sessão;
- leitura do segredo por JavaScript injetado, por meio de `HttpOnly`;
- vazamento de credenciais em histórico, referer e logs de URL;
- recuperação por identificadores pessoais como e-mail, telefone ou nome;
- exposição direta das tabelas de sessão pela API pública do Supabase;
- comprometimento do banco isoladamente, pois somente o digest é persistido.

O cookie continua sendo uma credencial bearer. Roubo do navegador, malware,
extensões privilegiadas, comprometimento do servidor ou vazamento do pepper
continuam sendo riscos. `SameSite=Lax`, HTTPS em produção, expiração, revogação,
limitação de taxa e proteção operacional das chaves reduzem esses riscos.

## Variáveis de ambiente

```dotenv
PUBLIC_RESULT_SESSION_ENABLED=false
PUBLIC_RESULT_SESSION_PEPPER=
```

O pepper deve ser um segredo aleatório e estável com pelo menos 32 bytes,
disponível somente no servidor. A ativação exige também as variáveis já usadas
pelo cliente administrativo do Supabase. Valores reais nunca devem ser
commitados, exibidos no cliente ou registrados em logs.

Trocar o pepper invalida todos os cookies existentes. Uma rotação controlada
deve ser tratada como revogação global ou suportar temporariamente duas versões
de pepper em uma fase futura.

## Cookie e expiração

O cookie usa:

- nome `mc_result_session`;
- `HttpOnly=true`;
- `SameSite=Lax`;
- `Path=/`;
- `Secure=true` em produção e `false` apenas em desenvolvimento;
- duração absoluta inicial de 90 dias.

No banco, a inatividade expira em 30 dias e é renovada a cada uso válido, sem
ultrapassar a expiração absoluta de 90 dias. Uma constraint e o RPC de criação
também rejeitam qualquer expiração absoluta superior a 90 dias. Sessões
revogadas, expiradas por
inatividade ou vencidas de forma absoluta recebem a mesma falha genérica de
autorização. O estado `expired` permite que um trabalho de manutenção futuro
materialize a expiração; a autorização não depende desse trabalho e sempre
verifica os timestamps.

## Fluxos

### Start

Com a flag desligada, `POST /api/public-test/start` continua chamando
`start_spiritual_gifts_assessment` com o cliente público atual.

Com a flag ligada, o servidor valida o cookie existente ou cria uma credencial
nova, chama `ensure_public_result_session` e depois
`start_spiritual_gifts_assessment_with_session`. O wrapper chama a lógica
legada e vincula atomicamente o `participant_id` retornado à sessão. A resposta
permanece compatível com o cliente atual.

### Finish

Com a flag desligada, `POST /api/public-test/finish` continua chamando
`complete_spiritual_gifts_assessment`.

Com a flag ligada, o cookie é obrigatório. O wrapper
`complete_spiritual_gifts_assessment_with_session` verifica se a tentativa
pertence à sessão antes de chamar a lógica legada e vincula atomicamente o
resultado retornado. Uma sessão não pode concluir a tentativa de outra.
Antes de vincular, o wrapper confirma que o resultado pertence ao participante
da tentativa. Se a mesma tentativa já estiver corretamente concluída, a
operação retorna o vínculo existente sem chamar novamente o RPC legado.

### Result

`GET /api/public-test/result` não aceita parâmetros de autorização na URL.
Com a flag desligada, retorna `503` sem consultar o banco. Com a flag ligada,
autentica somente pelo cookie e chama
`get_latest_public_spiritual_gifts_result`.

A resposta de sucesso contém exclusivamente:

```json
{
  "scores": {},
  "topGifts": [],
  "completedAt": "timestamp"
}
```

Ela nunca inclui respostas individuais, IDs, dados pessoais, igreja, dados de
jornada ou tokens. As respostas usam `Cache-Control: no-store` e
`Vary: Cookie`. Sessão ausente, malformada, desconhecida, expirada ou revogada
produz a mesma resposta de autorização.

As três rotas da sessão pública aplicam esses dois cabeçalhos a todas as
respostas, inclusive erros e ao fluxo legado com a flag desligada. Antes de
persistir e novamente antes de devolver um resultado, `scores` e `topGifts`
são validados contra os 18 identificadores canônicos de `GIFTS`: não são
aceitas chaves extras, ausentes, duplicadas ou strings arbitrárias.

## RPCs da Fase 2A

- `ensure_public_result_session(bytea, timestamptz, timestamptz)` cria ou toca
  uma sessão válida e retorna somente `session_id`;
- `start_spiritual_gifts_assessment_with_session(...)` retorna
  `participant_id`, `person_id`, `access_token`, `reused_existing_person` e
  `identity_review_required`, mantendo o contrato atual de início;
- `complete_spiritual_gifts_assessment_with_session(...)` retorna somente
  `result_id` e `person_id`, mantendo o contrato atual de conclusão;
- `get_latest_public_spiritual_gifts_result(bytea)` retorna somente `scores`,
  `top_gifts` e `completed_at`;
- `revoke_public_result_session(bytea)` revoga a sessão e seus vínculos.

Todos revogam `EXECUTE` de `PUBLIC`, `anon` e `authenticated` e concedem
execução apenas a `service_role`.

A consulta do resultado mais recente usa, em ordem, `completed_at DESC`,
`started_at DESC` e `result_id DESC`. O terceiro critério torna a escolha
determinística sem expor o identificador na resposta, e o índice parcial da
tabela privada segue a mesma ordenação.

## Por que `person_id` não autoriza acesso

`person_id`, `participant_id`, `result_id`, e-mail e telefone são
identificadores, não segredos. Eles podem aparecer em telas administrativas,
logs, integrações, exports ou vazamentos. Autorizar por qualquer um deles
permitiria enumeração e acesso horizontal. O vínculo de autorização é criado
somente no momento em que a tentativa nasce dentro de uma sessão que comprovou
posse do token opaco.

Não há backfill por pessoa ou resultado. Resultados anteriores à ativação
continuam acessíveis apenas pelo fluxo já existente até que uma estratégia de
recuperação autenticada seja definida.

## Revogação

O RPC `revoke_public_result_session` muda a sessão para `revoked`, grava
`revoked_at` e revoga os vínculos associados. Uma rota de logout/revogação não
é exposta nesta fase. Quando for adicionada, deverá chamar o RPC pelo servidor
e apagar o cookie, sem aceitar digest ou IDs na URL.

## Rollout em duas migrações

### Migração 1 — Fase 2A aditiva

1. Revisar e aplicar `202607150001_public_result_sessions.sql` em homologação.
2. Confirmar owner `postgres`, `rolbypassrls`, tabelas, trigger, constraints,
   RLS forçado, ausência de políticas e grants.
3. Confirmar que somente `service_role` executa os cinco RPCs novos.
4. Configurar um pepper forte e estável nos ambientes, mantendo a flag falsa.
5. Publicar o código com a flag falsa e validar que o fluxo legado não mudou.
6. Em homologação, ativar a flag e testar start, finish, result, expiração,
   revogação, concorrência e tentativas de acesso horizontal.
7. Somente após os testes, ativar gradualmente em produção.

### Migração 2 — endurecimento posterior

Depois que métricas e rollback confirmarem que todos os clientes usam o novo
fluxo, uma migração separada deverá revogar `EXECUTE` de `anon` nos RPCs
legados. Ela não faz parte da Fase 2A. Separar as migrações mantém rollback
simples e evita interromper o teste público antes de o código novo estar
implantado e configurado.

## Rollback

O rollback operacional imediato é definir
`PUBLIC_RESULT_SESSION_ENABLED=false` e republicar. Isso restaura os caminhos
legados de start e finish e faz o endpoint de leitura parar antes de consultar
o banco. Não é necessário apagar sessões ou resultados.

Enquanto não houver dependências posteriores, um rollback estrutural pode ser
feito por uma migração nova e explicitamente revisada que remova apenas os
cinco RPCs novos e as duas tabelas privadas. A migração de criação não contém
SQL destrutivo e não deve ser editada depois de aplicada.

## Operação, privacidade e pendências

- Aplicar rate limiting por IP e sinais de abuso nas três rotas antes da
  ativação pública; a Fase 2A não adiciona um armazenamento de contadores.
- Não registrar corpos de start/finish, cookies, tokens, digests, respostas ou
  dados pessoais. Os logs implementados são mensagens operacionais genéricas.
- Manter respostas religiosas como dado pessoal sensível: acesso mínimo,
  retenção definida, auditoria administrativa e exclusão conforme LGPD.
- Definir tarefa de limpeza para sessões expiradas e política de retenção dos
  vínculos; a validade já é aplicada mesmo sem essa tarefa.
- Executar em homologação os testes integrados de conversão `bytea`,
  concorrência, idempotência, trigger, expiração e privilégios antes de ativar
  a flag.
- A página `/resultado` já consulta o endpoint remoto como fonte preferencial.
  O `localStorage` é um cache ou fallback validado, e token legado, IDs, PII e
  respostas são removidos somente após confirmação remota autorizada.
- Os tokens legados continuam em texto puro e os RPCs antigos continuam
  executáveis por `anon` para preservar compatibilidade. Esse risco é aceito
  temporariamente e deve ser removido na segunda migração após o rollout.
