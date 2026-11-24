import Link from "next/link";

const principles = [
  {
    number: "01",
    title: "O software adapta-se à igreja",
    description:
      "Cada igreja possui sua cultura, estrutura e linguagem. O Meu Chamado permite personalizar termos como células, Lifes, pequenos grupos, cultos, ministérios e funções de liderança.",
  },
  {
    number: "02",
    title: "Toda pessoa possui uma jornada",
    description:
      "O sistema não trata pessoas apenas como registros. Ele acompanha cada etapa, desde o primeiro contato com a igreja até o desenvolvimento de novos líderes.",
  },
  {
    number: "03",
    title: "A administração serve ao discipulado",
    description:
      "Organização, indicadores e processos administrativos existem para ajudar líderes a cuidar, discipular e desenvolver pessoas.",
  },
  {
    number: "04",
    title: "A simplicidade vence",
    description:
      "Poucos cliques, linguagem clara, telas limpas e uso intuitivo, inclusive para pessoas com pouca experiência tecnológica.",
  },
  {
    number: "05",
    title: "Toda informação deve gerar ação",
    description:
      "O Meu Chamado não deve apenas armazenar dados. Ele deve transformar informações em acompanhamento, cuidado, desenvolvimento e decisões.",
  },
  {
    number: "06",
    title: "A inteligência artificial é conselheira",
    description:
      "A IA auxilia líderes, identifica oportunidades e reduz tarefas manuais, mas nunca substitui relacionamentos, discernimento, liderança ou cuidado pastoral.",
  },
  {
    number: "07",
    title: "Cada igreja é única",
    description:
      "A plataforma respeita diferentes visões, estruturas ministeriais, modelos de discipulado, formas de governo e estratégias de crescimento.",
  },
  {
    number: "08",
    title: "Toda função precisa fortalecer um pilar",
    description:
      "Cada funcionalidade deve fortalecer administração, pastoreio, discipulado, desenvolvimento espiritual, comunicação, serviço, formação de líderes ou crescimento da igreja.",
  },
  {
    number: "09",
    title: "O sistema cresce com a igreja",
    description:
      "Uma igreja pequena deve começar com simplicidade, enquanto igrejas maiores precisam escalar para múltiplas unidades, milhares de pessoas e estruturas mais complexas.",
  },
  {
    number: "10",
    title: "Pessoas estão no centro",
    description:
      "Tecnologia, processos, relatórios e módulos são meios. O objetivo final é ajudar pessoas a crescer, servir, liderar e cumprir seu chamado.",
  },
];

const journey = [
  {
    step: "Conhecer",
    description:
      "Primeiro contato, visitantes, eventos, decisões e integração inicial.",
  },
  {
    step: "Conectar",
    description:
      "Pequenos grupos, relacionamentos, comunicação e pertencimento.",
  },
  {
    step: "Crescer",
    description:
      "Discipulado, cursos, acompanhamento e desenvolvimento espiritual.",
  },
  {
    step: "Descobrir",
    description:
      "Dons, habilidades, paixões, experiências e descoberta do chamado.",
  },
  {
    step: "Servir",
    description:
      "Ministérios, voluntariado, equipes, escalas e desenvolvimento prático.",
  },
  {
    step: "Liderar",
    description:
      "Formação, mentoria, supervisão, cuidado e desenvolvimento de pessoas.",
  },
  {
    step: "Multiplicar",
    description:
      "Novos líderes, novos grupos, evangelismo e crescimento saudável.",
  },
];

