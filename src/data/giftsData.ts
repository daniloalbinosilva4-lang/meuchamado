export interface Gift {
  id: string;
  name: string;
  description: string;
  profile: string;
  strengths: string[];
  warnings: string[];
  development: string[];
  ministrySuggestions: string[];
  churchMinistries: string[];
  careers: string[];
  biblicalExamples: string[];
  reflectionQuestion: string;
  verses: { reference: string; text: string }[];
  compatibility: string[];
}

export interface Question {
  id: number;
  text: string;
  giftId: string;
}

export const GIFTS: Gift[] = [
  {
    id: "pastoreio",
    name: "Pastoreio",
    description: "Capacitado para guiar, proteger, alimentar e acompanhar o crescimento espiritual de um grupo de crentes ao longo do tempo.",
    profile: "Você demonstra alegria em acompanhar pessoas ao longo do tempo, ajudando-as a amadurecer, permanecer firmes e encontrar direção espiritual.",
    development: [
      "Acompanhe intencionalmente uma pessoa em sua caminhada cristã.",
      "Sirva em um pequeno grupo, discipulado ou equipe de cuidado.",
      "Aprenda a estabelecer limites saudáveis enquanto cuida de pessoas."
    ],
    churchMinistries: [
      "Liderança de Life Groups ou células.",
      "Discipulado individual e consolidação.",
      "Aconselhamento, visitação e cuidado pastoral.",
      "Ministérios com jovens, casais ou famílias."
    ],
    careers: [
      "Professor ou educador.",
      "Psicólogo ou conselheiro.",
      "Gestor de pessoas ou profissional de RH.",
      "Enfermeiro, assistente social ou cuidador."
    ],
    biblicalExamples: ["Pedro", "Barnabé", "Timóteo"],
    reflectionQuestion: "Quem Deus já colocou perto de você para cuidar, orientar e acompanhar?",
    verses: [
      { reference: "1 Pedro 5:2", text: "Pastoreiem o rebanho de Deus que está aos seus cuidados." },
      { reference: "João 21:16", text: "Cuide das minhas ovelhas." }
    ],
    compatibility: ["Sabedoria", "Misericórdia", "Exortação (Encorajamento)"],
    strengths: [
      "Forte senso de responsabilidade e cuidado com as pessoas.",
      "Excelente capacidade de ouvir e demonstrar empatia.",
      "Facilidade em nutrir relacionamentos duradouros e profundos."
    ],
    warnings: [
      "Tendência a absorver os problemas dos outros e sofrer sobrecarga emocional.",
      "Dificuldade em impor limites saudáveis a quem demanda ajuda.",
      "Pode se tornar superprotetor ou ciumento em relação ao grupo."
    ],
    ministrySuggestions: [
      "Liderança de Pequenos Grupos (Células).",
      "Mentoria de jovens e discipulado individual.",
      "Apoio em ministérios de aconselhamento e reconciliação familiar."
    ]
  },
  {
    id: "ensino",
    name: "Ensino",
    description: "Habilidade dada por Deus para pesquisar, explicar e comunicar as verdades bíblicas de forma clara, promovendo o aprendizado detalhado.",
    profile: "Você tende a organizar ideias, estudar com profundidade e explicar verdades bíblicas de maneira clara e compreensível.",
    development: [
      "Prepare estudos curtos e objetivos.",
      "Busque formação bíblica contínua.",
      "Peça retorno sobre clareza, aplicação e linguagem."
    ],
    churchMinistries: [
      "Escola bíblica e cursos.",
      "Discipulado e formação de líderes.",
      "Produção de materiais e conteúdos.",
      "Pregação e treinamento ministerial."
    ],
    careers: [
      "Professor.",
      "Pesquisador.",
      "Instrutor ou treinador.",
      "Escritor ou produtor de conteúdo."
    ],
    biblicalExamples: ["Esdras", "Apolo", "Paulo"],
    reflectionQuestion: "Que verdade bíblica você pode explicar de forma simples para alguém hoje?",
    verses: [
      { reference: "Romanos 12:7", text: "Se é ensinar, haja dedicação ao ensino." },
      { reference: "2 Timóteo 2:2", text: "Confie a pessoas fiéis, que sejam também capazes de ensinar outros." }
    ],
    compatibility: ["Conhecimento", "Sabedoria", "Exortação (Encorajamento)"],
    strengths: [
      "Amor profundo pelo estudo das Escrituras e busca por precisão teológica.",
      "Facilidade para estruturar ideias difíceis de forma lógica e compreensível.",
      "Foco na aplicação prática e duradoura da Palavra de Deus."
    ],
    warnings: [
      "Pode se concentrar demais na teoria teológica e esquecer a conexão emocional.",
      "Risco de orgulho intelectual ou arrogância doutrinária.",
      "Impaciência com pessoas que demonstram pouco interesse em aprender detalhes."
    ],
    ministrySuggestions: [
      "Professor de Escola Bíblica Dominical (EBD).",
      "Desenvolvedor de currículos e materiais de estudo bíblico.",
      "Facilitador de cursos de capacitação e discipulado."
    ]
  },
  {
    id: "sabedoria",
    name: "Sabedoria",
    description: "Capacidade de compreender situações complexas e aplicar o conhecimento bíblico para encontrar soluções práticas e corretas.",
    profile: "Você costuma enxergar caminhos práticos e equilibrados para situações difíceis, aplicando princípios bíblicos à vida real.",
    development: [
      "Pratique ouvir antes de responder.",
      "Compare decisões com princípios bíblicos.",
      "Busque conselhos maduros e diferentes perspectivas."
    ],
    churchMinistries: [
      "Aconselhamento.",
      "Conselhos de liderança.",
      "Mediação de conflitos.",
      "Mentoria de líderes."
    ],
    careers: [
      "Consultor.",
      "Gestor.",
      "Mediador.",
      "Conselheiro ou terapeuta."
    ],
    biblicalExamples: ["Salomão", "José", "Daniel"],
    reflectionQuestion: "Em qual situação atual Deus pode usar sua sabedoria para trazer direção e paz?",
    verses: [
      { reference: "Tiago 1:5", text: "Se algum de vocês tem falta de sabedoria, peça-a a Deus." },
      { reference: "Provérbios 4:7", text: "A sabedoria é a coisa principal; adquira sabedoria." }
    ],
    compatibility: ["Discernimento", "Conhecimento", "Liderança"],
    strengths: [
      "Facilidade em resolver conflitos e mediar conversas difíceis.",
      "Capacidade de apontar a melhor direção diante de escolhas confusas.",
      "Senso prático e equilibrado baseado nos princípios de Deus."
    ],
    warnings: [
      "Pode ser visto como frio ou distante ao priorizar a lógica bíblica sobre os sentimentos.",
      "Risco de hesitar em agir devido à análise excessiva das opções.",
      "Dificuldade em aceitar conselhos de terceiros."
    ],
    ministrySuggestions: [
      "Aconselhamento pastoral ou familiar.",
      "Participação em conselhos estratégicos ou de governança da igreja.",
      "Mentoria de novos líderes e mediação de conflitos."
    ]
  },
  {
    id: "conhecimento",
    name: "Conhecimento",
    description: "Habilidade para pesquisar, dominar e sistematizar fatos, verdades e princípios das Escrituras por meio do estudo profundo.",
    profile: "Você sente forte interesse por pesquisar, compreender, organizar e aprofundar conhecimentos bíblicos.",
    development: [
      "Crie uma rotina de estudo com anotações.",
      "Transforme aprendizado em materiais úteis.",
      "Equilibre estudo, comunhão e serviço."
    ],
    churchMinistries: [
      "Pesquisa bíblica.",
      "Produção de estudos e artigos.",
      "Biblioteca e curadoria de conteúdos.",
      "Apoio teológico à liderança."
    ],
    careers: [
      "Pesquisador.",
      "Analista.",
      "Professor.",
      "Bibliotecário ou curador de conteúdo."
    ],
    biblicalExamples: ["Lucas", "Paulo", "Esdras"],
    reflectionQuestion: "Como o conhecimento que você possui pode servir e edificar outras pessoas?",
    verses: [
      { reference: "Provérbios 18:15", text: "O coração do que tem discernimento adquire conhecimento." },
      { reference: "Oséias 6:3", text: "Conheçamos e prossigamos em conhecer o Senhor." }
    ],
    compatibility: ["Ensino", "Sabedoria", "Discernimento"],
    strengths: [
      "Excelente capacidade de absorção, retenção e sistematização de dados bíblicos.",
      "Fome contínua de aprender e investigar mistérios da Palavra.",
      "Percepção rápida de ensinamentos incorretos ou fora de contexto."
    ],
    warnings: [
      "Risco de acumular conhecimento sem demonstrar amor prático pelas pessoas.",
      "Tende a preferir o estudo isolado ao invés de atuar em comunidade ativa.",
      "Pode tornar a fé Excessivamente intelectualizada."
    ],
    ministrySuggestions: [
      "Pesquisa teológica e redação de artigos/livros.",
      "Ensino em institutos bíblicos ou seminários.",
      "Organização e curadoria de bibliotecas ou centros de recursos de fé."
    ]
  },
  {
    id: "exortacao",
    name: "Exortação (Encorajamento)",
    description: "Capacidade de encorajar, consolar e motivar verbalmente as pessoas a agirem segundo a vontade de Deus nas lutas diárias.",
    profile: "Você costuma perceber quando alguém precisa de ânimo, direção ou coragem para continuar avançando.",
    development: [
      "Pratique encorajar com verdade e empatia.",
      "Aprenda princípios de escuta e aconselhamento.",
      "Acompanhe pessoas sem pressionar processos."
    ],
    churchMinistries: [
      "Aconselhamento e apoio emocional.",
      "Consolidação e integração.",
      "Capelania.",
      "Ministérios de recuperação e restauração."
    ],
    careers: [
      "Conselheiro.",
      "Mentor.",
      "Coach.",
      "Profissional de saúde ou assistência."
    ],
    biblicalExamples: ["Barnabé", "Paulo", "Silas"],
    reflectionQuestion: "Quem precisa ouvir de você uma palavra verdadeira de esperança nesta semana?",
    verses: [
      { reference: "1 Tessalonicenses 5:11", text: "Encorajem-se uns aos outros e edifiquem-se mutuamente." },
      { reference: "Hebreus 10:24", text: "Consideremo-nos também uns aos outros, para nos estimularmos ao amor e às boas obras." }
    ],
    compatibility: ["Pastoreio", "Misericórdia", "Ensino"],
    strengths: [
      "Discurso motivador e inspirador que gera ânimo nos cansados.",
      "Habilidade especial para aconselhar pessoas viciadas, culpadas ou hesitantes.",
      "Atitude eminentemente positiva perante o crescimento espiritual."
    ],
    warnings: [
      "Tende a exigir passos rápidos demais de quem precisa de tempo para curar.",
      "Pode simplificar excessivamente problemas complexos com respostas motivacionais.",
      "Cobrança exagerada de progresso visível."
    ],
    ministrySuggestions: [
      "Apoio a ministérios de reabilitação e libertação.",
      "Capelania hospitalar, prisional ou escolar.",
      "Acolhimento e integração de novos membros."
    ]
  },
  {
    id: "discernimento",
    name: "Discernimento",
    description: "Capacidade de perceber com clareza a fonte de certas atitudes ou mensagens, separando a verdade bíblica do erro espiritual.",
    profile: "Você tende a analisar além das aparências e perceber incoerências, riscos ou influências que outras pessoas não notam facilmente.",
    development: [
      "Confirme percepções com a Bíblia e líderes maduros.",
      "Separe fatos de impressões pessoais.",
      "Pratique misericórdia ao corrigir."
    ],
    churchMinistries: [
      "Aconselhamento espiritual.",
      "Intercessão estratégica.",
      "Avaliação de conteúdos e ministérios.",
      "Proteção e apoio à liderança."
    ],
    careers: [
      "Auditor.",
      "Analista de riscos.",
      "Investigador.",
      "Consultor."
    ],
    biblicalExamples: ["Pedro", "Paulo", "Daniel"],
    reflectionQuestion: "Sua percepção está levando você a proteger e restaurar, ou apenas a criticar?",
    verses: [
      { reference: "1 Tessalonicenses 5:21", text: "Ponham à prova todas as coisas e fiquem com o que é bom." },
      { reference: "1 João 4:1", text: "Não creiam em qualquer espírito, mas examinem os espíritos." }
    ],
    compatibility: ["Sabedoria", "Intercessão", "Misericórdia"],
    strengths: [
      "Habilidade intuitiva e guiada pelo Espírito Santo para detectar falsidades.",
      "Proteção da comunidade local contra influências manipuladoras.",
      "Capacidade de ler além das aparências em pessoas ou propostas."
    ],
    warnings: [
      "Tendência a ser excessivamente crítico ou desconfiado em relação aos outros.",
      "Risco de julgar as intenções das pessoas antes de entender os fatos.",
      "Dificuldade em demonstrar misericórdia após identificar um erro."
    ],
    ministrySuggestions: [
      "Apoio em equipes de aconselhamento espiritual e libertação.",
      "Avaliação de novos ministérios e conteúdos teológicos na igreja.",
      "Intercessão estratégica e proteção espiritual da liderança."
    ]
  },
  {
    id: "contribuicao",
    name: "Contribuição",
    description: "Habilidade de gerar recursos e administrá-los com sabedoria para financiar e promover a obra do Reino de Deus de maneira liberal.",
    profile: "Você demonstra alegria em gerar, administrar e compartilhar recursos para que pessoas e projetos do Reino avancem.",
    development: [
      "Estabeleça uma prática regular de generosidade.",
      "Apoie projetos com transparência.",
      "Use também tempo, influência e conhecimento."
    ],
    churchMinistries: [
      "Captação de recursos.",
      "Finanças e planejamento.",
      "Ação social.",
      "Apoio a missões e novos projetos."
    ],
    careers: [
      "Empresário.",
      "Gestor financeiro.",
      "Investidor.",
      "Profissional de vendas ou captação."
    ],
    biblicalExamples: ["Barnabé", "Lídia", "Zaqueu"],
    reflectionQuestion: "Que recurso Deus colocou em suas mãos para ser usado com propósito?",
    verses: [
      { reference: "2 Coríntios 9:7", text: "Deus ama quem dá com alegria." },
      { reference: "Romanos 12:8", text: "Se é contribuir, que contribua generosamente." }
    ],
    compatibility: ["Administração", "Misericórdia", "Fé"],
    strengths: [
      "Grande generosidade e desapego ao dinheiro ou posses materiais.",
      "Alegria genuína em dar suporte a projetos missionários e necessitados.",
      "Visão empresarial e financeira voltada para a expansão do Evangelho."
    ],
    warnings: [
      "Pode querer influenciar ou controlar os rumos do ministério que está financiando.",
      "Risco de julgar a dedicação espiritual de outros pelas ofertas financeiras deles.",
      "Tende a negligenciar o envolvimento prático, achando que o dinheiro basta."
    ],
    ministrySuggestions: [
      "Financiamento e captação de recursos para missões ou novos projetos.",
      "Atuação em departamentos de assistência social e distribuição comunitária.",
      "Comissão de planejamento financeiro e investimentos da igreja."
    ]
  },
  {
    id: "socorro_ajuda",
    name: "Socorro / Ajuda",
    description: "Capacidade de prestar apoio prático e operacional, aliviando os líderes para que estes dediquem tempo às suas funções principais.",
    profile: "Você encontra satisfação em apoiar pessoas e líderes, resolvendo necessidades práticas e permitindo que outros cumpram melhor suas funções.",
    development: [
      "Escolha uma necessidade concreta para atender.",
      "Sirva com constância sem assumir tudo sozinho.",
      "Comunique limites e expectativas."
    ],
    churchMinistries: [
      "Apoio técnico.",
      "Secretaria e organização.",
      "Logística de eventos.",
      "Recepção e suporte a líderes."
    ],
    careers: [
      "Assistente administrativo.",
      "Técnico de suporte.",
      "Coordenador de operações.",
      "Profissional de atendimento."
    ],
    biblicalExamples: ["Estêvão", "Febe", "Marcos"],
    reflectionQuestion: "Que tarefa simples você pode realizar para aliviar a carga de alguém?",
    verses: [
      { reference: "1 Pedro 4:10", text: "Sirvam uns aos outros, cada um conforme o dom que recebeu." },
      { reference: "Gálatas 6:2", text: "Levem os fardos pesados uns dos outros." }
    ],
    compatibility: ["Serviço Prático", "Administração", "Hospitalidade"],
    strengths: [
      "Alta confiabilidade, iniciativa e disposição para tarefas de bastidores.",
      "Alegria em servir de forma discreta e sem necessidade de holofotes.",
      "Praticidade e rapidez em resolver necessidades imediatas."
    ],
    warnings: [
      "Dificuldade extrema em dizer 'não', o que pode levar à exaustão física.",
      "Sentimento de desvalorização se o serviço passar muito tempo despercebido.",
      "Risco de acumular ressentimento contra líderes que não expressam gratidão."
    ],
    ministrySuggestions: [
      "Apoio técnico (som, projeção, iluminação, transmissão ao vivo).",
      "Secretaria da igreja, digitação, arquivos e controle operacional.",
      "Auxílio na recepção e suporte logístico em eventos."
    ]
  },
  {
    id: "misericordia",
    name: "Misericórdia",
    description: "Compaixão profunda por pessoas desfavorecidas, doentes ou em sofrimento, expressando o amor de Deus em ações práticas.",
    profile: "Você é sensível à dor, à exclusão e ao sofrimento, sentindo forte desejo de acolher e agir em favor de quem precisa.",
    development: [
      "Participe de ações de cuidado e visitação.",
      "Ajude sem criar dependência emocional.",
      "Cuide também da própria saúde emocional."
    ],
    churchMinistries: [
      "Ação social.",
      "Visitação a hospitais e prisões.",
      "Apoio a pessoas em luto.",
      "Cuidado de vulneráveis."
    ],
    careers: [
      "Assistente social.",
      "Enfermeiro.",
      "Psicólogo.",
      "Profissional de organizações sociais."
    ],
    biblicalExamples: ["Bom Samaritano", "Dorcas", "Jesus"],
    reflectionQuestion: "Qual pessoa esquecida ou ferida precisa de cuidado prático perto de você?",
    verses: [
      { reference: "Romanos 12:8", text: "Se é exercer misericórdia, faça-o com alegria." },
      { reference: "Miquéias 6:8", text: "Pratique a justiça, ame a misericórdia e ande humildemente com seu Deus." }
    ],
    compatibility: ["Pastoreio", "Exortação (Encorajamento)", "Hospitalidade"],
    strengths: [
      "Grande sensibilidade ao sofrimento alheio e empatia incondicional.",
      "Facilidade de se aproximar e acolher os marginalizados e esquecidos.",
      "Habilidade para trazer consolo e carinho em ambientes de dor."
    ],
    warnings: [
      "Dificuldade em impor disciplina bíblica devido à aversão a ver outros sofrerem.",
      "Tende a se deixar abater excessivamente pelas tragédias que acompanha.",
      "Pode gerar dependência emocional nos ajudados."
    ],
    ministrySuggestions: [
      "Visitação a asilos, orfanatos, hospitais e prisões.",
      "Ministérios de ação social e socorro emergencial aos pobres.",
      "Apoio a grupos de apoio emocional ou de pessoas em luto."
    ]
  },
  {
    id: "missionario_apostolado",
    name: "Missionário / Apostolado",
    description: "Habilidade de se adaptar a outras culturas e línguas para plantar igrejas, abrir novos campos e pregar o evangelho.",
    profile: "Você se sente atraído por novos lugares, culturas e desafios, com desejo de levar o evangelho onde ainda há pouca presença cristã.",
    development: [
      "Conheça projetos missionários.",
      "Desenvolva sensibilidade cultural.",
      "Participe de experiências missionárias."
    ],
    churchMinistries: [
      "Plantação de igrejas.",
      "Missões nacionais e transculturais.",
      "Projetos com imigrantes.",
      "Expansão de novas frentes."
    ],
    careers: [
      "Diplomata.",
      "Profissional de comércio exterior.",
      "Professor de idiomas.",
      "Trabalhador humanitário."
    ],
    biblicalExamples: ["Paulo", "Barnabé", "Filipe"],
    reflectionQuestion: "Qual povo, cidade ou grupo desperta em você um desejo especial de servir?",
    verses: [
      { reference: "Mateus 28:19", text: "Vão e façam discípulos de todas as nações." },
      { reference: "Atos 1:8", text: "Vocês serão minhas testemunhas até os confins da terra." }
    ],
    compatibility: ["Evangelismo", "Fé", "Liderança"],
    strengths: [
      "Fácil adaptação a hábitos e culturas diferentes de sua terra natal.",
      "Resiliência frente a ambientes desconfortáveis ou desafiadores.",
      "Amor por ver o Reino de Deus alcançando novas etnias e povos."
    ],
    warnings: [
      "Pode ter sentimentos de desraizamento ou solidão ministerial.",
      "Tende a preferir o início de projetos e ter dificuldade em manter rotinas.",
      "Risco de impor sua própria cultura em vez da essência do Evangelho."
    ],
    ministrySuggestions: [
      "Plantação de novas igrejas ou congregações em regiões carentes.",
      "Envio para projetos missionários nacionais ou transculturais.",
      "Ministério com imigrantes ou minorias étnicas urbanas."
    ]
  },
  {
    id: "evangelismo",
    name: "Evangelismo",
    description: "Capacidade de apresentar a mensagem da salvação em Jesus de modo tão claro e cativante que move descrentes à fé.",
    profile: "Você demonstra facilidade e entusiasmo para falar de Jesus e ajudar pessoas a compreenderem a mensagem da salvação.",
    development: [
      "Prepare seu testemunho pessoal.",
      "Pratique explicar o evangelho de forma simples.",
      "Acompanhe novos convertidos no discipulado."
    ],
    churchMinistries: [
      "Evangelismo pessoal e de rua.",
      "Cultos evangelísticos.",
      "Evangelismo digital.",
      "Consolidação de novos convertidos."
    ],
    careers: [
      "Comunicador.",
      "Vendedor.",
      "Relações públicas.",
      "Palestrante."
    ],
    biblicalExamples: ["Filipe", "Pedro", "André"],
    reflectionQuestion: "Com quem você pode compartilhar seu testemunho de maneira respeitosa e natural?",
    verses: [
      { reference: "1 Pedro 3:15", text: "Estejam sempre preparados para responder a todo aquele que pedir a razão da esperança que há em vocês." },
      { reference: "Romanos 1:16", text: "Não me envergonho do evangelho." }
    ],
    compatibility: ["Missionário / Apostolado", "Exortação (Encorajamento)", "Pastoreio"],
    strengths: [
      "Ousadia e facilidade em abordar estranhos e iniciar conversas de cunho espiritual.",
      "Habilidade para explicar o plano de salvação de forma simples e direta.",
      "Paixão ardente por pregar o evangelho e salvar almas perdidas."
    ],
    warnings: [
      "Pode focar demais na decisão inicial e abandonar o fruto, falhando no discipulado.",
      "Tende a exercer pressão excessiva nas pessoas por uma conversão rápida.",
      "Risco de julgar cristãos com dons diferentes por orarem ou estudarem mais."
    ],
    ministrySuggestions: [
      "Liderança de equipes de evangelismo de rua ou digital.",
      "Pregação em cultos evangelísticos e células de novos decididos.",
      "Ministério de recepção e consolidação de visitantes."
    ]
  },
  {
    id: "hospitalidade",
    name: "Hospitalidade",
    description: "Habilidade de acolher calorosamente convidados, visitantes ou necessitados, proporcionando bem-estar físico e emocional.",
    profile: "Você tem facilidade em criar ambientes acolhedores, aproximar pessoas e fazer visitantes se sentirem seguros e valorizados.",
    development: [
      "Receba pessoas com atenção genuína.",
      "Sirva em integração ou como anfitrião.",
      "Compartilhe responsabilidades com sua família e equipe."
    ],
    churchMinistries: [
      "Recepção e boas-vindas.",
      "Anfitrião de Life Groups.",
      "Integração de visitantes.",
      "Organização de confraternizações."
    ],
    careers: [
      "Hotelaria.",
      "Eventos.",
      "Atendimento ao cliente.",
      "Gastronomia."
    ],
    biblicalExamples: ["Lídia", "Abraão", "Marta"],
    reflectionQuestion: "Como você pode transformar um ambiente comum em um lugar de acolhimento?",
    verses: [
      { reference: "1 Pedro 4:9", text: "Pratiquem a hospitalidade uns para com os outros." },
      { reference: "Romanos 12:13", text: "Pratiquem a hospitalidade." }
    ],
    compatibility: ["Misericórdia", "Socorro / Ajuda", "Pastoreio"],
    strengths: [
      "Alegria genuína em receber pessoas em casa ou na comunidade.",
      "Atenção aos detalhes que fazem as pessoas se sentirem amadas e à vontade.",
      "Facilidade de quebrar o gelo e promover a integração de estranhos."
    ],
    warnings: [
      "Risco de focar mais no luxo ou na estética do ambiente do que na atenção humana.",
      "Pode gerar atritos familiares pelo uso excessivo da privacidade da casa.",
      "Dificuldade em aceitar ajuda na hora de servir os convidados."
    ],
    ministrySuggestions: [
      "Anfitrião de Pequenos Grupos (Células).",
      "Equipe de boas-vindas e recepção de cultos ou eventos.",
      "Organização de jantares, confraternizações e acolhida de palestrantes."
    ]
  },
  {
    id: "fe",
    name: "Fé",
    description: "Confiança extraordinária e inabalável no poder, na fidelidade e nas promessas de Deus para realizar grandes coisas.",
    profile: "Você tende a enxergar possibilidades onde outros veem apenas limitações, mantendo confiança na fidelidade e no poder de Deus.",
    development: [
      "Registre respostas de oração.",
      "Associe fé a planejamento responsável.",
      "Encoraje sem desvalorizar receios."
    ],
    churchMinistries: [
      "Projetos pioneiros.",
      "Campanhas de oração.",
      "Expansão e plantação.",
      "Liderança em períodos de crise."
    ],
    careers: [
      "Empreendedor.",
      "Líder de inovação.",
      "Gestor de mudanças.",
      "Profissional de projetos."
    ],
    biblicalExamples: ["Abraão", "Josué", "Calebe"],
    reflectionQuestion: "Qual passo de obediência Deus pode estar pedindo mesmo antes de você enxergar todo o caminho?",
    verses: [
      { reference: "Hebreus 11:1", text: "A fé é a certeza daquilo que esperamos." },
      { reference: "Marcos 9:23", text: "Tudo é possível ao que crê." }
    ],
    compatibility: ["Liderança", "Intercessão", "Missionário / Apostolado"],
    strengths: [
      "Otimismo espiritual contagiante diante de cenários cinzentos ou crises.",
      "Coragem para iniciar projetos gigantescos que parecem impossíveis.",
      "Firmeza doutrinária baseada na certeza invisível das promessas divinas."
    ],
    warnings: [
      "Pode ser visto como imprudente ou irresponsável por não considerar o planejamento prático.",
      "Tendência a julgar ou desvalorizar cristãos mais cautelosos.",
      "Pode sofrer frustração profunda caso Deus opte por caminhos diferentes dos esperados."
    ],
    ministrySuggestions: [
      "Planejamento de expansão e projetos pioneiros da igreja.",
      "Campanhas de oração e intercessão por grandes alvos espirituais.",
      "Liderança de frentes de trabalho em momentos de transição desafiadora."
    ]
  },
  {
    id: "lideranca",
    name: "Liderança",
    description: "Capacidade de formular visões claras, motivar pessoas e guiá-las na execução de alvos bíblicos de forma inspiradora.",
    profile: "Você demonstra capacidade de criar direção, mobilizar pessoas e assumir responsabilidade por objetivos coletivos.",
    development: [
      "Defina objetivos claros.",
      "Delegue com acompanhamento.",
      "Peça feedback e pratique liderança servidora."
    ],
    churchMinistries: [
      "Coordenação de equipes.",
      "Liderança de ministérios.",
      "Plantação de novas frentes.",
      "Formação de líderes."
    ],
    careers: [
      "Gestor.",
      "Empreendedor.",
      "Coordenador de projetos.",
      "Executivo."
    ],
    biblicalExamples: ["Moisés", "Neemias", "Josué"],
    reflectionQuestion: "As pessoas que você lidera estão apenas cumprindo tarefas ou também estão crescendo?",
    verses: [
      { reference: "Romanos 12:8", text: "Se é exercer liderança, que a exerça com zelo." },
      { reference: "Marcos 10:43", text: "Quem quiser tornar-se importante entre vocês deverá ser servo." }
    ],
    compatibility: ["Administração", "Sabedoria", "Pastoreio"],
    strengths: [
      "Capacidade natural de influenciar outros e uni-los por uma causa comum.",
      "Coragem para assumir a frente em situações difíceis e assumir responsabilidades.",
      "Visão estratégica e discernimento de potencial em outras pessoas."
    ],
    warnings: [
      "Risco de se tornar dominador, autoritário ou resistente a críticas.",
      "Tende a focar nos alvos e esquecer de cuidar das necessidades pessoais do grupo.",
      "Dificuldade em submeter-se à liderança de terceiros."
    ],
    ministrySuggestions: [
      "Direção ou coordenação de departamentos da igreja.",
      "Liderança geral de equipes em projetos específicos.",
      "Plantação e direção de novas frentes de trabalho ou congregações."
    ]
  },
  {
    id: "administracao",
    name: "Administração",
    description: "Habilidade de organizar pessoas, gerenciar cronogramas, delegar responsabilidades e otimizar recursos para atingir metas ministeriais.",
    profile: "Você tende a transformar ideias em planos, organizar recursos e colocar pessoas e tarefas em ordem para alcançar resultados.",
    development: [
      "Organize um projeto pequeno.",
      "Simplifique processos.",
      "Mantenha espaço para flexibilidade e pessoas."
    ],
    churchMinistries: [
      "Gestão administrativa.",
      "Logística de eventos.",
      "Gestão de voluntários.",
      "Planejamento financeiro e operacional."
    ],
    careers: [
      "Administrador.",
      "Gerente de projetos.",
      "Analista de processos.",
      "Coordenador de operações."
    ],
    biblicalExamples: ["Neemias", "José", "Jetro"],
    reflectionQuestion: "Qual processo pode ser simplificado para que pessoas sirvam melhor?",
    verses: [
      { reference: "1 Coríntios 14:40", text: "Tudo seja feito com decência e ordem." },
      { reference: "Lucas 14:28", text: "Quem deseja construir uma torre não se assenta primeiro para calcular o custo?" }
    ],
    compatibility: ["Liderança", "Contribuição", "Socorro / Ajuda"],
    strengths: [
      "Excelente habilidade de organização e planejamento prático de longo prazo.",
      "Visão analítica que otimiza custos, tempo e mão de obra voluntária.",
      "Facilidade em colocar a pessoa certa na função ideal."
    ],
    warnings: [
      "Pode se tornar burocrático e valorizar os processos acima da sensibilidade espiritual.",
      "Tendência a se impacientar com a espontaneidade ou desorganização típica de voluntários.",
      "Risco de centralizar o controle de planilhas e relatórios."
    ],
    ministrySuggestions: [
      "Gestão administrativa ou operacional da comunidade local.",
      "Coordenação de logística de eventos, retiros ou conferências.",
      "Gestão de voluntários e mapeamento de talentos da comunidade."
    ]
  },
  {
    id: "cura",
    name: "Cura",
    description: "Ser usado por Deus como canal para restauração da saúde física, emocional e espiritual de pessoas enfermas ou quebrantadas.",
    profile: "Você demonstra compaixão e fé para orar e cuidar de pessoas que enfrentam dores físicas, emocionais ou espirituais.",
    development: [
      "Ore com humildade.",
      "Sirva sob liderança responsável.",
      "Respeite tratamentos médicos e psicológicos."
    ],
    churchMinistries: [
      "Visitação a enfermos.",
      "Oração por cura.",
      "Cuidado emocional.",
      "Intercessão e restauração."
    ],
    careers: [
      "Profissional de saúde.",
      "Terapeuta.",
      "Conselheiro.",
      "Cuidador."
    ],
    biblicalExamples: ["Jesus", "Pedro", "Eliseu"],
    reflectionQuestion: "Você consegue orar com fé e, ao mesmo tempo, acolher com amor quando a resposta é diferente do esperado?",
    verses: [
      { reference: "Tiago 5:16", text: "Orem uns pelos outros para serem curados." },
      { reference: "Salmos 147:3", text: "Ele cura os de coração quebrantado." }
    ],
    compatibility: ["Misericórdia", "Intercessão", "Fé"],
    strengths: [
      "Grande sensibilidade ao sofrimento alheio e fé para interceder pela restauração.",
      "Firmeza espiritual em orar ativamente pela cura das dores alheias.",
      "Capacidade de trazer alívio e esperança através de orações sinceras."
    ],
    warnings: [
      "Orgulho espiritual de atribuir a cura a si próprio em vez de direcionar a glória a Deus.",
      "Desilusão ou crise de fé se a cura física não ocorrer da forma solicitada.",
      "Risco de negligenciar tratamentos médicos práticos por fanatismo."
    ],
    ministrySuggestions: [
      "Grupos de visitação e oração a enfermos em hospitais e lares.",
      "Ministérios de cura emocional, libertação e restauração interior.",
      "Grupos de intercessão e vigílias por saúde e libertação."
    ]
  },
  {
    id: "intercessao",
    name: "Intercessão",
    description: "Dedicação incomum e perseverante à oração secreta em favor de indivíduos, causas específicas e batalhas espirituais do Reino.",
    profile: "Você tende a permanecer em oração por pessoas e causas por longos períodos, mesmo quando os resultados ainda não são visíveis.",
    development: [
      "Crie uma lista de oração.",
      "Participe de uma equipe equilibrada.",
      "Una oração a atitudes práticas."
    ],
    churchMinistries: [
      "Equipe de oração.",
      "Vigílias e jejuns.",
      "Cobertura de líderes e missionários.",
      "Intercessão por causas específicas."
    ],
    careers: [
      "Capelão.",
      "Conselheiro espiritual.",
      "Profissional de cuidado.",
      "Líder comunitário."
    ],
    biblicalExamples: ["Ana", "Daniel", "Epafras"],
    reflectionQuestion: "Por qual pessoa ou causa Deus tem colocado um peso persistente em seu coração?",
    verses: [
      { reference: "Efésios 6:18", text: "Orem no Espírito em todas as ocasiões." },
      { reference: "Colossenses 4:12", text: "Ele está sempre batalhando por vocês em oração." }
    ],
    compatibility: ["Fé", "Discernimento", "Cura"],
    strengths: [
      "Capacidade de passar horas orando individualmente sem se aborrecer.",
      "Sensibilidade espiritual apurada para discernir batalhas espirituais veladas.",
      "Persistência em clamar por uma resposta divina mesmo após anos de espera."
    ],
    warnings: [
      "Pode se isolar dos contatos humanos e negligenciar a vida prática em comunidade.",
      "Risco de se sentir superior aos demais membros por orar mais horas.",
      "Tende a desanimar se as respostas de Deus não forem percebidas imediatamente."
    ],
    ministrySuggestions: [
      "Rede e equipe de oração da igreja local.",
      "Coordenação de vigílias, relógios de oração e jejuns comunitários.",
      "Intercessão focada em cobrir missionários em campo e lideranças locais."
    ]
  },
  {
    id: "servico_pratico",
    name: "Serviço Prático",
    description: "Habilidade dada por Deus para realizar tarefas manuais, físicas ou logísticas com dedicação e eficiência na edificação da comunidade.",
    profile: "Você demonstra disposição para colocar a mão na massa e resolver necessidades concretas, mesmo sem receber reconhecimento.",
    development: [
      "Escolha uma área prática para servir.",
      "Aprenda novas habilidades técnicas.",
      "Equilibre trabalho, comunhão e crescimento espiritual."
    ],
    churchMinistries: [
      "Manutenção e infraestrutura.",
      "Montagem e logística.",
      "Decoração e limpeza.",
      "Ações sociais práticas."
    ],
    careers: [
      "Técnico.",
      "Artesão.",
      "Profissional de manutenção.",
      "Logística e operações."
    ],
    biblicalExamples: ["Bezalel", "Neemias", "Tabita"],
    reflectionQuestion: "Que necessidade concreta você consegue resolver com as habilidades que já possui?",
    verses: [
      { reference: "Colossenses 3:23", text: "Tudo o que fizerem, façam de todo o coração." },
      { reference: "Tiago 2:17", text: "A fé, se não tiver obras, por si só está morta." }
    ],
    compatibility: ["Socorro / Ajuda", "Administração", "Hospitalidade"],
    strengths: [
      "Grande disposição física e facilidade com trabalhos práticos.",
      "Alegria em resolver problemas concretos de infraestrutura.",
      "Prontidão para atuar quando solicitado, independente da visibilidade da tarefa."
    ],
    warnings: [
      "Pode murmurar ou se queixar contra quem não tem a mesma disposição para o trabalho manual.",
      "Risco de negligenciar o alimento espiritual por estar ocupado demais com a manutenção física.",
      "Tendência a achar que apenas tarefas físicas têm real valor prático."
    ],
    ministrySuggestions: [
      "Equipe de manutenção preventiva e reformas do templo ou salas.",
      "Decoração, montagem de palcos, logística e limpeza dos cultos.",
      "Auxílio físico em ações sociais (como carregamento e distribuição de cestas)."
    ]
  }
];

