# PACOTE 75.73.3 — RELATÓRIO DE EXECUÇÃO TÉCNICA
## EDITOR ADMINISTRATIVO DA JORNADA PERSONALIZÁVEL

**Data de Conclusão:** 08 de Novembro de 2026  
**Ambiente Alvo:** Web Local / Next.js 16.2.10 (Turbopack)  
**Supabase Staging (`shdtswqrwrqyzrcvwcgu`):** INTOCADO (Zero migrações ou gravações remotas)  
**Supabase Produção (`tzhtvtgzxlfdmeupcgpg`):** INTOCADO (100% preservado)  
**Mobile Android v10:** INTOCADO (Compatibilidade retroativa estrita)  
**Status da Entrega:** CONCLUÍDO COM SUCESSO (100%)

---

## 1. RESUMO EXECUTIVO E VISÃO DA ENTREGA

O **Pacote 75.73.3** entregou a interface administrativa completa, acessível e segura para a personalização da Jornada Ministerial por igreja em:
`/admin/jornada`

A implementação integrou a arquitetura SQL e as Server Actions concebidas no Pacote 75.73.2 com o design system existente do Meu Chamado (Tailwind, Lucide React, paleta de cores pastorais e componentes modulares), respeitando:
1. **Definição de Rota Oficial:** `/admin/jornada` foi estabelecida como rota oficial canônica; `/admin/journey` atua exclusivamente como redirecionamento permanente sem duplicação de componentes.
2. **Autorização RBAC Rigorosa:** Verificação no servidor confinando a visualização e edição aos papéis `owner`, `administrator` e `pastor` da congregação ativa; aplicação de templates de referência restrita estritamente a `owner` e `administrator`.
3. **Preservação Histórica e Soft Archive:** A interface não oferece exclusão física destrutiva de etapas. O arquivamento é estritamente lógico (`is_archived = true`), com modal de confirmação e alerta de impacto no progresso, preservando 100% dos dados e eventos das pessoas cadastradas.
4. **Proteção da Regra P0 do Teste de Dons:** O marco oficial do Teste de Dons recebe badge especial `Protegida (Dons)` com cadeado (`Lock`), bloqueio de conclusão manual e aviso esclarecedor sobre o questionário de 90 perguntas e 18 dons.
5. **Reordenação Acessível e Concorrente:** Controles de ordenação (Subir e Descer) acessíveis por teclado com `aria-label`, atualização otimista na tela e persistência atômica via `reorder_church_journey_milestones`.
6. **Modelos Prontos de Referência:** Modal com seleção dos 3 modelos de referência (*Padrão Nacional*, *Paz Church*, *Quadrangular*), exigindo checkbox de consentimento antes da aplicação e executando arquivamento seguro das etapas anteriores.
7. **Homologação Local Total:** 46 testes automatizados aprovados (0 falhas) e `next build` concluído com sucesso com rota dinâmica `/admin/jornada`.

---

## 2. ESTRUTURA DE PASTAS E ARQUIVOS

### 2.1 Arquivos Criados
1. `src/app/admin/jornada/page.tsx`: Server Component da página oficial `/admin/jornada`, com validação de sessão, verificação RBAC, carregamento do modelo ativo, marcos ativos, marcos arquivados e dados da igreja.
2. `src/app/admin/jornada/JourneyManagementClient.tsx`: Client Component interativo com controle de abas, listagem ordenada, reordenação otimista, modais de criação, edição, arquivamento e templates.
3. `src/app/admin/journey/page.tsx`: Redirecionamento canônico permanente (`redirect("/admin/jornada")`) para prevenir duplicações.
4. `src/components/journey/JourneyIcon.tsx`: Helper de renderização dinâmica de ícones espirituais e catálogo oficial de cores pastorais.
5. `tests/fase75-73-journey-editor.test.ts`: Suíte de 15 testes de conformidade cobrindo rotas, autorização, modais, acessibilidade, regras de dons e reversibilidade.

### 2.2 Arquivos Alterados
1. `src/app/admin/page.tsx`: Inclusão do botão "Configurar Jornada" direcionando para `/admin/jornada` no cabeçalho administrativo.
2. `src/components/journey/JourneyIcon.tsx`: Ajuste de compatibilidade de tipagem com `Omit<LucideProps, "name">`.

