# Backlog Consolidado

## Prioridade imediata

- Revisar e aprovar a implementação local da Fase 2C da sessão pública segura.
- Planejar cutover controlado dos RPCs legados.
- Manter feature flag desligada até aprovação.
- Consolidar baseline documental.
- Garantir ambiente de desenvolvimento pessoal, separado do equipamento corporativo.

## Pacote 75.25 a 75.32 — Missão Autônoma de Consolidação e Prontidão do Piloto (30/10/2026)

- **Pacote 75.25:** ✅ **CONCLUÍDO** — Consolidação da homologação física Android v9 (jornada individual, dons no perfil, mensagens da área de ministérios com 4 estados, seletor canônico de prioridade com 4 opções).
- **Pacote 75.25.1:** ✅ **CONCLUÍDO** — Consistência oficial do Teste de Dons: distinção entre resultado salvo nas preferências, teste oficialmente validado e marco da jornada concluído; preservação dos dados de Danilo e Leonardo.
- **Pacote 75.25.2:** ✅ **CONCLUÍDO** — Preparação técnica do Android v10 (`versionCode: 10`, `buildNumber: "10"`, Expo Doctor 21/21 aprovado, apontamento estrito para Staging).
- **Pacote 75.26:** ✅ **CONCLUÍDO** — Validação da aplicação Web para testes com as 4 congregações fictícias (termos dinâmicos Células, Lifes, Grupos de Vida, Pequenos Grupos).
- **Pacote 75.27:** ✅ **CONCLUÍDO** — Paridade e consistência entre Web, Android e iOS (tipos, campos, prioridades, datas em formato brasileiro e códigos de erro).
- **Pacote 75.28:** ✅ **CONCLUÍDO** — Fortalecimento e comprovação do isolamento multi-tenant (29 testes negativos e cruzados aprovados).
- **Pacote 75.29:** ✅ **CONCLUÍDO** — Consolidação dos módulos fundamentais (Pessoas, Pequenos Grupos e Ministérios com 47 testes aprovados).
- **Pacote 75.30:** ✅ **CONCLUÍDO** — Usabilidade, ergonomia e acessibilidade (WCAG AAA, touch targets de 44px, fluxos inclusivos).
- **Pacote 75.31:** ✅ **CONCLUÍDO** — Resiliência operacional, concorrência e desempenho (idempotência com client_request_id, proteção contra duplo clique, fallback de storage e sessões expiradas tratadas com suavidade).
- **Pacote 75.32:** ✅ **CONCLUÍDO** — Prontidão do Piloto Comercial e classificação de roadmap.

## Classificação do Piloto Comercial (Pacote 75.32)

### [MVP] — Obrigatório para o Piloto Comercial Seguro
1. **Autenticação e Multi-Igreja:** Isolamento estrito por congregação, troca de unidade segura e controle de acesso RBAC.
2. **Pessoas e Perfil 360°:** Gestão de membros, fotos com upload seguro via HMAC e visualização pastoral unificada.
3. **Pequenos Grupos Personalizados:** Suporte à nomenclatura própria da igreja (Célula, Life, Grupo de Vida, Pequeno Grupo).
4. **Jornada Ministerial (Modelo Canônico):** Acompanhamento pastoral de marcos com recálculo de progresso e histórico imutável.
5. **Teste de Dons Psicométrico:** Questionário de 90 perguntas, 18 dons, pontuação percentual e Top 3 dons salvos no perfil.
6. **Próximos Passos Pastorais:** Ações integradas à jornada com prioridades (`low`, `medium`, `high`, `urgent`), prazos e idempotência contra duplo clique.
7. **Aplicativo Android v10:** Homologação física consolidada apontando para Staging.

### [IMPORTANTE] — Pós-Estabilização do Piloto
1. **Reconciliação Automática de Resultados Históricos:** Script supervisionado para vincular resultados de preferências à tabela relacional `public.results`.
2. **Hierarquia de Liderança Configurável:** Especificada em `SPEC_HIERARQUIA_LIDERANCA_CONFIGURAVEL.md`.
3. **Módulo de Escalas e Voluntariado:** Confirmação/declínio de escalas no mobile.
4. **Eventos e Cursos:** Inscrição direta pelo aplicativo.

### [FUTURO] — Versões Posteriores à v1.0
1. **Descoberta Completa do Chamado e Trilhas Avançadas.**
2. **Módulo Financeiro e Kids.**
3. **Publicação nas Lojas Google Play e Apple App Store (após homologação de produção).**

## MVP

- Autenticação, recuperação e convites.
- Multi-igreja, unidades, perfis e permissões.
- Pessoas, famílias e visitantes.
- Ficha Viva inicial.
- Motor da Jornada.
- Central Pastoral e Próximos Passos.
- Ministérios básicos.
- Dashboard inicial.
- Testes de isolamento, segurança e fluxo completo.

## Bugs e dívidas técnicas conhecidas

- Confirmar estado mais recente pelo código e testes.
- Remover dependência insegura de tokens legados após cutover.
- Definir rate limiting.
- Escolher armazenamento distribuído e limites por rota para rate limiting antes da ativação pública.
- Definir métricas anônimas, alertas e política operacional de retenção das sessões.
- Validar em ambiente controlado a minimização de PII após confirmação remota.
- Versionar e documentar contratos reais de RPCs.
- Node.js não resolve em sessões de agente — verificar configuração de symlink NVM para builds automatizados.

## Importante — versão 1.0

- Pequenos grupos (módulo `lifes` — migração proposta em `202610190001`).
- Hierarquia de liderança configurável (especificada em `SPEC_HIERARQUIA_LIDERANCA_CONFIGURAVEL.md`).
- Pastoreio ampliado.
- Escalas, cursos, eventos, comunicação e check-in.
- Bibliotecas iniciais de Cuidado da Alma, Corpo e Jejum.

## Futuro

- Discipulado e trilhas avançadas.
- Descoberta completa do Chamado.
- Formação de líderes e Plano Ministerial Individual.
- Aplicativos nativos.
- Rede de profissionais e TotalPass ou similar.
- Ministério Infantil, Financeiro e IA avançada.

## Processo

Cada item deve receber: problema, beneficiário, valor, impacto, risco, dependências, classificação e critérios de aceite antes da implementação.