const decisions = [
  {
    code: "DEC-001",
    title: "Pessoa é a entidade central",
    description:
      "O conceito principal do sistema será Pessoa, e não Membro. Uma mesma pessoa pode ser visitante, discípulo, voluntário, líder, pastor, aluno ou responsável por uma criança ao longo de sua jornada.",
  },
  {
    code: "DEC-002",
    title: "A jornada é mais importante que os módulos",
    description:
      "Os módulos continuarão existindo, mas serão apresentados como ferramentas que ajudam pessoas e líderes a avançarem em uma jornada.",
  },
  {
    code: "DEC-003",
    title: "A terminologia será personalizável",
    description:
      "Cada igreja poderá escolher como chama pequenos grupos, cultos, líderes, ministérios, contribuições e outras estruturas.",
  },
  {
    code: "DEC-004",
    title: "Descoberta do Chamado é maior que o teste de dons",
    description:
      "O teste de dons será uma ferramenta dentro de uma experiência mais ampla, envolvendo habilidades, paixões, personalidade, experiências, acompanhamento e oportunidades de serviço.",
  },
  {
    code: "DEC-005",
    title: "IA apoia pessoas, não substitui pessoas",
    description:
      "Recomendações e análises sempre deverão preservar o papel da liderança, o cuidado humano, a privacidade e o discernimento pastoral.",
  },
];

const upcomingDocuments = [
  "Manifesto do Meu Chamado",
  "Arquitetura conceitual dos domínios",
  "Mapa completo das jornadas",
  "Roadmap do MVP às versões futuras",
  "Backlog mestre priorizado",
  "Padrões de experiência e acessibilidade",
  "Modelo de negócio e monetização",
  "Registro de decisões de produto e arquitetura",
];

function BrandMark() {
  return (
    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#0B1B32] text-[#C89B3C]">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="h-5 w-5"
      >
        <path
          d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1.5-3-1.5 1.5-3 3.5-3 5.5a5 5 0 0 0 10 0c0-1.66-.67-3-2-4 .5 1.5-.5 3-2 4"
          fill="currentColor"
        />
      </svg>
    </div>
  );
}

function SectionTitle({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="max-w-3xl">
      <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#8B6A24]">
        {eyebrow}
      </p>

      <h2 className="mt-3 text-3xl font-black tracking-tight text-[#0B1B32] sm:text-4xl">
        {title}
      </h2>

      {description && (
        <p className="mt-4 text-base leading-8 text-[#0B1B32]/75">{description}</p>
      )}
    </div>
  );
}

