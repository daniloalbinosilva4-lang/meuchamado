# MEU CHAMADO — MANUAL OPERACIONAL DO PILOTO COMERCIAL
## ROTEIROS DE OPERAÇÃO ASSISTIDA, CRITÉRIOS DE ACEITE E INDICADORES (PACOTE 75.42)

**Data:** 30 de Outubro de 2026  
**Ambiente:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Classificação:** MVP  

---

### 1. OBJETIVO DO PILOTO COMERCIAL
O piloto comercial tem como finalidade validar o Meu Chamado em ambiente real supervisionado com até 3 congregações parceiras, garantindo que as lideranças pastorais e os membros consigam operar a plataforma de forma autônoma, segura e sem atritos operacionais.

---

### 2. ROTEIROS DE EXECUÇÃO PASSO A PASSO

#### Roteiro 1: Criação da Igreja e Primeiro Administrador
1. O pastor presidente acessa a página `/cadastro-igreja`.
2. Informa o Nome da Igreja, CNPJ (opcional), Cidade/UF e seleciona a nomenclatura de pequenos grupos desejada (`Célula`, `Life`, `Grupo de Vida` ou `Pequeno Grupo`).
3. O sistema cria o registro em `public.churches` e vincula o usuário autenticado como `owner` em `church_memberships` com `accepted_at` preenchido.
4. O cookie seguro de igreja ativa (`mc_active_church`) é gravado automaticamente.
5. O administrador é redirecionado para a Central Pastoral (`/central-pastoral`).

#### Roteiro 2: Inclusão e Gestão de Pessoas
1. Na Central Pastoral, acesse **Pessoas** (`/pessoas`).
2. Clique no botão **Nova Pessoa**.
3. Preencha Nome Completo (obrigatório), e-mail, telefone e situação inicial (`Membro` ou `Visitante`).
4. Caso o e-mail já esteja cadastrado para outra pessoa na mesma igreja, o sistema emite aviso amigável imediato (Status 409) evitando duplicações.
5. Ao confirmar, o Perfil 360° é inicializado e fica disponível para acompanhamento ministerial.

#### Roteiro 3: Configuração de Pequenos Grupos
1. Acesse o menu de grupos (o título exibe dinamicamente o termo configurado: ex. `Lifes` ou `Células`).
2. Cadastre o grupo informando: Nome, Líder responsável, Bairro, Dia da semana e Horário da reunião.
3. Vincule participantes a partir da base de pessoas.
4. Se não houver grupos cadastrados, a tela exibe concordância gramatical adequada ao gênero do termo.

#### Roteiro 4: Ministérios e Voluntários
1. Acesse **Ministérios** (`/ministerios`).
2. Crie as áreas de serviço da igreja (ex: Louvor, Recepção, Infantil, Mídia).
3. Defina as funções (ex: Líder, Integrante, Apoio).
4. Adicione voluntários conferindo se possuem o Teste de Dons realizado ou orientação pedagógica.

#### Roteiro 5: Escalas Ministeriais e Prevenção de Conflitos
1. Em **Escalas** (`/escalas`), crie um evento de culto ou conferência.
2. Escale voluntários para os ministérios necessários.
3. O algoritmo de detecção de conflitos (`detectScheduleConflicts`) alerta imediatamente caso um voluntário seja escalado em mais de uma equipe no mesmo horário.

#### Roteiro 6: Jornada Ministerial (10 Etapas Canônicas)
1. No Perfil 360° da pessoa, inicie a jornada individual.
2. Acompanhe a progressão sequencial:
   - 1. Primeiro Contato
   - 2. Integração
   - 3. Life / Célula
   - 4. Batismo
   - 5. Crescimento
   - 6. Teste de Dons
   - 7. Descoberta do Chamado
   - 8. Serviço Ministerial
   - 9. Liderança
   - 10. Multiplicação
3. O avanço de etapa ocorre por ação pastoral ou conclusão de atividade correlata.

#### Roteiro 7: Aplicação e Homologação do Teste de Dons
1. O membro realiza o teste de 90 perguntas via aplicativo mobile ou web.
2. Ao finalizar, as pontuações dos 18 dons são calculadas e salvas.
3. **Invariante Semântica:** Enquanto a liderança não homologar ou registrar o teste oficial em `public.results`, o catálogo do membro exibe `"Resultado disponível"` para consulta sem concluir artificialmente o marco oficial da jornada.

#### Roteiro 8: Pastoreio e Próximos Passos
1. Na Central Pastoral, clique em **Novo Próximo Passo** para a pessoa em foco.
2. Selecione a ação sugerida baseada no marco pendente ou defina uma ação geral.
3. Defina a Prioridade canônica (`Baixa`, `Média`, `Alta` ou `Urgente`), o Líder Responsável e o Prazo de conclusão.
4. O sistema gera a ação com identificador idempotente (`client_request_id`) prevenindo duplicidades em casos de instabilidade de rede.

#### Roteiro 9: Matriz de Permissões (RBAC)
- **Proprietário (`owner`):** Acesso irrestrito a configurações institucionais, membros, dados financeiros e equipe.
- **Administrador (`administrator`):** Gestão geral de congregação, pessoas, grupos, ministérios e jornadas.
- **Pastor (`pastor`):** Cuidado pastoral pleno, aprovação de marcos, aconselhamentos e próximos passos.
- **Líder (`leader`):** Gestão do seu pequeno grupo, acompanhamento de liderados e criação de próximos passos.
- **Membro (`member`):** Acesso exclusivo à visão membro (sua jornada, seus dons e eventos da congregação). Bloqueio estrito à Central Pastoral e dados de terceiros.

#### Roteiro 10: Tratamento de Erros e Recuperação de Sessão
1. Se a sessão expirar (HTTP 401), o sistema redireciona com cabeçalho `no-store` para `/entrar?redirectTo=...`.
2. Em caso de perda de conexão no mobile, o aplicativo utiliza o cache volátil seguro e oferece botão de repetição (`onRetrySync`).
3. Ao realizar logout, os cookies e dados locais da congregação são totalmente expurgados (`Max-Age=0`).

---

### 3. CRITÉRIOS DE ACEITE PARA GO / NO-GO DO PILOTO

| Critério | Meta Obrigatória | Status Atual |
| :--- | :--- | :--- |
| **Isolamento de Dados** | 0% de vazamento cross-tenant comprovado por testes automatizados | **APROVADO (100%)** |
| **Proteção de Produção** | Bloqueio fatal em runtime contra o Supabase Produção | **APROVADO (100%)** |
| **Estabilidade Mobile** | 0 falhas nos testes unitários e aprovação no Expo Doctor | **APROVADO (21/21 Doctor, 158 testes)** |
| **Integridade de Dons** | Distinção estrita entre resultado de perfil vs marco oficial | **APROVADO (100%)** |
| **Homologação Física APK**| Instalação e teste físico do APK v10 no aparelho | **Em Homologação pelo Proprietário** |

---

### 4. INDICADORES DE QUALIDADE TÉCNICA (KPIS)
- **Taxa de Erros Críticos:** 0 exceções não tratadas em fluxos de cadastro, login e pastoreio.
- **Tempo de Resposta de API:** < 250ms nas consultas de listagem com batching.
- **Falhas de Autenticação:** < 0.1% de requisições rejeitadas por token inválido além de sessões expiradas normais.
- **Concordância Gramatical e UX:** 100% de adequação visual aos termos dinâmicos das igrejas.
