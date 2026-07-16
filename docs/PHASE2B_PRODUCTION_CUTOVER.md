# Cutover seguro do resultado do Teste de Dons

## 1. Objetivo

Este roteiro troca o acesso legado ao Teste de Dons pela sessão pública
segura. Depois do cutover, visitantes não poderão chamar diretamente as
funções legadas do banco. O site continuará usando essas funções apenas por
meio das APIs server-side do Meu Chamado.

Este documento prepara uma implantação controlada. Ele não autoriza executar
migrações, alterar variáveis ou publicar o sistema sem uma janela aprovada.

## 2. Pré-requisitos

Antes de começar, confirme:

- ponto de recuperação Git disponível;
- backup recente e restaurável do banco;
- acesso administrativo separado ao Supabase e à Vercel;
- responsável técnico acompanhando toda a janela;
- código compatível com os fluxos antigo e seguro já validado;
- migrações `202607150000`, `202607150001` e `202607150002` revisadas;
- rollback `202607150002_public_result_session_cutover_rollback.sql`
  disponível fora da pasta de migrações;
- plano de monitoramento e canal para registrar incidentes.

Não prossiga se qualquer item estiver ausente.

## 3. Backup recomendado

Faça um backup completo antes de aplicar qualquer migração. Confirme que o
arquivo pode ser localizado e que existe um procedimento de restauração.
Registre horário, responsável e identificação do backup sem copiar
credenciais para documentos, tickets ou mensagens.

O cutover altera permissões, não dados. Mesmo assim, o backup protege contra
problemas externos ou uma sequência de implantação incorreta.

## 4. Variáveis necessárias

Documente e configure somente pelos painéis protegidos. Nunca coloque valores
reais neste arquivo ou no Git.

Variáveis públicas:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Variáveis exclusivamente server-side:

- `SUPABASE_SECRET_KEY` ou, durante a transição,
  `SUPABASE_SERVICE_ROLE_KEY`
- `PUBLIC_TEST_CHURCH_ID`
- `PUBLIC_RESULT_SESSION_PEPPER`
- `PUBLIC_RESULT_SESSION_ENABLED`

O pepper deve ter pelo menos 32 bytes de entropia adequada. A chave
administrativa, o pepper e qualquer credencial equivalente nunca podem usar
o prefixo `NEXT_PUBLIC_`.

Na Vercel, configure produção, preview e desenvolvimento separadamente. Não
copie automaticamente valores de produção para preview ou desenvolvimento.
A feature flag deve começar desligada em cada ambiente.

## 5. Ordem exata da implantação

1. Confirme o ponto de recuperação Git aprovado.
2. Confirme o backup do banco e o procedimento de restauração.
3. Implante o código compatível com os fluxos antigo e seguro.
4. Aplique, nessa ordem, as migrações `202607150000` e `202607150001`.
5. Mantenha `PUBLIC_RESULT_SESSION_ENABLED` desligada.
6. Valide o fluxo antigo: cadastro, início, conclusão e resultado.
7. Configure o pepper e as variáveis server-side no ambiente correto.
8. Ative `PUBLIC_RESULT_SESSION_ENABLED` somente após a validação anterior.
9. Valide novamente cadastro, teste, conclusão, atualização e consulta do
   resultado.
10. Monitore erros de API, banco e aplicação durante a janela definida.
11. Somente com o fluxo seguro estável, aplique
    `202607150002_public_result_session_cutover.sql`.
12. Confirme que chamadas diretas anônimas e autenticadas aos RPCs legados
    foram bloqueadas.
13. Confirme que as APIs e o fluxo seguro continuam funcionando.
14. Mantenha o rollback disponível durante toda a observação.
15. Não remova imediatamente o código antigo; faça isso em uma fase posterior
    e separada.

Nunca aplique `202607150002` antes de ativar e validar o fluxo seguro. Com a
flag desligada, as APIs atuais ainda usam os RPCs legados com o papel público
e seriam bloqueadas pelo cutover.

## 6. Validações após cada etapa

Após implantar o código:

- o site abre normalmente;
- a flag continua desligada;
- o fluxo antigo conclui e sincroniza um resultado;
- não há aumento anormal de erros.

Após as migrações `202607150000` e `202607150001`:

