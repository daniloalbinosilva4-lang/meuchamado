# Jornada da Pessoa — especificação funcional e visual

## Status e fontes

- Status: referência visual aprovada para evolução da tela.
- Rota existente: `src/app/pessoas/[id]/page.tsx`.
- Imagem aprovada: [`references/jornada-da-pessoa-aprovada.png`](references/jornada-da-pessoa-aprovada.png).
- Data do registro: 17 de julho de 2026.
- Esta especificação não autoriza implementação, banco, SQL, deploy ou ampliação automática do MVP.

Foram comparados a imagem, o código atual da rota e de suas ações diretas, o
baseline sanitizado do banco e os documentos `PRODUCT_VISION.md`,
`MVP_SCOPE.md`, `ROADMAP.md`, `PRODUCT_MODULES.md`,
`PERSONAS_AND_PERMISSIONS.md`, `SECURITY_AND_PRIVACY.md`,
`UX_GUIDELINES.md`, `DATA_MODEL.md` e `DECISIONS.md`.

## Objetivo da tela

Reunir em uma visão centrada na pessoa os dados essenciais para compreender a
jornada objetiva já registrada, identificar o próximo passo e permitir uma
ação pastoral autorizada. A tela deve apoiar discernimento humano; não deve
diagnosticar, julgar, pontuar ou declarar a condição espiritual da pessoa.

## Regra obrigatória sobre maturidade

Na referência, o texto “Indicador de Maturidade Ministerial” representa apenas
o progresso da jornada configurada. Para o MVP, o nome preferencial é
**Progresso da Jornada**.

O percentual deve ser calculado somente a partir de marcos objetivos e
auditáveis, por exemplo: total de marcos concluídos dividido pelo total de
marcos ativos do modelo. Os estados possíveis do marco são `pending`,
`in_progress`, `completed`, `skipped` e `blocked`.

O indicador:

- não é nota de espiritualidade, fé, caráter, santidade ou valor pessoal;
- não compara pessoas, líderes, igrejas ou denominações;
- não usa dons, presença, ofertas, idade, observações pastorais ou dados
  pessoais para inferir maturidade espiritual;
- não deve produzir ranking, selo de superioridade ou decisão automática;
- deve explicar quais marcos objetivos compõem o percentual;
- deve permitir correção auditável quando um marco estiver incorreto.

Qualquer índice composto além dos marcos objetivos pertence ao futuro do
produto, exige decisão específica e segue o cuidado previsto para o “Índice de
Desenvolvimento Ministerial” da Versão 3.0.

## Classificação de escopo

- **MVP:** necessário ao fluxo Pessoa → Jornada → Próximo Passo → Ação →
  Ministério básico.
- **Pós-MVP:** útil após a fundação validável, sem bloquear o piloto.
- **Futura:** depende de módulos avançados, IA ou decisão de produto posterior.

Uma presença na imagem não muda a classificação definida pelo roadmap.

## Estrutura aprovada da tela

### 1. Estrutura global e navegação

| Item | Dados e comportamento | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Navegação lateral | Marca, igreja atual e módulos disponíveis ao perfil | Navegar entre módulos autorizados | Itens filtrados no servidor pelo contexto e papel | Expandida, compacta e móvel | MVP para módulos do MVP; itens de módulos posteriores seguem sua fase |
| Breadcrumb | `Pessoas > Jornada da Pessoa` | Voltar à lista | Quem pode consultar a pessoa | Normal | MVP |
| Busca de pessoa | Nome e identificadores permitidos no tenant atual | Pesquisar e abrir pessoa | Somente pessoas no escopo autorizado | Vazia, carregando, sem resultado, resultados | MVP |
| Notificações | Contagem e alertas ministeriais autorizados | Abrir central de notificações | Por papel e relacionamento | Sem alertas, com alertas, erro | Pós-MVP |
| Perfil do usuário | Nome, papel e igreja atual | Abrir opções de conta/sair | Próprio usuário | Normal | MVP |

Os itens visuais “Discipulado”, “Comunicação” e “Cursos” não autorizam esses
módulos no MVP. O menu deve apresentar somente o que estiver realmente
disponível e autorizado.

### 2. Cabeçalho da pessoa

