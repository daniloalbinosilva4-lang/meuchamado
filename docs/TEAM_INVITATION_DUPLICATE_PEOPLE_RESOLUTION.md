# Proposta administrativa — pessoas duplicadas no convite de equipe

## Status

Proposta separada, não implementada e não autorizada para execução remota.
Não faz parte da migração nem do cutover automático do Ciclo 2.3.

## Problema

Mais de uma pessoa da mesma igreja pode possuir o mesmo e-mail normalizado.
Isso pode representar duplicidade, e-mail compartilhado ou registros distintos
legítimos. O fluxo de convite não possui informação suficiente para decidir e,
por isso, falha de forma fechada sem selecionar ou alterar qualquer candidata.

## Princípios

- nunca deduplicar automaticamente;
- nunca usar apenas e-mail para declarar que duas pessoas são a mesma;
- limitar análise e ação ao `church_id` autorizado;
- exigir papel administrativo apropriado e confirmação explícita;
- minimizar PII na listagem e impedir exportação indiscriminada;
- preservar histórico, jornadas, resultados, vínculos e auditorias;
- registrar autor, finalidade, decisão e momento sem guardar tokens;
- disponibilizar rollback ou correção auditável para cada alteração.

## Fluxo administrativo proposto

1. Detectar grupos ambíguos por igreja e e-mail normalizado, retornando apenas
   contagens no diagnóstico geral.
2. Um administrador autorizado abre um único grupo dentro da igreja atual.
3. A interface apresenta somente os campos mínimos necessários para distinguir
   os registros e informa vínculos que impedem fusão automática.
4. O administrador escolhe uma das ações:
   - confirmar que são pessoas diferentes e manter a ambiguidade sinalizada;
   - corrigir o e-mail de um registro mediante evidência;
   - escolher um registro canônico e solicitar uma fusão controlada;
   - cancelar sem alteração.
5. Uma fusão, se futuramente aprovada, deve primeiro transferir referências em
   transação, preservar um mapa do identificador anterior e arquivar — não
   excluir silenciosamente — o registro substituído.
6. Após a resolução, o convite deve ser emitido novamente; nenhum convite
   bloqueado é aceito retroativamente.

## Pré-condições para implementação futura

- inventário completo das FKs e dados sensíveis ligados a `people`;
- definição de papéis autorizados e dupla confirmação para fusão;
- política LGPD de retenção, correção e contestação;
- migração e rollback próprios, separados do Ciclo 2.3;
- testes de isolamento entre igrejas, concorrência e recuperação de falha;
- aprovação explícita de produto, segurança e operação.

## Fora do escopo atual

- alterar os registros identificados no ambiente remoto;
- escolher automaticamente uma pessoa canônica;
- excluir pessoas;
- fazer backfill de e-mails;
- ampliar o cutover de convites para um módulo de deduplicação.