- as funções legadas continuam disponíveis no estado pré-cutover;
- as tabelas privadas existem com RLS forçada;
- os wrappers seguros são executáveis apenas pelo papel administrativo;
- nenhum dado existente foi removido.

Após ativar a flag:

- o navegador recebe o cookie `HttpOnly` da sessão;
- cadastro e teste funcionam sem token de sessão na URL ou no JSON;
- conclusão e leitura do resultado funcionam após atualizar a página;
- outro navegador não consegue consultar o resultado sem autorização;
- expiração e revogação retornam mensagens genéricas.

Após a migração `202607150002`:

- `anon` e `authenticated` não executam os dois RPCs legados;
- `PUBLIC` não possui `EXECUTE` sobre eles;
- `service_role` continua autorizado;
- ensure, start seguro, finish seguro e leitura segura continuam operacionais.

## 7. Critérios para continuar

Continue para a etapa seguinte somente quando:

- a etapa atual terminou sem erro;
- as validações funcionais passaram;
- não houve exposição de segredo ou dado pessoal;
- os logs não mostram aumento relevante de falhas;
- o responsável técnico registrou a confirmação.

## 8. Critérios para interromper

Interrompa imediatamente se ocorrer:

- falha de migração;
- resultado não sincronizado;
- cookie seguro ausente quando a flag estiver ligada;
- erro de autorização no fluxo seguro;
- chamadas anônimas diretas ainda permitidas após o cutover;
- segredo exposto em navegador, URL, resposta, log ou repositório;
- diferença inesperada na quantidade de participantes, pessoas ou resultados;
- indisponibilidade sem causa conhecida.

Não tente corrigir diretamente em produção sem diagnóstico e revisão.

## 9. Rollback

Se o problema ocorrer antes do cutover, desligue
`PUBLIC_RESULT_SESSION_ENABLED` e publique novamente o código compatível. O
fluxo legado permanecerá disponível.

Se o problema ocorrer depois do cutover:

1. registre o incidente e confirme que o fluxo seguro está indisponível;
2. execute somente o arquivo
   `supabase/rollback/202607150002_public_result_session_cutover_rollback.sql`;
3. desligue a feature flag;
4. valide o fluxo legado;
5. monitore erros e registre o período em que o acesso legado ficou reaberto.

O rollback restaura temporariamente `EXECUTE` para `anon` e `authenticated`.
Isso reabre a superfície legada e deve ser usado apenas em emergência. Ele
não altera funções, tabelas ou dados.

## 10. Verificação final

Ao concluir a janela, registre:

- versão Git implantada;
- migrações aplicadas;
- estado final da feature flag;
- resultados dos testes de cadastro, teste, conclusão e resultado;
- grants finais dos RPCs legados;
- período de monitoramento;
- incidentes ou rollback executado;
- responsáveis pela confirmação.

## 11. Responsabilidades do Supabase

No Supabase, o responsável deve:

- confirmar e proteger o backup;
- aplicar migrações na ordem aprovada;
- verificar owners, grants, RLS e `BYPASSRLS`;
- confirmar que `service_role` permanece somente no servidor;
- monitorar erros do banco;
- executar o rollback somente mediante decisão registrada.

## 12. Responsabilidades da Vercel

Na Vercel, o responsável deve:

- configurar variáveis no ambiente correto;
- manter segredos fora do cliente e dos logs;
- implantar primeiro o código compatível com ambos os fluxos;
- ativar a flag somente após as validações do banco;
- monitorar funções server-side e respostas das APIs;
- conseguir republicar rapidamente a versão aprovada.

## 13. Riscos

- Aplicar o cutover com a flag desligada interrompe início e conclusão do
  fluxo legado.
- Um pepper ausente ou curto impede a criação da sessão segura.
- Expor a chave administrativa permite acesso privilegiado ao banco.
- Reabrir o fluxo legado por rollback aumenta temporariamente a superfície de
  ataque.
- Remover cedo demais o código legado elimina a opção de rollback simples.
- Diferenças entre preview e produção podem esconder falhas de configuração.
- Falta de monitoramento pode atrasar a identificação de resultados não
  sincronizados.

O cutover deve ocorrer somente em janela controlada, com backup confirmado,
responsáveis presentes e rollback imediatamente disponível.