| Item | Dados | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Identidade | Foto ou iniciais, nome completo/preferido e situação | Abrir/alterar foto quando disponível | Leitura conforme escopo da pessoa; edição restrita | Foto, iniciais, ativo, visitante, membro, inativo, arquivado | Nome/situação MVP; foto pós-MVP |
| Contato e localização | Telefone, e-mail, cidade/UF | Acionar contato em canal permitido | PII somente para papel/finalidade autorizados | Informado, não informado, oculto por permissão | MVP |
| Vínculo | Igreja e data objetiva de entrada/vínculo | Nenhuma ação direta | Contexto da igreja atual | Data disponível ou não informada | MVP, sujeito à definição da fonte oficial da data |
| Líder responsável | Nome, foto opcional e papel ministerial | Contatar ou alterar responsável | Alteração: owner, administrator e pastor; contato conforme política | Definido, não definido, indisponível | Nome/atribuição MVP; foto/chat pós-MVP |
| Ministério atual | Ministério, função e data de início | Abrir vínculo ministerial | Conforme finalidade e papel | Atual, sem ministério, vínculo indisponível | MVP básico |
| Compartilhar | Resumo mínimo e finalidade explícita | Gerar compartilhamento seguro | Permissão específica e auditoria | Disponível, bloqueado, expirado | Pós-MVP |
| Editar | Campos editáveis da Ficha Viva | Abrir edição | Papel autorizado e RLS | Normal, salvando, erro | MVP |
| Mais ações | Apenas ações aprovadas e auditáveis | Menu contextual | Por ação | Vazio, parcial, completo | Pós-MVP |

IDs internos, `church_id`, associação Auth e informações pastorais não devem
ser expostos em compartilhamento ou usados como credencial.

### 3. Jornada e marcos objetivos

| Item | Dados | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Modelo da jornada | Modelo ativo da igreja e marcos ordenados | Consultar detalhes | Leitura autorizada da pessoa | Sem jornada, não iniciada, ativa, pausada, concluída | MVP |
| Trilha visual | Nome configurado, posição, status e data do marco | Selecionar marco para contexto, sem alterar silenciosamente | Leitura autorizada | Concluído, em andamento, pendente, pulado, bloqueado | MVP |
| Legenda | Significado visual dos estados | Nenhuma | Todos que veem a trilha | Normal | MVP |
| Progresso | Percentual objetivo de marcos concluídos | Ver composição | Leitura autorizada | 0–100%, indisponível quando não há modelo | MVP |
| Concluir etapa | Marco atual e bloqueios existentes | Confirmar conclusão | Owner, administrator e pastor | Disponível, carregando, sucesso, erro, bloqueado por próximo passo aberto, jornada não ativa | MVP |
| Responsável pela jornada | Pessoa interna ligada a associação aceita | Definir, trocar ou remover | Owner, administrator e pastor | Definido, não definido, sem líderes elegíveis, jornada encerrada | MVP |

Os nomes da imagem — Encontro, Integração, Life, Crescimento, Descoberta do
Chamado, Serviço, Liderança e Multiplicação — são exemplos visuais. Os nomes
reais vêm do modelo configurável da igreja. “Life” não pode ser fixado, pois a
nomenclatura de pequenos grupos é configurável.

### 4. Próxima ação

| Item | Dados | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Ação aberta | Título, motivo/descrição, status, prioridade, responsável e prazo | Abrir detalhes | Leitura autorizada | Pendente ou em andamento | MVP |
| Início | Ação pendente | Confirmar início | Owner, administrator e pastor | Carregando, sucesso, erro | MVP |
| Conclusão | Ação pendente ou em andamento | Confirmar realização | Owner, administrator e pastor | Carregando, sucesso, erro | MVP |
| Cancelamento | Ação aberta e justificativa | Cancelar com motivo mínimo | Owner, administrator e pastor | Formulário, validação, sucesso, erro | MVP |
| Ausência de ação | Nenhuma ação pendente/em andamento | Criar próximo passo | Owner, administrator e pastor | Estado vazio | MVP |

A ação deve ser específica, verificável e ter decisão humana. Uma recomendação
não cria, inicia ou conclui ação automaticamente.

### 5. Linha do tempo

