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

## D-013 — Módulo Bíblia Multiversão e Desacoplamento da Tradução Inicial BLIVRE

- **Data:** 21 de outubro de 2026.
- **Contexto:** Decisão de produto de planejar o módulo Bíblia e Leitura das Escrituras (Fase 12.B do Roadmap), adotando a Bíblia Livre (BLIVRE) como primeira tradução de texto integral em português brasileiro. Faz-se necessário estabelecer os limites arquiteturais e jurídicos para que a plataforma nunca fique restrita a uma única versão bíblica.
- **Decisão:**
  1. **Desacoplamento Obrigatório (Arquitetura Multiversão):**
     O módulo Bíblia **não poderá ser acoplado à BLIVRE**. Toda a arquitetura de entidades, serviços, tabelas e interfaces deve nascer agnóstica de tradução, tratando qualquer versão como um registro de catálogo com metadados próprios.
  2. **Contratos e Entidades Canônicas:**
     A arquitetura futura deve planejar abstrações ou entidades equivalentes a:
     - *Traduções (Translations)*: identificador canônico, sigla, nome, idioma, licença, status.
     - *Idiomas (Languages)*: código ISO e descrição.
     - *Livros (Books)*: ordenação canônica, testamento, nome padrão e abreviaturas.
     - *Capítulos (Chapters)*: número e associação ao livro.
     - *Versículos (Verses)*: número e associação ao capítulo.
     - *Texto por Tradução (Translation Texts)*: conteúdo textual específico por versículo e versão.
     - *Licenças e Titulares (Licenses & Rights Holders)*: tipo de licença, titulares e termos de uso.
     - *Fonte Original e Revisão (Original Source & Revision)*: URL, hash de integridade, data/revisão e variantes textuais (ex: TR vs N4).
     - *Status de Publicação (Publication Status)*: rascunho, ativa, arquivada.
     - *Disponibilidade Offline (Offline Availability)*: permissão técnica e jurídica para download local.
     - *Tradução Padrão da Plataforma (Platform Default)*.
     - *Tradução Preferencial da Igreja (Church Preferred)*.
     - *Tradução Preferencial do Usuário (User Preferred)*.
  3. **Independência da Referência Canônica:**
     A referência de uma passagem (Livro, Capítulo, Versículo canônico) deve ser neutra e desacoplada da tradução. Estudos bíblicos, sermões, devocionais, favoritos, destaques coloridos e anotações pessoais devem permanecer associados à referência canônica neutra, garantindo que continuem válidos e visíveis ao alternar entre diferentes traduções.
  4. **Soberania do Membro na Leitura:**
     A configuração de tradução preferencial pela liderança da igreja orienta a comunidade, mas **não impede** que o membro selecione outra tradução autorizada no catálogo para leitura no seu aplicativo pessoal.
  5. **Versificação e Variação Textual:**
     A arquitetura deve considerar variações de versificação e bases textuais (ex: Texto Crítico vs Textus Receptus) entre diferentes tradições e edições bíblicas, sem presumir mapeamento automático e ingênuo 1:1 em todos os versículos.
  6. **Diretrizes de Licenciamento da BLIVRE:**
     A Bíblia Livre (BLIVRE) utiliza licença Creative Commons Atribuição (CC BY). Fontes oficiais registradas:
     - Repositório oficial: https://github.com/blivre/BibliaLivre (identifica CC BY 3.0 Brasil; licença: https://github.com/blivre/BibliaLivre/blob/master/LICENCA.md)
     - Distribuição eBible: https://ebible.org/find/details.php?id=porbr2018 (identifica CC BY 4.0)
     Antes de qualquer ingestão ou importação futura, é obrigatório:
     - Escolher e documentar a edição exata a ser utilizada.
     - Registrar formalmente autores, titulares, data/revisão, URL e termos da licença.
     - Preservar a integridade textual e a exibição de créditos obrigatórios.
     - Documentar qualquer transformação técnica de formato.
     - Identificar eventuais diferenças entre variantes (TR vs N4).
     - Conferir os termos de redistribuição comercial e armazenamento offline da edição escolhida.
     - Preservar evidências auditáveis de proveniência e integridade dos arquivos-fonte.
     - Não sugerir, direta ou indiretamente, que os autores ou tradutores endossam o Meu Chamado.
  7. **Traduções Proprietárias Futuras:**
     Versões evangélicas comerciais como NVI, NVT, NAA e correlatas permanecem catalogadas em backlog como *FUTURO sujeito a licenciamento*. Qualquer ativação exigirá autorização formal com detentores dos direitos (editoras/sociedades bíblicas), delimitação de uso comercial, cumprimento de limites de reprodução e regras de armazenamento seguro. É expressamente vedada a ingestão de fontes não autorizadas.
- **Alternativas:**
  - *Acoplamento à BLIVRE*: Rejeitado por gerar débito técnico irreversível e inviabilizar o suporte a versões corporativas futuras.
  - *Implementação Imediata no MVP*: Rejeitado para preservar o foco de engenharia na homologação das Fases 75.x e estabilização do piloto.
- **Consequências:**
  - O MVP permanece focado nas prioridades ministeriais vigentes.
  - O módulo Bíblia nascerá modular, escalável, seguro e em conformidade jurídica.
- **Aprovador:** Fundador / Proprietário, por decisão aprovada registrada em 21 de outubro de 2026.

## Modelo para novas decisões

- ID e título.
- Data.
- Contexto.
- Decisão.
- Alternativas.
- Consequências.
- Aprovador.