export default function FundacaoPage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F7F2E8] text-[#0B1B32]">
      <header className="sticky top-0 z-50 border-b border-[#0B1B32]/10 bg-[#F7F2E8]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-4 py-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-3">
            <BrandMark />

            <div>
              <span className="block text-base font-black tracking-tight text-[#0B1B32]">
                Meu Chamado
              </span>

              <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-[#0B1B32]/55">
                Fundação do produto
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-5 text-sm font-bold text-[#0B1B32]/75 md:flex">
            <a href="#fundacao" className="transition hover:text-[#0B1B32]">
              Fundação
            </a>
            <a href="#constituicao" className="transition hover:text-[#0B1B32]">
              Constituição
            </a>
            <a href="#jornada" className="transition hover:text-[#0B1B32]">
              Jornada
            </a>
            <a href="#decisoes" className="transition hover:text-[#0B1B32]">
              Decisões
            </a>
          </nav>

          <Link
            href="/"
            className="rounded-xl border border-[#0B1B32]/15 bg-[#FFFCF7] px-4 py-2 text-sm font-extrabold text-[#0B1B32] transition hover:border-[#0B1B32]/30 hover:bg-white"
          >
            Voltar ao início
          </Link>
        </div>
      </header>

      <main>
        <section
          id="fundacao"
          className="relative overflow-hidden bg-[#0B1B32] text-white"
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(200,155,60,0.22),_transparent_38%)]" />

          <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 sm:py-28 lg:grid-cols-[1.2fr_0.8fr] lg:px-8">
            <div>
              <span className="inline-flex rounded-full border border-[#C89B3C]/35 bg-[#C89B3C]/12 px-4 py-2 text-xs font-extrabold uppercase tracking-[0.22em] text-[#C89B3C]">
                Projeto Gênesis
              </span>

              <h1 className="mt-7 max-w-4xl text-4xl font-black tracking-tight sm:text-6xl">
                Desenvolvendo pessoas para cumprir o seu chamado.
              </h1>

              <p className="mt-7 max-w-3xl text-lg leading-9 text-white/75">
                O Meu Chamado é uma plataforma de desenvolvimento ministerial
                criada para ajudar igrejas a acompanhar pessoas desde o
                primeiro contato até a formação de novos líderes.
              </p>

              <div className="mt-9 flex flex-wrap gap-3">
                <a
                  href="#carta"
                  className="rounded-xl bg-[#C89B3C] px-5 py-3 text-sm font-extrabold text-[#0B1B32] transition hover:bg-[#d8ad50]"
                >
                  Ler a Carta de Fundação
                </a>

                <a
                  href="#constituicao"
                  className="rounded-xl border border-white/20 bg-white/8 px-5 py-3 text-sm font-extrabold text-white transition hover:bg-white/15"
                >
                  Conhecer os princípios
                </a>
              </div>
            </div>

            <aside className="rounded-3xl border border-white/12 bg-white/8 p-7 backdrop-blur sm:p-9">
              <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#C89B3C]">
                Estrela-guia
              </p>

              <p className="mt-5 text-2xl font-black leading-tight">
                Como sabemos que o Meu Chamado está cumprindo sua missão?
              </p>

              <p className="mt-5 leading-8 text-white/75">
                Quando mais pessoas estiverem crescendo espiritualmente,
                servindo, liderando e formando novos líderes com o apoio da
                plataforma.
              </p>

              <div className="mt-8 border-t border-white/12 pt-7">
                <p className="text-sm font-bold text-white/60">
                  Categoria do produto
                </p>

                <p className="mt-2 text-lg font-extrabold text-white">
                  Plataforma de Desenvolvimento Ministerial
                </p>
              </div>
            </aside>
          </div>
        </section>

        <section id="carta" className="bg-[#FFFCF7] py-20 sm:py-28">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <SectionTitle
              eyebrow="01 — Carta de Fundação"
              title="Por que o Meu Chamado existe"
              description="A carta que orienta a construção do produto, suas prioridades e seu compromisso com igrejas, líderes e pessoas."
            />

            <div className="mt-10 rounded-3xl border border-[#0B1B32]/12 bg-[#F7F2E8] p-7 sm:p-10">
              <div className="space-y-5 text-lg leading-9 text-[#0B1B32]/85">
                <p>
                  O Meu Chamado nasceu da convicção de que a tecnologia deve
                  servir à missão da igreja, e não substituí-la.
                </p>

                <p>
                  Acreditamos que administrar pessoas é importante, mas
                  desenvolver pessoas é essencial.
                </p>

                <p>
                  Por isso, o Meu Chamado não será apenas um software de gestão
                  eclesiástica. Será uma plataforma criada para acompanhar a
                  jornada de cada pessoa, desde o primeiro contato com a igreja
                  até a formação de novos líderes.
                </p>

                <p>
                  Cada funcionalidade deverá contribuir para fortalecer
                  igrejas, capacitar líderes, desenvolver discípulos e ajudar
                  pessoas a descobrirem e cumprirem o propósito que Deus tem
                  para suas vidas.
                </p>

                <p>
                  A tecnologia nunca será o centro do produto. O centro sempre
                  será a pessoa.
                </p>

                <p>
                  Toda decisão deverá respeitar a identidade de cada igreja,
                  adaptando-se à sua cultura, linguagem e forma de organização.
                </p>

                <p>
                  O Meu Chamado será desenvolvido com simplicidade, excelência,
                  segurança e propósito.
                </p>

                <p>
                  Não buscamos construir o software com mais funcionalidades.
                  Buscamos construir a plataforma que mais contribui para o
                  crescimento saudável das igrejas e para o desenvolvimento
                  espiritual e ministerial das pessoas.
                </p>

                <p className="font-extrabold text-[#0B1B32]">
                  Nosso compromisso é servir a Igreja de Cristo com tecnologia
                  que aproxima, organiza, fortalece e desenvolve.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="border-y border-[#0B1B32]/10 bg-[#F7F2E8] py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <SectionTitle
              eyebrow="02 — Identidade"
              title="Missão, visão e propósito"
              description="Três elementos complementares que direcionam o produto e ajudam a avaliar cada decisão futura."
            />

            <div className="mt-10 grid gap-5 lg:grid-cols-3">
              <article className="rounded-3xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-7">
                <span className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
                  Propósito
                </span>

                <h3 className="mt-4 text-2xl font-black text-[#0B1B32]">
                  Desenvolver pessoas para cumprir o seu chamado.
                </h3>

                <p className="mt-4 leading-7 text-[#0B1B32]/75">
                  A razão permanente de existência do Meu Chamado.
                </p>
              </article>

              <article className="rounded-3xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-7">
                <span className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
                  Missão
                </span>

                <h3 className="mt-4 text-2xl font-black text-[#0B1B32]">
                  Capacitar igrejas a desenvolver pessoas, formar líderes e
                  cumprir sua missão por meio da tecnologia.
                </h3>
              </article>

              <article className="rounded-3xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-7">
                <span className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
                  Visão
                </span>

                <h3 className="mt-4 text-2xl font-black text-[#0B1B32]">
                  Ser a principal plataforma de desenvolvimento ministerial
                  para igrejas no Brasil e, futuramente, no mundo.
                </h3>
              </article>
            </div>
          </div>
        </section>

        <section className="bg-[#FFFCF7] py-20 sm:py-28">
          <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
            <div>
              <SectionTitle
                eyebrow="03 — O que somos"
                title="Uma plataforma centrada na jornada"
              />

              <p className="mt-6 leading-8 text-[#0B1B32]/75">
                O Meu Chamado integra gestão, discipulado, pastoreio, formação
                de líderes, serviço ministerial e inteligência artificial em
                uma única experiência.
              </p>

              <div className="mt-8 rounded-3xl bg-[#0B1B32] p-7 text-white">
                <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#C89B3C]">
                  Promessa do produto
                </p>

                <p className="mt-4 text-2xl font-black leading-tight">
                  Ajudar igrejas a acompanhar a jornada de cada pessoa, da
                  primeira visita à formação de novos líderes.
                </p>
              </div>
            </div>

            <div>
              <SectionTitle
                eyebrow="04 — O que não somos"
                title="Limites que protegem nossa identidade"
              />

              <ul className="mt-8 space-y-3">
                {[
                  "Não somos apenas um cadastro de membros.",
                  "Não somos apenas um ERP para igrejas.",
                  "Não somos apenas um sistema financeiro.",
                  "Não somos apenas um aplicativo de escalas.",
                  "Não substituímos pastores, líderes ou relacionamentos.",
                  "Não impomos a cultura de uma igreja sobre outra.",
                  "Não medimos sucesso apenas por números administrativos.",
                  "Não adicionamos funcionalidades sem propósito.",
                ].map((item) => (
                  <li
                    key={item}
                    className="flex gap-3 rounded-2xl border border-[#0B1B32]/12 bg-[#F7F2E8] p-4"
                  >
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0B1B32] text-xs font-black text-[#C89B3C]">
                      ×
                    </span>

                    <span className="font-semibold leading-6 text-[#0B1B32]/85">
                      {item}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section
          id="constituicao"
          className="border-y border-[#0B1B32]/10 bg-[#F7F2E8] py-20 sm:py-28"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <SectionTitle
              eyebrow="05 — Constituição"
              title="Os dez princípios fundamentais"
              description="Toda funcionalidade, tela, integração ou decisão de negócio deverá respeitar estes princípios."
            />

            <div className="mt-12 grid gap-5 md:grid-cols-2">
              {principles.map((principle) => (
                <article
                  key={principle.number}
                  className="rounded-3xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 sm:p-7"
                >
                  <div className="flex items-start gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0B1B32] text-sm font-black text-[#C89B3C]">
                      {principle.number}
                    </span>

                    <div>
                      <h3 className="text-xl font-black text-[#0B1B32]">
                        {principle.title}
                      </h3>

                      <p className="mt-3 leading-7 text-[#0B1B32]/75">
                        {principle.description}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="jornada" className="bg-[#FFFCF7] py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <SectionTitle
              eyebrow="06 — Jornada"
              title="Do primeiro contato à multiplicação"
              description="As etapas são uma referência conceitual. Cada igreja poderá configurar seus próprios nomes, processos e critérios."
            />

            <div className="mt-12 grid gap-4 lg:grid-cols-7">
              {journey.map((item, index) => (
                <article
                  key={item.step}
                  className="relative rounded-3xl border border-[#0B1B32]/12 bg-[#F7F2E8] p-5"
                >
                  <span className="text-xs font-black text-[#C89B3C]">
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <h3 className="mt-3 text-lg font-black text-[#0B1B32]">
                    {item.step}
                  </h3>

                  <p className="mt-3 text-sm leading-6 text-[#0B1B32]/75">
                    {item.description}
                  </p>
                </article>
              ))}
            </div>

            <div className="mt-8 rounded-3xl border border-[#C89B3C]/35 bg-[#C89B3C]/12 p-6 sm:p-8">
              <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-[#8B6A24]">
                Regra de adaptação
              </p>

              <p className="mt-3 text-lg font-bold leading-8 text-[#0B1B32]">
                A igreja poderá chamar seus pequenos grupos de Células, Lifes,
                Life Groups, PGs, Clãs, Grupos de Comunhão ou utilizar qualquer
                outra nomenclatura própria.
              </p>
            </div>
          </div>
        </section>

        <section
          id="decisoes"
          className="border-y border-[#0B1B32]/10 bg-[#0B1B32] py-20 text-white sm:py-28"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#C89B3C]">
                07 — Registro de decisões
              </p>

              <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
                Decisões que já fazem parte da arquitetura
              </h2>

              <p className="mt-4 text-base leading-8 text-white/75">
                Este registro preserva o motivo das decisões e evita que o
                produto perca sua identidade conforme crescer.
              </p>
            </div>

            <div className="mt-12 grid gap-5 lg:grid-cols-2">
              {decisions.map((decision) => (
                <article
                  key={decision.code}
                  className="rounded-3xl border border-white/12 bg-white/8 p-6"
                >
                  <span className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#C89B3C]">
                    {decision.code}
                  </span>

                  <h3 className="mt-3 text-xl font-black">
                    {decision.title}
                  </h3>

                  <p className="mt-3 leading-7 text-white/75">
                    {decision.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-[#FFFCF7] py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <SectionTitle
              eyebrow="08 — Próximas entregas"
              title="A Fundação continuará crescendo"
              description="Esta página é o início de uma documentação viva, que será ampliada conforme as decisões forem formalizadas."
            />

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {upcomingDocuments.map((document, index) => (
                <article
                  key={document}
                  className="rounded-2xl border border-[#0B1B32]/12 bg-[#F7F2E8] p-5"
                >
                  <span className="text-xs font-black text-[#C89B3C]">
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <h3 className="mt-3 font-extrabold leading-6 text-[#0B1B32]">
                    {document}
                  </h3>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-[#C89B3C] py-16">
          <div className="mx-auto max-w-5xl px-4 text-center sm:px-6 lg:px-8">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#0B1B32]/75">
              Nosso compromisso
            </p>

            <p className="mt-4 text-3xl font-black tracking-tight text-[#0B1B32] sm:text-4xl">
              Pessoas antes de processos. Desenvolvimento antes de
              administração. Propósito antes de funcionalidades.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#0B1B32]/10 bg-[#FFFCF7]">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-[#0B1B32]/70 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div className="flex items-center gap-3">
            <BrandMark />

            <div>
              <p className="font-extrabold text-[#0B1B32]">Meu Chamado</p>
              <p>Desenvolvendo pessoas para cumprir o seu chamado.</p>
            </div>
          </div>

          <p>© {new Date().getFullYear()} Meu Chamado.</p>
        </div>
      </footer>
    </div>
  );
}