| Item | Dados | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Eventos da jornada | Título, descrição, data e tipo de evento válido | Consultar histórico | Leitura autorizada da pessoa | Com eventos, vazio, erro | MVP |
| Histórico de ações | Criação, início, conclusão e cancelamento; justificativa quando aplicável | Consultar detalhes | Leitura autorizada, respeitando visibilidade | Com histórico ou vazio | MVP |
| Linha completa | Paginação/filtros quando o volume crescer | Ver histórico completo | Mesma permissão da origem | Carregando, página vazia, fim | Pós-MVP |

Registros pastorais confidenciais permanecem separados da timeline geral.

### 6. Dons espirituais

| Item | Dados | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Resumo | Cinco dons predominantes e percentuais persistidos | Abrir resultado detalhado | Autorizado, com finalidade; a pessoa vê o próprio resultado | Resultado, teste não realizado, indisponível | MVP |
| Detalhamento | Ranking, definições, forças, pontos de atenção e atuação prática | Ver relatório | Mesma permissão do resultado | Completo, parcial, não encontrado | MVP |
| Resumo automático | Texto explicativo sobre os resultados | Ler e revisar | Somente se aprovado e identificado como sugestão | Disponível, indisponível, revisão necessária | Futura quando gerado por IA; texto determinístico pode ser pós-MVP |

Dons não determinam cargo, maturidade, caráter ou autorização ministerial.

### 7. Ministérios e serviços

| Item | Dados | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Ministério atual | Ministério, função e início | Abrir vínculo | Gestão conforme papel; leitura com finalidade | Atual ou nenhum | MVP básico |
| Histórico de serviço | Ministérios/funções anteriores e períodos | Ver todos | Leitura autorizada | Com histórico ou vazio | Pós-MVP |
| Interesse/oportunidade | Interesse registrado e compatibilidade explicável | Registrar interesse ou encaminhar | Liderança autorizada; confirmação humana | Sugerido, interessado, encaminhado, recusado | MVP no fluxo básico; automação futura |
| Escalas e sobrecarga | Escalas, disponibilidade e carga | Gerir escala | Papéis do ministério | Vários | Pós-MVP/Versão 1.0 |

### 8. Recomendação ministerial

| Item | Dados | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Recomendação simples | Regras transparentes baseadas em jornada, ação aberta e resultado autorizado | Criar próximo passo após revisão | Liderança autorizada | Com sugestão, sem sugestão, dados insuficientes | MVP se determinística e simples |
| Explicação | Motivos e dados objetivos usados | Ver justificativa | Mesma permissão dos dados de origem | Completa ou dados insuficientes | MVP |
| Recomendações por IA | Síntese contextual, múltiplas sugestões e histórico | Revisar, aceitar ou rejeitar; nunca executar automaticamente | Acesso restrito e auditado | Nova, revisada, rejeitada, indisponível | Futura/IA avançada |

Nenhuma recomendação deve inferir estado espiritual, diagnóstico emocional ou
vocação definitiva. A liderança continua responsável pela decisão.

### 9. Observações pastorais

| Item | Dados | Ações | Permissão | Estados | Escopo |
|---|---|---|---|---|---|
| Resumo protegido | Conteúdo, autor e atualização | Consultar quando autorizado | Permissão específica por papel e relacionamento | Oculto, vazio, com conteúdo, acesso negado | MVP inicial |
| Registro | Texto, finalidade, visibilidade e autoria | Adicionar observação | Pastor ou papel pastoral expressamente autorizado | Editando, confirmação, sucesso, erro | MVP inicial |
| Auditoria/retenção | Autor, data, alterações e política de retenção | Consultar trilha quando permitido | Acesso administrativo restrito | Normal | MVP para segurança operacional |

Observações pastorais são dados sensíveis. Não entram em busca genérica,
compartilhamento, recomendação automática ou logs. A política final deve ser
validada antes do piloto.

## Matriz consolidada de permissões