### 2.3 Arquivos Removidos
- Nenhum arquivo pré-existente foi removido ou substituído destrutivamente.

---

## 3. ARQUITETURA E COMPONENTES DA INTERFACE

```mermaid
flowchart TD
    A["src/app/admin/jornada/page.tsx<br>(Server Component)"] --> B["resolveCurrentChurchContext()<br>Validação de Sessão & RBAC"]
    B -->|Não autorizado| C["Tela Acesso Restrito<br>(ShieldAlert)"]
    B -->|Autorizado (Owner/Admin/Pastor)| D["Busca Modelo Ativo & Marcos<br>(journey_models, journey_milestones)"]
    D --> E["JourneyManagementClient.tsx<br>(Client Component Interativo)"]
    E --> F["Aba: Etapas Ativas<br>Controles Subir/Descer + Badges"]
    E --> G["Aba: Etapas Arquivadas<br>Histórico Preservado + Restaurar"]
    E --> H["Modal Adicionar Etapa<br>(createChurchJourneyMilestoneAction)"]
    E --> I["Modal Editar Etapa<br>(updateChurchJourneyMilestoneAction)"]
    E --> J["Modal Confirmar Arquivamento<br>(archiveChurchJourneyMilestoneAction)"]
    E --> K["Modal Modelos de Referência<br>(applyJourneyModelTemplateAction)"]
```

---

## 4. REGRAS DE NEGÓCIO IMPLEMENTADAS NA INTERFACE

### 4.1 Reordenação Sequencial e Acessibilidade
- Cada etapa da lista ativa exibe sua posição ordinal atual (`#1`, `#2`, etc.).
- Botão "Subir" (ArrowUp) fica desabilitado para o primeiro item (`index === 0`).
- Botão "Descer" (ArrowDown) fica desabilitado para o último item (`index === activeMilestones.length - 1`).
- Os botões contêm `aria-label` descritivos (ex: `Mover etapa Batismo para cima`) garantindo total acessibilidade via teclado e leitores de tela.
- A reordenação aplica atualização otimista na tela e chama `reorderChurchJourneyMilestonesAction`, revertendo em caso de falha.

### 4.2 Distinção Obrigatória vs. Opcional
- Etapas Obrigatórias recebem badge verde-petróleo (`bg-teal-50 text-teal-800 border-teal-200`).
- Etapas Opcionais recebem badge âmbar (`bg-amber-50 text-amber-800 border-amber-200`).
- Um card informativo contextualiza a liderança: etapas obrigatórias compõem o denominador oficial ($N/D \times 100$), enquanto etapas opcionais agregam valor ao Perfil 360° sem penalizar membros que não as concluíram.

### 4.3 Proteção Absoluta do Teste de Dons (P0)
- Identificado quando `completion_type === 'spiritual_gifts_test'` ou `internal_key === 'spiritual_gifts_test'`.
- Renderiza badge com ícone de cadeado `Lock` e `Sparkles`.
- No modal de edição, exibe alerta pastoral informando que o ciclo de conclusão é automatizado pelo preenchimento das 90 perguntas e cálculo dos 18 dons, com bloqueio no backend contra conclusão manual.

### 4.4 Soft Archive e Restauração Segura
- Botão "Arquivar" bloqueado se restar apenas 1 etapa ativa na igreja (evita jornadas vazias).
- Modal de arquivamento detalha os 4 efeitos da ação, garantindo que nenhum histórico de membros do passado é apagado.
- Na aba "Etapas Arquivadas", cada etapa exibe data de arquivamento e botão "Restaurar Etapa", que a reposiciona no final da trilha ativa (`max_pos + 1`).

### 4.5 Modelos Prontos de Referência (Templates)
- Modal acessível exclusivamente para papéis `owner` e `administrator`.
- Opções apresentadas de forma transparente como referências inspiradas em igrejas parceiras:
  1. *Jornada Meu Chamado (Padrão Nacional — 10 etapas)*
  2. *Modelo de Referência Paz Church (9 etapas)*
  3. *Modelo de Referência Quadrangular (9 etapas)*
