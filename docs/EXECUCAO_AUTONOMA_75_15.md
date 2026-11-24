# Relatório de Execução Autônoma — Missão 75.15
## Integridade Pastoral, Paridade Web/Android e Estabilização do MVP

**Data:** 26 de outubro de 2026  
**Ambiente:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`) | Repositório: `C:\Projetos\Meu-Chamado-Codex`  
**Branch:** `fase2j-validada` | **HEAD:** `2319b98`  
**Classificação Final:** ✅ **MVP LOCAL APTO PARA HOMOLOGAÇÃO**

---

## 1. Resumo Executivo e Status da Compilação Android v7

### A. Preservação Estrita do APK Android v7 (Regra 0)
- **Status do Build EAS:** `FINISHED` (Compilação concluída com sucesso).
- **Build ID:** `fb7bcdab-5dcd-4ef8-8273-93c1609bd1d1`
- **Download Direto Oficial:** [Baixar APK v7](https://expo.dev/artifacts/eas/Z1rQtaaxIsB_cjdSPPM95Rkbcvd3W8g8VA_DyAlF-7g.apk)
- **Tamanho e Validação:** `70.867.269 bytes` (~67.58 MiB), HTTP 200 OK verificado via preflight.
- **Configuração:** `versionCode: 7`, `buildNumber: 7`, `version: 1.0.0`, pacote `org.meuchamado.app`, assinatura Keystore remota `Build Credentials ongKnGHhIj` (compatibilidade direta in-place sobre v6 preservando `AsyncStorage`).
- **Isolamento:** Nenhuma compilação redundante foi disparada. Todas as melhorias e novos testes implementados na presente Missão 75.15 foram validados localmente e ficam devidamente documentados como candidatos para inclusão no próximo ciclo de release.

---

## 2. Detalhamento por Pacote da Missão 75.15

### Pacote 75.15.1 — Integridade de Próximos Passos (P0)
- **Blindagem contra Bypass Silencioso:**
  - Diagnóstico e correção no serviço pastoral móvel ([`apps/mobile/src/services/pastoralService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/pastoralService.ts)): anteriormente, falhas retornadas pela RPC `create_manual_next_step` poderiam cair indevidamente no bloco de fallback para inserção direta, contornando regras de integridade do banco (como validação de pessoas arquivadas, prazos no passado ou permissões).
  - A nova arquitetura restringe o fallback de inserção direta **exclusivamente** para o caso de ausência física da RPC no banco (códigos Postgres `42883`, PostgREST `PGRST202` ou `function not found`). Quaisquer erros de autenticação (401), permissão (42501), validação de regras de negócio (prazo no passado, título insuficiente, membro de outra igreja) são interrompidos e propagados imediatamente sem contorno.
  - No fallback, foi implementada verificação prévia de idempotência por `client_request_id`, garantindo que retransmissões não gerem duplicidade de registros.
  - Confirmação de total ausência da coluna inexistente `category` nas chamadas diretas à tabela `next_steps`.
- **Suíte de Testes Dedicada:** Criado [`apps/mobile/tests/fase75-15-next-steps-integrity.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/tests/fase75-15-next-steps-integrity.test.ts) cobrindo rigorosamente os 15 cenários exigidos:
  1. Criação de ação pastoral via RPC canônica com sucesso.
  2. Envio duplicado com mesmo `client_request_id` reconciliado.
  3. Idempotência no fallback resiliente sem duplicação de dados.
  4. Ação pastoral com líder responsável atribuído.
  5. Ação pastoral com prazo de conclusão futuro.
  6. Ação pastoral sem prazo (persistência de `null` sem quebra).
  7. Ação padronizada carregando os 8 modelos canônicos.
  8. Ação personalizada ("Outro") exigindo título mínimo de 3 caracteres.
  9. Tratamento de descrição vazia (`null`) e preenchida.
  10. Bloqueio sem contorno para pessoa inexistente ou arquivada.
  11. Isolamento contra pessoa de outra igreja (cross-tenant).
  12. Bloqueio claro e imediato para usuário sem permissão (RBAC).
  13. Orientação amigável e bloqueio quando sessão estiver expirada (401).
  14. Bloqueio de bypass silencioso em caso de falha temporária da RPC.
  15. Tratamento limpo e propagação de erro de rede ou conexão.
  - *Bônus:* Validação explícita de exclusão da coluna `category` no payload de fallback.

---

### Pacote 75.15.2 — Jornada Ministerial
- **Suporte Nativo Multi-Modelo:**
  - O utilitário [`journeyCalculator.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/utils/journeyCalculator.ts) calcula progresso proporcional rigoroso tanto para a jornada canônica de 9 etapas quanto para modelos personalizados com contagens distintas (ex.: 6 etapas).
  - Tratamento de lista nula ou vazia retornando 0%.
  - Precisão percentual comprovada: Leonardo Casagrande com 4 de 9 etapas concluídas atinge exatamente `44.44%` no Mobile e `44,44%` na Web.
- **Independência do Ciclo de Vida:**
  - Validação da máquina de estados em [`PersonDetailScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/PersonDetailScreen.tsx) e [`MilestoneActionButtons.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/MilestoneActionButtons.tsx):
    - Marcos pendentes exibem o botão "Iniciar etapa".
    - Marcos em andamento exibem o botão "Concluir etapa".
    - Marcos concluídos tornam-se imutáveis e não exibem botões de ação acidental.
    - Concluir uma etapa não inicia compulsoriamente a próxima etapa, mantendo o controle pastoral ativo.
- **Alinhamento Visual à Direita:**
  - Na tela móvel, etapas concluídas renderizam a coluna direita (`milestoneRightCol`) contendo o selo `✓ Concluído` e a data de conclusão alinhados à direita (`alignItems: 'flex-end'`), no mesmo grid reservado para botões interativos.