| Capacidade | Owner | Administrator | Pastor | Outros líderes | Membro |
|---|---:|---:|---:|---:|---:|
| Ver pessoa/jornada | Sim, no tenant | Sim, no tenant | Sim, no tenant | Somente carteira/relação autorizada | Próprio perfil, quando implementado |
| Concluir marco | Sim | Sim | Sim | Não no código atual | Não |
| Criar/alterar próximo passo | Sim | Sim | Sim | Não no código atual | Não |
| Definir responsável | Sim | Sim | Sim | Não no código atual | Não |
| Ver dons | Com finalidade | Com finalidade | Com finalidade | Conforme finalidade | Próprio resultado |
| Gerir ministério | Configurável | Configurável | Sim | Próprio ministério | Não |
| Ver/registrar observação pastoral | Política específica pendente | Política específica pendente | Sim, conforme relação | Não por padrão | Não |
| Compartilhar ficha | Política específica pendente | Política específica pendente | Política específica pendente | Não por padrão | Próprio dado, futuramente |

O código atual permite renderizar a página para qualquer contexto autenticado,
ativo, aceito e não ambíguo que também passe pela RLS da consulta. Somente
owner, administrator e pastor recebem `canManageJourney`. Os RPCs de conclusão
de marco, responsável e próximo passo repetem essa verificação no banco.

## Estados gerais da página

- **Não autenticado:** redireciona para `/entrar`.
- **Sem contexto válido, perfil ativo ou associação aceita:** redireciona para
  `/acesso-negado`.
- **Pessoa inexistente ou de outra igreja:** `notFound()`; não revela o tenant.
- **Pessoa arquivada:** a rota de leitura atual ainda pode renderizá-la, com
  situação “Arquivada”; criação de próximo passo é bloqueada.
- **Sem jornada:** mostra estado “Jornada ainda não configurada”.
- **Jornada não iniciada, ativa, pausada ou concluída:** exibe o estado derivado
  de `person_journeys.status`.
- **Sem próximo passo:** mostra estado vazio e CTA apenas para gestores.
- **Sem Teste de Dons:** mostra estado vazio próprio.
- **Sem ministério:** mostra placeholder.
- **Sem eventos:** mostra timeline vazia.
- **Erros de mutação:** mensagem sanitizada, ação não confirmada e tela
  preservada.
- **Carregamento de mutação:** botão desabilitado e indicador visual.

## Dados atuais e dados ainda necessários

### Já consultados pela rota

- `people`: id, igreja, nome, e-mail, telefone, cidade, UF e situação;
- `churches`: nome;
- `person_journeys`: modelo, marco atual, responsável, status e percentual;
- `journey_milestones` e `person_journey_milestones`: ordem, nomes, estados e
  datas;
- `journey_events` e `journey_event_types`: timeline e resultado de dons;
- `next_steps`: conteúdo, prioridade, prazo, status, auditoria temporal e
  responsável;
- `church_memberships` e `people`: líderes internos elegíveis.

### Presentes no modelo, mas não usados nessa tela

- `people.photo_url` e `preferred_name` no cabeçalho;
- uma fonte oficial para “membro desde”;
- entidades/vínculos de ministério e histórico de serviço;
- entidade, visibilidade, retenção e auditoria de observações pastorais;
- fonte e histórico de recomendações revisadas;
- paginação da timeline.

Esses contratos precisam ser definidos ou confirmados antes de implementação.
Não devem ser improvisados em `metadata` nem inferidos de datas sem regra.

## Diferenças entre referência visual e código atual