- Exigência de aceite explícito via checkbox ("Compreendo e confirmo a alteração da trilha") antes de habilitar o botão "Aplicar Modelo".
- A aplicação aciona soft archive de todas as etapas ativas anteriores, mantendo os registros passados de membros 100% íntegros.

---

## 5. TESTES AUTOMATIZADOS E HOMOLOGAÇÃO LOCAL

```bash
# Execução da suíte completa de testes de Jornada e Segurança
npx tsx --test tests/fase75-73-journey-editor.test.ts tests/fase75-73-journey-customization.test.ts tests/journey-consistency.test.ts tests/fase75-22-sql-preflight-security-validation.test.ts
```

**Resultado:**
- `PACOTE 75.73.3` (Editor da Jornada): **15/15 aprovados**
- `PACOTE 75.73.2` (Fundação SQL, RPCs e Rollback): **15/15 aprovados**
- `PACOTE 75.22` (Preflight de Segurança e Bloqueio P0 de Dons): **5/5 aprovados**
- `Consistência de Jornada e Isolamento Multi-tenant`: **11/11 aprovados**
- **Total: 46 testes executados, 46 aprovados (0 falhas). Duração: 2.69s.**

### Validação do Build de Produção Local
```bash
npx next build
```
- **Compilação Turbopack:** Concluída com sucesso (`✓ Compiled successfully in 75s`).
- **Verificação TypeScript:** Concluída com sucesso (`✓ Finished TypeScript in 73s`, 0 erros).
- **Geração de Páginas:** 19/19 páginas estáticas e dinâmicas geradas com sucesso.
- **Rotas Reconhecidas:**
  * `ƒ /admin/jornada` (Dynamic server-rendered on demand)
  * `○ /admin/journey` (Static redirect to `/admin/jornada`)

---

## 6. RISCOS E MITIGAÇÕES

| Risco Avaliado | Severidade | Mitigação Implementada |
| :--- | :---: | :--- |
| **Manipulação de `church_id` via browser** | Crítica | A Server Action rejeita requisições onde o `churchId` do payload diverge da sessão autenticada (`resolveCurrentChurchContext`). |
| **Acesso de edição por membros ou líderes comuns** | Alta | Tanto o Server Component (`page.tsx`) quanto as Server Actions barram qualquer papel diferente de `owner`, `administrator` ou `pastor`. |
| **Inconsistência de posições na reordenação** | Média | A RPC utiliza técnica de deslocamento temporário negativo antes de atribuir a sequência 1..N, eliminando conflitos de chave única. |
| **Danos a históricos passados ao trocar modelo** | Alta | O motor de templates executa soft archive em vez de `DELETE`, garantindo que pessoas com etapas cumpridas no passado não tenham seus dados corrompidos. |

---

## 7. GUIA OPERACIONAL

### Como Testar Localmente
1. Inicie o servidor local: `npm run dev`
2. Acesse autenticado como administrador ou pastor: `http://localhost:3000/admin/jornada`
3. Alterne entre as abas "Etapas Ativas" e "Etapas Arquivadas".
4. Experimente reordenar etapas utilizando os botões Subir / Descer.
5. Clique em "Adicionar Etapa" e teste o cadastro de um marco personalizado com ícone e cor customizados.
6. Teste o arquivamento de uma etapa e verifique sua presença na aba de arquivadas com opção de restauração.

### Como Desfazer Alterações
Caso necessário desfazer a interface local:
- Reverter o commit ou descartar arquivos em `src/app/admin/jornada/`, `src/app/admin/journey/` e `src/components/journey/`.
- Reverter as procedures propostas executando o script `supabase/rollback/202611080001_configurable_church_journey_milestones_rollback.sql`.

---

## 8. PARECER PARA A ETAPA SEGUINTE (PACOTE 75.73.4)

A interface administrativa está pronta, testada, estilizada e integrada às Server Actions locais com total segurança e acessibilidade.

O sistema está apto para o **Pacote 75.73.4**, cujo objetivo será:
1. Conectar a renderização dinâmica de etapas personalizadas no **Perfil 360° da Pessoa** (`/pessoas/[id]`).
2. Adaptar os filtros dinâmicos de membros na **Central Pastoral** (`/central-pastoral`).
3. Refletir o progresso calculado da trilha nos cards de participantes dos **Lifes** (`/lifes/[id]`).
