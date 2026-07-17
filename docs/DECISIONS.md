# Registro de Decisões

## D-001 — Pessoa como núcleo

Toda funcionalidade deve contribuir para entender ou desenvolver a jornada da pessoa.

## D-002 — Plataforma multi-igreja neutra

O Meu Chamado não será associado a uma denominação específica.

## D-003 — Nomenclatura configurável

Pequenos grupos podem ser chamados de Célula, Life, PGD, Clã ou outro nome.

## D-004 — MVP protegido

Módulos futuros não entram no MVP apenas porque foram definidos.

## D-005 — Identidade visual

Bege claro, azul escuro, símbolo minimalista chama/rota; sem cruz, igreja, boneco ou clipart.

## D-006 — Stack atual

Manter Next.js, TypeScript, Supabase e Vercel enquanto não existir razão aprovada para migração.

## D-007 — Multi-tenant compartilhado

Usar banco multi-igreja com isolamento por `church_id` e RLS. Não criar um projeto Supabase por igreja no modelo padrão.

## D-008 — IA como apoio

IA sugere e resume, mas não substitui liderança pastoral ou profissional de saúde.

## D-009 — Cuidado integral

Alma, Corpo e Jejum fazem parte da visão, mas entram depois da fundação do MVP.

## D-010 — Trabalho autônomo supervisionado

O Codex pode implementar e testar de forma contínua, parando antes de ações remotas, irreversíveis, pagas ou que mudem produto.

## D-011 — Equipamento pessoal

Desenvolvimento do projeto pessoal deve ocorrer em equipamento pessoal, evitando dependência e risco em computador corporativo.

## D-012 — Referência visual da Jornada da Pessoa

- Data: 17 de julho de 2026.
- Contexto: a tela `src/app/pessoas/[id]/page.tsx` já existe, mas sua evolução
  precisava de uma referência visual e de limites claros de escopo e semântica.
- Decisão: a imagem
  `docs/design/references/jornada-da-pessoa-aprovada.png` é a referência visual
  aprovada para a tela “Jornada da Pessoa”. A especificação funcional está em
  `docs/design/JORNADA_DA_PESSOA.md`.
- Limite semântico: “maturidade” significa somente progresso calculado por
  marcos objetivos, verificáveis e auditáveis da jornada. Nunca é avaliação da
  espiritualidade, fé, caráter, santidade ou valor da pessoa.
- Limite de escopo: elementos visuais de módulos pós-MVP ou futuros não são
  automaticamente autorizados para implementação.
- Consequências: futuras alterações devem comparar desktop e móvel com a
  referência, manter nomenclaturas configuráveis, aplicar permissões no
  servidor e respeitar as classificações de escopo documentadas.
- Aprovador: fundador, por instrução explícita registrada nesta data.

## Modelo para novas decisões

- ID e título.
- Data.
- Contexto.
- Decisão.
- Alternativas.
- Consequências.
- Aprovador.