| Área | Referência aprovada | Código atual | Consequência |
|---|---|---|---|
| Shell | Sidebar, breadcrumb, busca, notificações e perfil | Cabeçalho simples, voltar para Pessoas e botão Central Pastoral | Estrutura visual diferente |
| Pessoa | Foto, câmera, membro desde, ações e ministério atual | Iniciais, situação, contatos, igreja, líder e etapa atual | Vários dados/ações ainda ausentes |
| Responsável | Avatar, papel e contato | Nome e editor completo dentro da jornada | Código tem gestão funcional, mas posição/apresentação diverge |
| Jornada | Linha horizontal conectada e legenda | Grade de cards responsiva | Mesmos conceitos, hierarquia visual diferente |
| Progresso | Painel “Maturidade Ministerial” com explicação | Percentual “concluída” e barra no topo | Código é semanticamente mais seguro; referência precisa do guardrail deste documento |
| Marcos | Exemplo fixo com oito nomes | Marcos vindos do modelo configurável | Código preserva configurabilidade; imagem é ilustrativa |
| Estado `skipped` | Não exemplificado | Mapeado internamente, mas renderizado visualmente como “Pendente” | Estado precisa de tratamento visual próprio em implementação futura |
| Próxima ação | Um CTA “Registrar ação realizada” | Iniciar, concluir e cancelar com status/prioridade | Código é funcionalmente mais completo |
| Timeline | Resumo e “ver completa” | Todos os eventos carregados de uma vez | Falta paginação/visão completa separada |
| Dons | Ícones, link detalhado e resumo IA | Cinco barras ou estado vazio | Detalhamento e resumo ausentes |
| Nomes dos dons | Rótulos canônicos | Mapeamento local não cobre `contribuicao`, `socorro_ajuda`, `missionario_apostolado` e `servico_pratico` | Alguns nomes caem em formatação genérica |
| Ministérios | Atual e histórico | Placeholder fixo | Módulo básico ainda não conectado |
| IA | Card branco com recomendação contextual e histórico | Card escuro com texto determinístico baseado apenas na ação aberta | Não existe IA real nem histórico |
| Observações | Conteúdo, autoria/data e CTA | Placeholder com botão desabilitado | Funcionalidade sensível ainda não implementada |
| Ações rápidas | Editar, compartilhar e mais ações no topo | CTA flutuante “Novo próximo passo” | Padrão de interação diverge |
| Permissão do CTA flutuante | Não indicada | Link aparece para qualquer visualizador; destino bloqueia não gestores com `notFound()` | Deve ser ocultado para não gestores quando houver implementação |
| Papéis de líder | Papel coerente com schema esperado | Consultas ainda usam `cell_leader`; baseline/convites usam `ministry_leader` | Divergência técnica pode excluir líder elegível |

## Diferenças em relação ao roadmap

- Pessoas, Ficha Viva inicial, jornada, dons, próximos passos, ministérios
  básicos e observações protegidas pertencem ao MVP; alguns ainda são
  placeholders no código.
- Pequenos grupos completos, comunicação e cursos exibidos na sidebar da
  referência pertencem à Versão 1.0, não ao MVP completo.
- Discipulado estruturado pertence à Versão 2.0; a jornada pode registrar um
  marco de discipulado no MVP, mas não implementar o módulo completo.
- Histórico ministerial completo, escalas e sobrecarga ultrapassam o ministério
  básico do MVP.
- IA avançada, automações e índice composto de desenvolvimento pertencem à
  Versão 3.0. Os cards “Resumo da IA” e “Recomendação da IA” não estão
  autorizados para implementação no MVP como IA real.
- Compartilhamento da ficha da pessoa não está definido no roadmap e exige
  decisão de produto e privacidade. Compartilhamento do resultado de dons não
  equivale a compartilhar toda a ficha.
- Notificações e contato/chat com o líder dependem do módulo de comunicação e
  são pós-MVP.

## Requisitos visuais, responsivos e de acessibilidade

- Manter bege claro, azul escuro e dourado de apoio da marca.
- Preservar hierarquia e densidade da referência no desktop, adaptando para uma
  única coluna legível no móvel.
- A trilha horizontal precisa de alternativa acessível e não pode depender
  apenas de cor; cada marco deve ter texto de estado.
- Percentuais devem possuir rótulo textual e contexto do cálculo.
- Botões devem ter foco visível, área mínima adequada e confirmação para ações
  sensíveis.
- Informações ocultas por permissão não devem aparecer como dados vazios que
  revelem sua existência.
- Erros devem explicar o próximo passo sem expor detalhes de banco ou tenant.

## Critérios para uma futura implementação

1. Preservar isolamento por igreja e derivar `church_id` no servidor.
2. Definir contratos de dados ausentes antes de alterar a UI.
3. Implementar somente blocos classificados como MVP e aprovados para o ciclo.
4. Tratar progresso exclusivamente por marcos objetivos.
5. Não apresentar texto determinístico como IA.
6. Aplicar permissões também no servidor/RPC, nunca somente na interface.
7. Criar estados vazio, carregando, erro, acesso negado e responsivo para cada
   bloco.
8. Testar RLS, papéis, outra igreja, pessoa arquivada e dados sensíveis.
9. Validar visualmente contra a imagem em desktop e móvel.
10. Obter nova autorização antes de código, SQL, migração, deploy ou mudança de
    produto.
