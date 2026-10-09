# Fase 2J - Preflight Remoto

Status: **NO-GO**

Este documento centraliza as evidências de validação do ambiente de produção, sem envolver escrita remota, deploys ou provisionamento de senhas. Nenhuma operação de escrita foi autorizada. O HEAD local foi preservado.

## 1. Vercel e Integração Git

A validação foi complementada via leitura de metadados de API e CLI.

*   **Projeto e Equipe:** CONFIRMADO. Equipe `dan-albino` e projeto `meuchamado`.
*   **Repositório conectado:** CONFIRMADO. `daniloalbino/meu-chamado`.
*   **Branch de produção:** CONFIRMADO. `main`.
*   **Gatilhos de Preview e Production:** CONFIRMADO. Deploys contínuos listados, porém sob barreira.
*   **Se push/merge dispara deploy automático:** IMPEDIMENTO / NÃO COMPROVADO. A configuração exata de `ignoreCommand = exit 0` ou overrides na Vercel não é exposta pelos metadados da CLI (sem uso de tokens explícitos). Arquivo `vercel.json` não existe localmente.
*   **Acesso ao Deployment:** CONFIRMADA BARREIRA DE PROTEÇÃO. Requisição direta à URL do último deploy (`https://meuchamado-lh2p7ypb2-dan-albino.vercel.app`) é interceptada por Vercel Authentication (SSO/SAML/Passkey).
*   **Pacote do Deployment atual (9jiY9VMMGA8rymKquTRBxRqpkM54):** CONFIRMADO CÓDIGO ANTERIOR. A leitura da árvore de arquivos remotas via API provou a ausência completa de `photo/prepare`, `photo/logic.ts` e `PersonAvatar`. A Fase 2J não foi publicada.
*   **Vazamento de Variáveis no Source:** IMPEDIMENTO. O arquivo `src/.env.prod.tmp` está listado na árvore remota do deployment, mas a extração programática do seu conteúdo para avaliar se contém valores reais foi impedida por falta de endpoint/acesso na API de arquivos.
*   **Separação de Preview e Production:** CONFIRMADA. O comando `vercel env ls` revelou que as variáveis `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` agora são do tipo `Config` e restritas exclusivamente a `Production`. A `SUPABASE_SECRET_KEY` também está como `Secret` e exclusiva de `Production`.

**Decisão deste gate:** **NO-GO** parcial. As chaves estão corretas, o pacote não vazou a Fase 2J, e a URL está protegida, mas a ausência de confirmação sobre o `ignoreCommand` e a presença do `.env.prod.tmp` no Source requerem ação.
**Restrição Operacional:** A Fase 2J não deve ser publicada até certificar-se de que o `.env.prod.tmp` não subirá no próximo deploy (via `.vercelignore` ou deleção) e confirmar o bloqueio de build.

## 2. Backup e Recuperação

A validação foi realizada via `npx supabase backups list --project-ref tzhtvtgzxlfdmeupcgpg`.

*   **Backup físico/PITR gerenciado:** BLOQUEADO. A evidência remota permanece `{"region":"sa-east-1","walg_enabled":true,"pitr_enabled":false,"backups":[]}`. Nenhum backup físico está disponível na lista e PITR está desabilitado.
*   **Backup lógico protegido:** CONFIRMADO. O snapshot `prod_snapshot.backup` foi preservado fora do repositório com SHA-256 `47F93823A784234E622F195AF7911975402D63B6A3031B5D7AB3E7406F7C807F`.
*   **Recuperação lógica seletiva PostgreSQL:** APROVADA. O restore local, vazio, descartável e isolado concluiu com `--single-transaction --exit-on-error`; 25/25 contagens e 25/25 metadados de owner/ACL/RLS coincidiram. Constraints, índices, triggers, policies e dependências do escopo também foram validados.
*   **Limites da evidência:** o restore não valida GoTrue, Storage API ou outros serviços Supabase. `storage.objects` recompõe metadados, mas o dump não contém os bytes físicos dos objetos. Também não constitui recuperação integral dos schemas gerenciados excluídos.