export const QUESTIONS: Question[] = [
  { id: 1, text: "Gosto de cuidar do crescimento espiritual de um grupo?", giftId: "pastoreio" },
  { id: 2, text: "Consigo ensinar a Bíblia de forma clara e detalhada?", giftId: "ensino" },
  { id: 3, text: "Coloco em prática o que aprendo na Bíblia?", giftId: "sabedoria" },
  { id: 4, text: "Gosto de estudar a Bíblia e descobrir novos ensinamentos?", giftId: "conhecimento" },
  { id: 5, text: "Gosto de animar e encorajar pessoas desanimadas?", giftId: "exortacao" },
  { id: 6, text: "Consigo perceber quando algo está certo ou errado espiritualmente?", giftId: "discernimento" },
  { id: 7, text: "Gosto de contribuir financeiramente para a obra de Deus?", giftId: "contribuicao" },
  { id: 8, text: "Gosto de ajudar líderes para que eles façam melhor seu trabalho?", giftId: "socorro_ajuda" },
  { id: 9, text: "Gosto de cuidar de pessoas que costumam ser esquecidas?", giftId: "misericordia" },
  { id: 10, text: "Tenho facilidade para conviver com pessoas de outras culturas?", giftId: "missionario_apostolado" },
  { id: 11, text: "Gosto de falar de Jesus e levar pessoas à salvação?", giftId: "evangelismo" },
  { id: 12, text: "Gosto de receber e ajudar pessoas que precisam de alimento ou abrigo?", giftId: "hospitalidade" },
  { id: 13, text: "Confio nas promessas de Deus, mesmo quando tudo parece difícil?", giftId: "fe" },
  { id: 14, text: "Consigo motivar pessoas a cumprir os propósitos de Deus?", giftId: "lideranca" },
  { id: 15, text: "Tenho facilidade para delegar responsabilidades?", giftId: "administracao" },
  { id: 16, text: "Deus já usou minha oração para curar pessoas?", giftId: "cura" },
  { id: 17, text: "Quando oro pelos outros, o tempo passa sem eu perceber?", giftId: "intercessao" },
  { id: 18, text: "Gosto de servir em tarefas da igreja?", giftId: "servico_pratico" },
  { id: 19, text: "Tenho carinho especial por jovens e pessoas afastadas de Deus?", giftId: "pastoreio" },
  { id: 20, text: "Explico a Bíblia de forma fácil de entender?", giftId: "ensino" },
  { id: 21, text: "Gosto de encontrar soluções para problemas difíceis?", giftId: "sabedoria" },
  { id: 22, text: "Entendo verdades da Bíblia que ajudam outras pessoas?", giftId: "conhecimento" },
  { id: 23, text: "Consigo despertar pessoas para uma vida espiritual mais séria?", giftId: "exortacao" },
  { id: 24, text: "Costumo tomar decisões justas entre o certo e o errado?", giftId: "discernimento" },
  { id: 25, text: "Gosto de ofertar para o crescimento da obra de Deus?", giftId: "contribuicao" },
  { id: 26, text: "Gosto de ajudar na organização e limpeza da igreja?", giftId: "socorro_ajuda" },
  { id: 27, text: "Gosto de ajudar pessoas em necessidade?", giftId: "misericordia" },
  { id: 28, text: "Tenho interesse em aprender outro idioma para servir a Deus?", giftId: "missionario_apostolado" },
  { id: 29, text: "Gosto de contar como Jesus transformou minha vida?", giftId: "evangelismo" },
  { id: 30, text: "Gosto de receber visitantes em minha casa?", giftId: "hospitalidade" },
  { id: 31, text: "Tenho mais esperança no futuro do que saudade do passado?", giftId: "fe" },
  { id: 32, text: "As pessoas costumam seguir minha liderança?", giftId: "lideranca" },
  { id: 33, text: "Tenho facilidade para organizar pessoas, ideias e projetos?", giftId: "administracao" },
  { id: 34, text: "Deus já usou minha oração para trazer cura emocional a alguém?", giftId: "cura" },
  { id: 35, text: "A oração é muito importante para mim?", giftId: "intercessao" },
  { id: 36, text: "Faço com alegria tarefas simples que outras pessoas evitam?", giftId: "servico_pratico" },
  { id: 37, text: "Conheço bem as pessoas de quem cuido e elas também me conhecem?", giftId: "pastoreio" },
  { id: 38, text: "Consigo explicar assuntos difíceis da Bíblia de forma simples?", giftId: "ensino" },
  { id: 39, text: "Costumo encontrar boas soluções baseadas na Bíblia?", giftId: "sabedoria" },
  { id: 40, text: "Gosto de estudar profundamente a Bíblia?", giftId: "conhecimento" },
  { id: 41, text: "Gosto de desafiar pessoas a crescerem espiritualmente?", giftId: "exortacao" },
  { id: 42, text: "Costumo perceber as verdadeiras intenções das pessoas?", giftId: "discernimento" },
  { id: 43, text: "Fico sensibilizado quando a obra de Deus precisa de recursos?", giftId: "contribuicao" },
  { id: 44, text: "Gosto de ajudar com tarefas administrativas da igreja?", giftId: "socorro_ajuda" },
  { id: 45, text: "Gosto de visitar hospitais, prisões ou casas de acolhimento?", giftId: "misericordia" },
  { id: 46, text: "Tenho facilidade para me relacionar com pessoas de diferentes culturas?", giftId: "missionario_apostolado" },
  { id: 47, text: "Explico o evangelho de forma que as pessoas entendam e aceitem Jesus?", giftId: "evangelismo" },
  { id: 48, text: "Faço as pessoas se sentirem bem-vindas?", giftId: "hospitalidade" },
  { id: 49, text: "Confio que Deus pode fazer o impossível?", giftId: "fe" },
  { id: 50, text: "Consigo inspirar pessoas a alcançar objetivos para Deus?", giftId: "lideranca" },
  { id: 51, text: "Tenho facilidade para fazer planos e alcançar metas?", giftId: "administracao" },
  { id: 52, text: "Deus já me usou para ajudar pessoas com problemas espirituais?", giftId: "cura" },
  { id: 53, text: "Orar é uma das atividades espirituais de que mais gosto?", giftId: "intercessao" },
  { id: 54, text: "Gosto de servir a Deus realizando tarefas do dia a dia?", giftId: "servico_pratico" },
  { id: 55, text: "Gosto de aconselhar pessoas usando a Bíblia e a oração?", giftId: "pastoreio" },
  { id: 56, text: "Quando ensino a Bíblia, vejo mudanças na vida das pessoas?", giftId: "ensino" },
  { id: 57, text: "Costumo escolher bem as pessoas para cada função?", giftId: "sabedoria" },
  { id: 58, text: "Gosto de estudar bastante a Palavra de Deus?", giftId: "conhecimento" },
  { id: 59, text: "Tenho facilidade para aconselhar pessoas em dificuldades?", giftId: "exortacao" },
  { id: 60, text: "Consigo identificar os dons espirituais das pessoas?", giftId: "discernimento" },
  { id: 61, text: "Tenho facilidade para conseguir recursos para a obra de Deus?", giftId: "contribuicao" },
  { id: 62, text: "Gosto de evangelizar distribuindo materiais cristãos?", giftId: "socorro_ajuda" },
  { id: 63, text: "Gosto de ajudar pessoas doentes de forma prática?", giftId: "misericordia" },
  { id: 64, text: "Gosto da ideia de viver ou servir em outro país?", giftId: "missionario_apostolado" },
  { id: 65, text: "Minha principal mensagem é o evangelho da salvação?", giftId: "evangelismo" },
  { id: 66, text: "Faço visitantes se sentirem acolhidos?", giftId: "hospitalidade" },
  { id: 67, text: "Confio na direção de Deus para o futuro, mesmo quando outros têm dúvidas?", giftId: "fe" },
  { id: 68, text: "Consigo liderar pessoas em momentos difíceis?", giftId: "lideranca" },
  { id: 69, text: "Tenho facilidade para conduzir grupos a tomar decisões?", giftId: "administracao" },
  { id: 70, text: "Deus já respondeu minhas orações trazendo cura?", giftId: "cura" },
  { id: 71, text: "Vejo Deus responder minhas orações com frequência?", giftId: "intercessao" },
  { id: 72, text: "Prefiro servir seguindo orientações do que dar ordens?", giftId: "servico_pratico" },
  { id: 73, text: "Gosto de ajudar pessoas afastadas a voltarem para Deus?", giftId: "pastoreio" },
  { id: 74, text: "Gosto de ensinar pessoas a viverem como discípulos de Jesus?", giftId: "ensino" },
  { id: 75, text: "Sinto a direção de Deus quando decisões importantes precisam ser tomadas?", giftId: "sabedoria" },
  { id: 76, text: "Percebo ensinamentos importantes nas Escrituras que outros nem sempre enxergam?", giftId: "conhecimento" },
  { id: 77, text: "Gosto de consolar pessoas que estão sofrendo?", giftId: "exortacao" },
  { id: 78, text: "Costumo perceber quando alguém não é sincero?", giftId: "discernimento" },
  { id: 79, text: "Procuro viver de forma simples para poder contribuir mais com a obra de Deus?", giftId: "contribuicao" },
  { id: 80, text: "Gosto de ajudar professores em classes bíblicas?", giftId: "socorro_ajuda" },
  { id: 81, text: "Gosto de conversar com pessoas doentes, presas ou solitárias?", giftId: "misericordia" },
  { id: 82, text: "Tenho facilidade para aprender novos idiomas?", giftId: "missionario_apostolado" },
  { id: 83, text: "Procuro oportunidades para falar de Jesus aos que ainda não o conhecem?", giftId: "evangelismo" },
  { id: 84, text: "Gosto de receber pessoas em minha casa?", giftId: "hospitalidade" },
  { id: 85, text: "Confio em Deus mesmo quando tudo parece dar errado?", giftId: "fe" },
  { id: 86, text: "As pessoas costumam seguir meus conselhos porque eles ajudam a igreja?", giftId: "lideranca" },
  { id: 87, text: "Tenho facilidade para envolver pessoas no serviço da igreja?", giftId: "administracao" },
  { id: 88, text: "Gosto de ajudar pessoas indecisas a encontrarem um caminho?", giftId: "cura" },
  { id: 89, text: "Às vezes passo mais tempo orando do que havia planejado?", giftId: "intercessao" },
  { id: 90, text: "Fico feliz quando alguém pede minha ajuda?", giftId: "servico_pratico" }
];