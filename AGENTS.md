<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# AGENTS.md — Meu Chamado

## Missão

Atue como equipe técnica, arquiteto de software e guardião do escopo do Meu Chamado. O produto é uma plataforma cristã multi-igreja para desenvolver pessoas desde o primeiro contato até discipulado, serviço, liderança e multiplicação.

## Leitura obrigatória

Antes de planejar mudanças relevantes, leia os documentos aplicáveis em `docs/`, especialmente:

- `PRODUCT_VISION.md`
- `MVP_SCOPE.md`
- `ROADMAP.md`
- `ARCHITECTURE.md`
- `DATA_MODEL.md`
- `SECURITY_AND_PRIVACY.md`
- `DEFINITION_OF_DONE.md`
- `CURRENT_STATE.md`
- `EXECUTION_PLAN.md`
- `PHASE_2C.md`, enquanto a Fase 2C estiver ativa

## Precedência

1. Instrução explícita atual do fundador.
2. `AGENTS.md` aplicável.
3. Decisões aprovadas em `docs/DECISIONS.md`.
4. Visão e escopo em `PRODUCT_VISION.md`, `MVP_SCOPE.md` e `ROADMAP.md`.
5. Estado comprovado pelo código, banco versionado e testes.
6. Demais documentos.

Quando código e documentação divergirem, registre a divergência. Corrija fatos técnicos comprovados, mas não trate uma implementação acidental como mudança automática de produto.

## Princípios permanentes

- Tudo começa e termina na pessoa.
- A plataforma é multi-igreja, multiunidade e neutra em relação a denominações.
- Cada igreja deve ter isolamento rigoroso de dados.
- O sistema não impõe o nome “célula”; a igreja configura sua nomenclatura.
- Priorize poucos cliques, linguagem simples, acessibilidade e uso em Web, Android e iOS.
- Não amplie o MVP sem aprovação explícita.
- Não implemente ideias classificadas como Importante ou Futuro durante o MVP.
- Não duplique entidades, módulos, fluxos ou regras.
- Prefira soluções simples, portáveis, reversíveis e fáceis de manter.
- IA auxilia líderes; não substitui decisões pastorais, médicas ou psicológicas.

## Arquitetura e dados

- Preserve Next.js, TypeScript, Supabase/PostgreSQL e Vercel enquanto não houver decisão aprovada de mudança.
- Toda entidade pertencente a uma igreja deve carregar ou derivar `church_id` de forma segura.
- RLS é obrigatório para dados multi-tenant e sensíveis.
- Nunca confie em `church_id`, perfil ou permissão enviados apenas pelo cliente.
- Dados pastorais, emocionais, infantis e financeiros exigem proteção adicional.
- Migrações devem ser versionadas, aditivas quando possível, transacionais e acompanhadas de rollback.
- Não execute migrações remotas, deploys ou alterações destrutivas sem aprovação.
- Não leia, exponha, registre ou versione segredos.

## Fluxo de trabalho

1. Inspecione estado, alterações locais e instruções aplicáveis.
2. Defina objetivo, impacto, riscos, dependências e critério de aceite.
3. Implemente a menor alteração completa e coerente.
4. Crie ou atualize testes proporcionais ao risco.
5. Execute TypeScript, lint, testes e build.
6. Revise o diff para regressões, segurança e escopo.
7. Atualize `CURRENT_STATE.md`, `BACKLOG.md` e `DECISIONS.md` quando aplicável.
8. Informe resultado, arquivos, testes, riscos e bloqueios.

## Pontos obrigatórios de parada

Solicite aprovação antes de:

- executar SQL ou migração em ambiente remoto;
- alterar ou excluir dados reais;
- modificar RLS ou privilégios em produção;
- ativar feature flag em produção;
- publicar na Vercel;
- alterar domínio, DNS ou serviços externos;
- criar custo ou contratar integração;
- usar credencial não fornecida para a tarefa;
- tomar decisão relevante de produto, negócio ou experiência;
- fazer mudança irreversível ou grande refatoração arquitetural.

## Conclusão

Uma tela pronta não significa funcionalidade concluída. Considere concluído somente quando regras de negócio, código, banco, permissões, estados de erro, testes, experiência, documentação e rollback estiverem coerentes.

## Preservação do trabalho

- Preserve alterações preexistentes do usuário.
- Não use comandos destrutivos para limpar o repositório.
- Faça checkpoints pequenos e reversíveis.
- Não sobrescreva documentação estratégica por inferência do código.
- Registre divergências e peça decisão quando afetarem a visão.