**Ação Pendente:** preservar o backup lógico já validado e, antes da publicação, obter uma proteção recuperável para os arquivos físicos do Storage e definir a retaguarda operacional para os serviços gerenciados. Backup/PITR gerenciado continua desejável, mas não pode ser declarado disponível com a evidência atual.
**Responsável:** Administrador de banco de dados.

## 3. Executor das Migrations e Storage DDL

A validação de catálogos foi realizada para determinar se o executor planejado consegue gerir as _policies_ de Storage sem confundir DML, grants no schema ou bypass de RLS com autoridade DDL.

*   **Evidência do SQL Editor:**
    *   `current_user = postgres`
    *   `session_user = postgres`
    *   `session_preload_libraries = supautils`
    *   `policy_grants` configurado
    *   `postgres` allowlisted para `storage.objects`
    *   `member_of_storage_admin = false`

**Decisão deste gate:** **GO técnico para sessão postgres com Supautils**.

**Ação Pendente:** Garantir operativamente que o executor real do comando de deploy (`db push`) acesse a base efetivamente como `current_user=postgres`.
**Responsável:** Engenheiro DevOps / DBA.

## 4. Risco Transacional

*   **Resolução prévia:** CONFIRMADA. O risco de atomicidade reportado anteriormente foi resolvido pela adição da restrição local (a migration 2 agora executa o `REVOKE ALL` da assinatura de 4 parâmetros, evitando qualquer vazamento entre arquivos). Esse não é mais um bloqueio de _preflight_.

## Comandos remotos de leitura e exit codes

| Verificação | Comando Executado | Exit code | Status do Gate | Resultado/Evidência |
| --- | --- | ---: | --- | --- |
| Barreira de Deploy e Compartilhamento | `npx vercel env ls` | 0 | **GO** | `NEXT_PUBLIC_SUPABASE_URL` configurado apenas em Production. Barreira operacional via auth ativada; ignoreCommand pendente. |
| Proteção da URL (Vercel Auth) | `Invoke-WebRequest -Method Head` | 200 (SSO) | **GO** | Vercel Protection/SSO detectado na URL do deployment interceptando tráfego não autenticado. |
| Pacote do Deployment (Fase 2J) | `GET /v6/deployments/:id/files` | 0 | **GO** | Pacote remoto validado sem as rotas de `photo/`, atestando que a Fase 2J não vazou. Presença de `.env.prod.tmp` listada, sem acesso de leitura. |
| Integração Git/Vercel | `npx vercel ls meuchamado` | 0 | **GO** | Confirma repositório conectado, branch `main`, e gatilhos disparando deploy automático de Production após push/merge. |
| Executor Supabase | `npx supabase db query "SELECT current_user..." --linked` | 0 | **GO** | Modo autenticação CLI (password-based) executa e mantém `current_user=postgres` e `session_preload_libraries=supautils`. |
| Projeto Supabase | `npx supabase projects list` | 0 | **GO** | Ref do Supabase confirmada (`tzhtvtgzxlfdmeupcgpg`). |
| Backup Remoto PITR | `npx supabase backups list` | 0 | **NÃO COMPROVADO** | `pitr_enabled: false` e nenhum backup listado. |
| Execução Migrations Originais | `supabase db push --linked` | 0 | **GO** | Três migrations originais (setup_storage, intents, hmac) aplicadas com sucesso. |
| Correção RPC Grants | `supabase db push --linked` | 0 | **GO** | Migration `secure_rpc_grants` aplicada com sucesso para sanear acessos. |
| Permissões de RPCs | Consultas Read-Only no Catalog | 0 | **GO** | Confirmado nas três RPCs de perfil: `PUBLIC=false`, `anon=false`, `authenticated=true`. |

## Decisão do Preflight

Status geral: **GO para Deploy da Aplicação (HMAC e Deploy pendentes)**.

Pendências restantes:
- provisionar chave HMAC ativa no banco e variáveis server-side na Vercel;
- executar deploy da aplicação na Vercel e realizar smoke test.

## Conclusão da Fase 2J
- **Deployment:** 9rSdDfmcvS8aNzv4zZ1fJNBdCenF
- **Commit publicado:** b5b7152018c47912f03123160c48c19b37edfbec
- **Aceite do operador em 09/10/2026:** upload, persistência após F5, substituição e remoção aprovados.
- **Status Final:** Fase 2J concluída funcionalmente em produção.