---

### Pacote 75.15.3 — Perfil 360°
- **Visão Holística Consolidada:**
  - Unificação de dados na Web ([`src/app/pessoas/[id]/page.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/page.tsx)) e Mobile ([`PersonDetailScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/PersonDetailScreen.tsx)):
    - Identidade: Nome completo, contatos (e-mail, telefone), CPF, situação cadastral.
    - Foto de Perfil: Gerenciamento com presigned URLs seguras (bucket `profile-photos`) e suporte a Câmera/Galeria.
    - Igreja e Vínculo: Vínculo ativo com a igreja e papel formatado (`formatRole`).
    - Liderança Pastoral: Associação de líder responsável / discipulador.
    - Jornada Ministerial: Timeline interativa com progresso proporcional e datas de início/conclusão.
    - Dons Espirituais e Chamado: Ranking de principais dons e sugestões ministeriais personalizadas.
    - Próximos Passos: Listagem de ações pendentes com prazos e botão de criação rápida contextual.
- **Isolamento Multi-Tenant e Cache Seguro:**
  - Chaves de armazenamento compostas por `person_id` e `church_id`.
  - Quando um líder consulta o perfil de um liderado, o cache local da liderança é ignorado para evitar contaminação cruzada de resultados de dons ou histórico pastoral.

---

### Pacote 75.15.4 — Paridade Web e Android
- **Contratos Homogêneos:**
  - **Próximos Passos:** Tanto o endpoint Web ([`src/app/api/next-steps/route.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/api/next-steps/route.ts)) quanto o serviço Mobile ([`pastoralService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/pastoralService.ts)) consomem a RPC `create_manual_next_step` e tratam os mesmos códigos de validação e restrições.
  - **Catálogo de Modelos:** Os 8 modelos pastorais padrão (Integração, Life, Batismo, Teste de Dons, Discipulado, Conversa sobre Dons, Inserir em Ministério, Contato de Acompanhamento) mais a opção personalizada "Outro" são idênticos em ambos os clientes.
  - **Dons:** Mecanismo com 90 perguntas e 18 dons canônicos com pontuação de 0 a 3, classificação e recomendações ministeriais paritárias.
  - **RBAC:** Matriz de autorização unificada onde membros comuns são restritos e apenas perfis pastorais (`owner`, `administrator`, `pastor`) podem criar e concluir ações de cuidado.

---

### Pacote 75.15.5 — UX e Desempenho
- **Experiência do Usuário e Acessibilidade:**
  - Lista suspensa compacta nativa no Mobile implementada via `TouchableOpacity` com acessibilidade (`accessibilityRole="combobox"`, `accessibilityState={{ expanded }}`).
  - Áreas de toque em botões e seletores respeitam a dimensão mínima recomendada de 44x44 dp (`hitSlop`).
  - Prevenção ativa de duplo clique e envio concorrente por meio dos estados `isSubmitting` e `isCompleting`.
  - Formulário de Próximos Passos enriquecido com seletor opcional de prazo (`input_action_due_date`) com validação preventiva local contra datas no passado.
  - Banners de feedback visual claros no topo das telas móveis com diferenciação cromática para sucesso e erro.

---

### Pacote 75.15.6 — Regressão e Resultados Globais

| Suíte de Testes / Verificação | Total Executado | Aprovados | Falhas | Status |
| :--- | :---: | :---: | :---: | :---: |
| **Testes Unitários e Integração Web** (`npm test`) | 454 | 454 | 0 | ✅ 100% OK |
| **Testes Unitários Mobile** (`npm run test:mobile`) | 97 | 97 | 0 | ✅ 100% OK |
| **Total Consolidado de Testes Automatizados** | **551** | **551** | **0** | ✅ **100% OK** |
| **TypeScript Raiz** (`npx tsc --noEmit`) | — | — | 0 erros | ✅ 100% OK |
| **TypeScript Mobile** (`npm run typecheck`) | — | — | 0 erros | ✅ 100% OK |
| **Diagnóstico Expo Mobile** (`npm run doctor`) | 21 checks | 21 checks | 0 issues | ✅ 100% OK |

---

## 3. Riscos Residuais e Recomendações

1. **Homologação Física do APK v7:**
   - O APK v7 gerado no EAS Build (`fb7bcdab-5dcd-4ef8-8273-93c1609bd1d1`) deve ser instalado no dispositivo físico de teste pelo proprietário para validação prática da lista suspensa compacta e criação de Próximos Passos conectados ao Supabase Staging.
2. **Ambiente de Produção Protegido:**
   - Permanece o guardrail rigoroso: nenhuma alteração ou migração foi aplicada no Supabase Produção (`tzhtvtgzxlfdmeupcgpg`).
3. **Próximo Ciclo de Release Mobile:**
   - As novas validações do Pacote 75.15 (bloqueio estrito de bypass na RPC de Próximos Passos e campo de prazo no formulário mobile) estão consolidadas no código local e cobertas por testes automatizados, estando prontas para inclusão na futura compilação v8 quando autorizada pelo proprietário.

---

## 4. Próximos Passos Objetivos

1. Proprietário realizar o download do APK v7 no dispositivo Android físico.
2. Homologar fisicamente:
   - Navegação na aba Ações e toque no botão "+ Novo Próximo Passo".
   - Funcionamento da lista suspensa compacta (8 modelos + Outro).
   - Criação de Próximo Passo a partir do Perfil 360° (pessoa vinculada).
   - Visualização da Jornada Ministerial com estados concluídos alinhados à direita.
3. Após retorno do proprietário e aceite da homologação física, autorizar o disparo de compilação do APK v8 contendo o pacote completo de melhorias da Missão 75.15.
