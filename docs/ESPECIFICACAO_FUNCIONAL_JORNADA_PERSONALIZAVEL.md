# MEU CHAMADO — ESPECIFICAÇÃO FUNCIONAL
## JORNADA MINISTERIAL PERSONALIZÁVEL POR IGREJA

**Versão:** 1.0.0  
**Status:** ESPECIFICAÇÃO APROVADA PARA IMPLEMENTAÇÃO  
**Data:** 08/11/2026  
**Documento Técnico Complementar:** [`docs/ARQUITETURA_JORNADA_PERSONALIZAVEL.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/ARQUITETURA_JORNADA_PERSONALIZAVEL.md)

---

### 1. VISÃO DO PRODUTO E PROPÓSITO

O Meu Chamado foi concebido para pastorear pessoas de acordo com seu estágio espiritual e dons vocacionais. Embora o modelo original contemple 10 etapas canônicas (desde o "Primeiro Contato" até a "Multiplicação"), cada congregação local possui uma visão discipular própria, com denominações e metodologias singulares (ex.: trilhas de integração locais, escolas de maturidade, batismo em momentos distintos, módulos de formação ministerial específicos).

O objetivo deste projeto é **permitir que cada congregação configure, personalize, reordene e evolua sua própria Jornada**, sem perder a imutabilidade do histórico espiritual de seus membros e sem comprometer a interoperabilidade com o Teste de Dons, Pequenos Grupos (Lifes) e Ministérios.

---

### 2. PERSONAS E MATRIZ DE AUTORIZAÇÃO (RBAC)

| Perfil | Permissões na Configuração da Jornada | Permissões no Acompanhamento de Membros |
| :--- | :--- | :--- |
| **Owner / Pastor Presidente** | **Total:** Criar, editar, reordenar, arquivar, restaurar etapas e aplicar templates. | Visualização irrestrita, avanço de etapas e delegação de responsáveis. |
| **Administrador** | **Total:** Configuração completa da Jornada da congregação. | Visualização irrestrita e avanço de etapas. |
| **Pastor de Área** | **Configuração:** Pode editar nomes e descrições se autorizado pela liderança sênior. | Acompanha todas as jornadas e avança etapas pastorais. |
| **Líder de Pequeno Grupo / Célula** | **Somente Leitura:** Visualiza o modelo ativo da igreja. Não pode editar a estrutura. | Registra avanços e visualiza a jornada dos membros do seu grupo. |
| **Membro / Participante** | **Nenhum acesso:** Não vê telas administrativas. | Visualiza sua própria jornada pessoal no Perfil 360° e no aplicativo Mobile. |

---

### 3. MODELOS INICIAIS (TEMPLATES DE JORNADA)

Ao configurar a igreja pela primeira vez, o administrador poderá optar por iniciar a partir de um modelo consagrado ou criar uma jornada em branco:

#### Modelo A — Padrão Canônico Meu Chamado (Recomendado)
Trilha equilibrada de 10 passos voltada para igrejas com células e foco em dons:
1. **Primeiro Contato:** Recepção e primeiro acolhimento de visitantes.
2. **Integração:** Boas-vindas, apresentação da visão e valores da igreja.
3. **Life:** Inserção e comunhão ativa em um Pequeno Grupo.
4. **Batismo:** Confissão pública de fé e aliança com o Corpo de Cristo.
5. **Crescimento:** Fundamentos da fé cristã e discipulado inicial.
6. **Teste de Dons:** Mapeamento de aptidões e vocação espiritual (automático via teste).
7. **Descoberta do Chamado:** Alinhamento pastoral sobre os dons identificados.
8. **Serviço:** Engajamento voluntário em um ministério da igreja.
9. **Liderança:** Capacitação para liderança servidora e formação de auxiliares.
10. **Multiplicação:** Multiplicação de grupos e pastoreio de novos discípulos.

#### Modelo B — Exemplo Denominacional: Modelo Paz Church (Trilha de Maturidade)
Modelo focado no sistema de formação discipular contínua:
1. **Primeiro Contato** (Acolhimento)
2. **Nova Criatura** (Fundamentos para novos convertidos)
3. **Life** (Inserção em Célula)
4. **Batismo nas Águas**
5. **Expresso 1** (Doutrinas e maturidade cristã)
6. **Expresso 2** (Caráter e vida no Espírito)
7. **Teste de Dons e Vocação**
8. **Aprenda a Liderar Células** (Formação de liderança)
9. **Liderança de Célula**
10. **Supervisão e Multiplicação**

#### Modelo C — Exemplo Denominacional: Modelo Quadrangular (Trilha de Discipulado)
1. **Acolhimento de Visitantes**
2. **Discipulado 1 — Conhecendo a Cristo**
3. **Batismo Bíblico**
4. **Comunhão e Grupos de Vida**
5. **Discipulado 2 — Crescendo na Palavra**
6. **Descoberta de Dons Espirituais**
7. **Discipulado 3 — Chamados para Servir**
8. **Envio Ministerial e Liderança**

> [!NOTE]
> Os exemplos denominacionais são modelos ilustrativos disponíveis como sugestões de template. A congregação tem liberdade total para alterar qualquer nomenclatura e ordem.

---

### 4. REGRAS DE NEGÓCIO DA JORNADA PERSONALIZÁVEL

#### Regra 1 — Isolamento Multi-Tenant Estrito
- A Jornada e suas etapas pertencem exclusivamente à congregação ativa (`church_id`).
- Uma congregação **nunca** visualiza, altera ou reutiliza identificadores de etapas de outra congregação.

#### Regra 2 — Imutabilidade e Preservação Histórica (Proibição de Deleção Física)
- Etapas que já tenham sido concluídas por qualquer pessoa ou que estejam vinculadas a eventos/ações pastorais **NÃO PODEM SER EXCLUÍDAS FISICAMENTE** (`DELETE FROM journey_milestones` é bloqueado).
- A remoção de uma etapa indesejada é feita exclusivamente via **Arquivamento Lógico** (`is_active = false`).
- Se uma etapa foi arquivada, todas as pessoas que a concluíram no passado continuam com o registro visível em seu histórico pessoal, com indicação visual discreta: `"Etapa Concluída (Etapa Arquivada)"`.

#### Regra 3 — Etapas Obrigatórias vs. Opcionais
- Cada etapa possui um indicador booleano `is_required`:
  - **Obrigatória (`is_required = true`):** Conta no denominador para o cálculo de progresso de 0 a 100% da jornada.
  - **Opcional (`is_required = false`):** Etapa complementar ou eletiva (ex.: curso específico de finanças, retiro especial). Sua conclusão é registrada na timeline e destacada no Perfil 360°, mas sua ausência não impede a pessoa de alcançar 100% nas etapas obrigatórias.

#### Regra 4 — Reordenação Flexível de Etapas
- A igreja pode alterar a sequência (`position`) das etapas a qualquer momento.
- Ao mover uma etapa (ex.: trocar Batismo da posição 4 para a posição 2), o sistema ajusta as posições relativas das demais etapas atomicamente.
- Pessoas que já haviam concluído Batismo mantêm o status concluído. Pessoas que ainda não haviam concluído passam a enxergar a nova ordem de prioridade.

#### Regra 5 — Regra P0 do Teste de Dons
- Caso a congregação decida manter ou incluir uma etapa de "Teste de Dons" (associada ao código canônico `spiritual_gifts_test`), **continua em vigor a trava de integridade P0**:
  - A etapa NÃO pode ser concluída manualmente por clique de botão por líderes ou administradores.
  - O avanço dessa etapa ocorre unicamente de forma automática quando a pessoa finaliza o teste oficial de 90 perguntas com 18 pontuações válidas.
  - Caso a congregação opte por não ter Teste de Dons em sua jornada, a finalização do questionário salvará o relatório de dons normalmente em `results`, respondendo com status de sucesso gracioso sem travar a jornada.

#### Regra 6 — Criação e Edição de Etapas
- **Campos da Etapa:**
  - `display_name` (Obrigatório, 2-100 caracteres): Nome exibido nas interfaces e relatórios.
  - `description` (Opcional, até 500 caracteres): Orientação pastoral sobre o propósito da etapa.
  - `position` (Obrigatório, inteiro sequencial): Ordem visual de exibição.
  - `is_required` (Obrigatório, booleano, padrão `true`).
  - `icon_name` (Opcional, nome do ícone do catálogo Lucide, padrão `compass`).
  - `color_hex` (Opcional, código hexadecimal para destaque visual).

---

### 5. ESPECIFICAÇÃO DAS TELAS E FLUXOS DO USUÁRIO

#### Fluxo 1 — Editor da Jornada da Igreja (`/admin/jornada`)
- **Acesso:** Menu de Administração ou Configurações da Igreja (apenas Owner e Administradores).
- **Interface Principal:**
  - Lista vertical das etapas ativas da igreja com indicador de posição (#1, #2, etc.), título, status (Obrigatória/Opcional) e ícone.
  - Botões de reordenação (setas Subir/Descer ou alça de arrasto drag-and-drop).
  - Ações por etapa: "Editar", "Arquivar".
  - Botão principal: **"+ Adicionar Nova Etapa"**.
  - Seção retrátil inferior: **"Etapas Arquivadas"** com botão "Restaurar Etapa".
  - Botão de modelos: **"Carregar Modelo Padrão"** (com confirmação expressa).

#### Fluxo 2 — Modal de Criação / Edição de Etapa
- Formulário limpo com campos:
  - Título da Etapa (input texto).
  - Descrição / Instrução Pastoral (textarea).
  - Ícone representativo (seletor visual entre ícones padrão: `heart-handshake`, `users`, `droplet`, `book-open`, `compass`, `award`, `star`, etc.).
  - Checkbox: "Esta etapa é obrigatória para a conclusão da Jornada".
- Validação no cliente e no servidor contra duplicidade de nomes idênticos no mesmo modelo ativo.

#### Fluxo 3 — Arquivamento e Restauração
- Ao clicar em "Arquivar Etapa":
  - O sistema exibe modal informativo:
    > *"Esta etapa deixará de ser exigida para novos membros. Pessoas que já a concluíram continuarão com o registro em seu histórico espiritual. Confirma o arquivamento?"*
  - A etapa sai da lista principal e vai para "Etapas Arquivadas".
- Ao clicar em "Restaurar":
  - A etapa volta a ficar ativa, assumindo a última posição da fila ativa, permitindo reordenação imediata.

#### Fluxo 4 — Visualização no Perfil 360° (`/pessoas/[id]`)
- Renderiza a trilha com base no modelo ativo da congregação.
- Etapas obrigatórias e opcionais destacadas claramente.
- Se a pessoa concluiu no passado uma etapa que hoje está arquivada, essa etapa é exibida em uma seção de histórico complementada por badge informativo.
- Barra de progresso reflete com precisão as etapas obrigatórias concluídas.

---

### 6. CRITÉRIOS DE ACEITAÇÃO FUNCIONAL

1. Um administrador pode adicionar uma etapa com nome personalizado (ex.: "Nova Criatura") e vê-la refletida imediatamente no Perfil 360° de todos os membros.
2. A reordenação de etapas altera a sequência de exibição sem corromper nenhuma conclusão prévia.
3. Marcar uma etapa como opcional faz com que ela não bloqueie o alcance de 100% de progresso quando todas as obrigatórias forem cumpridas.
4. O arquivamento de uma etapa preserva 100% das conclusões passadas em `person_journey_milestones` e eventos em `journey_events`.
5. Tentativas de excluir fisicamente uma etapa com histórico são bloqueadas com mensagem explicativa orientando o arquivamento.
6. A congregação A pode ter 5 etapas e a congregação B pode ter 12 etapas totalmente diferentes, sem qualquer interferência entre si.
7. A regra P0 de conclusão exclusiva via Teste de Dons continua inviolável.
