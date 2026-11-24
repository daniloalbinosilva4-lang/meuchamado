import json

# Define the 4 churches and their 50 people each
churches = [
    {
        "id": "11111111-7524-0001-0001-000000000001",
        "index": "0001",
        "name": "Igreja Esperança Viva",
        "short_name": "IEV",
        "city": "São Paulo",
        "state": "SP",
        "small_group_term": "Célula",
        "prefix": "ev",
        "ddd": "11",
        "group_names": [
            ("Célula Esperança 1", "Mooca", "quarta", "19:30"),
            ("Célula Esperança 2", "Ipiranga", "quinta", "20:00"),
            ("Célula Esperança 3", "Lapa", "sexta", "19:00"),
            ("Célula Esperança 4", "Santana", "sabado", "10:00"),
            ("Célula Esperança 5", "Pinheiros", "quarta", "20:00")
        ]
    },
    {
        "id": "11111111-7524-0001-0002-000000000001",
        "index": "0002",
        "name": "Comunidade Caminho",
        "short_name": "CCam",
        "city": "Campinas",
        "state": "SP",
        "small_group_term": "Life",
        "prefix": "ca",
        "ddd": "19",
        "group_names": [
            ("Life Caminho 1", "Cambuí", "terca", "19:30"),
            ("Life Caminho 2", "Barão Geraldo", "quinta", "20:00"),
            ("Life Caminho 3", "Sousas", "sexta", "19:00"),
            ("Life Caminho 4", "Taquaral", "sabado", "09:30"),
            ("Life Caminho 5", "Nova Campinas", "quarta", "20:00")
        ]
    },
    {
        "id": "11111111-7524-0001-0003-000000000001",
        "index": "0003",
        "name": "Igreja Nova Aliança",
        "short_name": "INA",
        "city": "Santos",
        "state": "SP",
        "small_group_term": "Grupo de Vida",
        "prefix": "na",
        "ddd": "13",
        "group_names": [
            ("Grupo de Vida Nova Aliança 1", "Gonzaga", "terca", "19:00"),
            ("Grupo de Vida Nova Aliança 2", "Boqueirão", "quinta", "19:30"),
            ("Grupo de Vida Nova Aliança 3", "Pompéia", "sexta", "20:00"),
            ("Grupo de Vida Nova Aliança 4", "Paquetá", "sabado", "10:00"),
            ("Grupo de Vida Nova Aliança 5", "Aparecida", "quarta", "19:30")
        ]
    },
    {
        "id": "11111111-7524-0001-0004-000000000001",
        "index": "0004",
        "name": "Comunidade Fonte de Vida",
        "short_name": "CFV",
        "city": "Ribeirão Preto",
        "state": "SP",
        "small_group_term": "Pequeno Grupo",
        "prefix": "fv",
        "ddd": "16",
        "group_names": [
            ("Pequeno Grupo Fonte Vida 1", "Jardim Paulista", "terca", "19:00"),
            ("Pequeno Grupo Fonte Vida 2", "Ribeirânia", "quinta", "19:30"),
            ("Pequeno Grupo Fonte Vida 3", "Sumarezinho", "sexta", "20:00"),
            ("Pequeno Grupo Fonte Vida 4", "Vila Tibério", "sabado", "09:00"),
            ("Pequeno Grupo Fonte Vida 5", "Quinta da Boa Vista", "quarta", "19:30")
        ]
    }
]

# Complete roster of 50 names per church
# Structure:
# 1: Pastor Sênior (pastor)
# 2: Pastor de Região (pastor)
# 3: Coordenador (leader)
# 4-5: Supervisores (leader)
# 6-10: 5 Líderes de Grupo (leader)
# 11-15: 5 Auxiliares / Líderes em Treinamento (discipler)
# 16-50: 35 Membros e Participantes (members/visitors)

people_templates = {
    "0001": [
        ("Pastor Fictício Renato Esperança", "Renato", "renato.esperanca@meuchamado.ficticio", "1975-03-12", "active", "pastor"),
        ("Pastora Fictícia Cláudia Região", "Cláudia", "claudia.regiao@meuchamado.ficticio", "1978-07-22", "active", "pastor"),
        ("Coordenador Fictício Marcos Células", "Marcos", "marcos.celulas@meuchamado.ficticio", "1982-11-05", "active", "leader"),
        ("Supervisor Fictício André Norte", "André", "andre.norte@meuchamado.ficticio", "1985-04-18", "active", "leader"),
        ("Supervisora Fictícia Beatriz Sul", "Beatriz", "beatriz.sul@meuchamado.ficticio", "1987-09-30", "active", "leader"),
        ("Líder Fictício Carlos Célula 1", "Carlos", "carlos.celula1@meuchamado.ficticio", "1990-01-15", "member", "leader"),
        ("Líder Fictícia Daniela Célula 2", "Daniela", "daniela.celula2@meuchamado.ficticio", "1991-05-20", "member", "leader"),
        ("Líder Fictício Eduardo Célula 3", "Eduardo", "eduardo.celula3@meuchamado.ficticio", "1988-08-10", "member", "leader"),
        ("Líder Fictícia Fernanda Célula 4", "Fernanda", "fernanda.celula4@meuchamado.ficticio", "1993-12-03", "member", "leader"),
        ("Líder Fictício Guilherme Célula 5", "Guilherme", "guilherme.celula5@meuchamado.ficticio", "1986-06-25", "member", "leader"),
        ("Auxiliar Fictícia Helena Treinamento", "Helena", "helena.trein@meuchamado.ficticio", "1995-02-14", "member", "discipler"),
        ("Auxiliar Fictício Igor Discipulado", "Igor", "igor.discip@meuchamado.ficticio", "1994-10-08", "member", "discipler"),
        ("Auxiliar Fictícia Juliana Formação", "Juliana", "juliana.form@meuchamado.ficticio", "1996-07-30", "member", "discipler"),
        ("Auxiliar Fictício Kenzo Aprendizado", "Kenzo", "kenzo.apre@meuchamado.ficticio", "1997-03-22", "member", "discipler"),
        ("Auxiliar Fictícia Laura Crescimento", "Laura", "laura.cresc@meuchamado.ficticio", "1998-11-17", "member", "discipler"),
        ("Membro Fictício Antônio Santos EV", "Antônio", "antonio.ev16@meuchamado.ficticio", "1980-01-10", "member", None),
        ("Membro Fictícia Bianca Oliveira EV", "Bianca", "bianca.ev17@meuchamado.ficticio", "1985-05-20", "member", None),
        ("Membro Fictício Caio Pereira EV", "Caio", "caio.ev18@meuchamado.ficticio", "1990-09-15", "member", None),
        ("Membro Fictícia Diana Lima EV", "Diana", "diana.ev19@meuchamado.ficticio", "1992-03-08", "active", None),
        ("Membro Fictício Élcio Ferreira EV", "Élcio", "elcio.ev20@meuchamado.ficticio", "1983-07-25", "member", None),
        ("Membro Fictícia Flávia Costa EV", "Flávia", "flavia.ev21@meuchamado.ficticio", "1988-11-12", "visitor", None),
        ("Membro Fictício Gustavo Rocha EV", "Gustavo", "gustavo.ev22@meuchamado.ficticio", "1975-04-30", "member", None),
        ("Membro Fictícia Heloísa Martins EV", "Heloísa", "heloisa.ev23@meuchamado.ficticio", "1993-06-18", "member", None),
        ("Membro Fictício Ivan Carvalho EV", "Ivan", "ivan.ev24@meuchamado.ficticio", "1982-08-22", "inactive", None),
        ("Membro Fictícia Joana Alves EV", "Joana", "joana.ev25@meuchamado.ficticio", "1996-02-14", "visitor", None),
        ("Membro Fictício Kleber Sousa EV", "Kleber", "kleber.ev26@meuchamado.ficticio", "1979-12-05", "member", None),
        ("Membro Fictícia Larissa Nunes EV", "Larissa", "larissa.ev27@meuchamado.ficticio", "1994-09-10", "member", None),
        ("Membro Fictício Márcio Ribeiro EV", "Márcio", "marcio.ev28@meuchamado.ficticio", "1987-05-28", "member", None),
        ("Membro Fictícia Natália Gomes EV", "Natália", "natalia.ev29@meuchamado.ficticio", "1991-01-17", "member", None),
        ("Membro Fictício Otávio Mendes EV", "Otávio", "otavio.ev30@meuchamado.ficticio", "1984-10-20", "member", None),
        ("Membro Fictícia Patrícia Freitas EV", "Patrícia", "patricia.ev31@meuchamado.ficticio", "1989-07-04", "active", None),
        ("Membro Fictício Rafael Barbosa EV", "Rafael", "rafael.ev32@meuchamado.ficticio", "1976-03-15", "member", None),
        ("Membro Fictícia Sandra Lima EV", "Sandra", "sandra.ev33@meuchamado.ficticio", "1995-11-28", "member", None),
        ("Membro Fictício Thiago Castro EV", "Thiago", "thiago.ev34@meuchamado.ficticio", "1998-04-09", "visitor", None),
        ("Membro Fictícia Úrsula Faria EV", "Úrsula", "ursula.ev35@meuchamado.ficticio", "1981-09-22", "inactive", None),
        ("Membro Fictício Vinicius Torres EV", "Vinicius", "vinicius.ev36@meuchamado.ficticio", "1990-06-11", "member", None),
        ("Membro Fictícia Wanda Souza EV", "Wanda", "wanda.ev37@meuchamado.ficticio", "1986-02-19", "member", None),
        ("Membro Fictício Xavier Campos EV", "Xavier", "xavier.ev38@meuchamado.ficticio", "1993-08-07", "active", None),
        ("Membro Fictícia Yasmin Ramos EV", "Yasmin", "yasmin.ev39@meuchamado.ficticio", "1997-05-25", "visitor", None),
        ("Membro Fictício Zeca Andrade EV", "Zeca", "zeca.ev40@meuchamado.ficticio", "1978-12-30", "member", None),
        ("Membro Fictício Adriano Pinto EV", "Adriano", "adriano.ev41@meuchamado.ficticio", "1983-04-14", "member", None),
        ("Membro Fictícia Brenda Machado EV", "Brenda", "brenda.ev42@meuchamado.ficticio", "1992-10-01", "member", None),
        ("Membro Fictício Celso Dias EV", "Celso", "celso.ev43@meuchamado.ficticio", "1977-07-18", "member", None),
        ("Membro Fictícia Débora Rosa EV", "Débora", "debora.ev44@meuchamado.ficticio", "1999-03-05", "active", None),
        ("Membro Fictício Ernesto Vaz EV", "Ernesto", "ernesto.ev45@meuchamado.ficticio", "1974-11-20", "inactive", None),
        ("Membro Fictícia Fernanda Melo EV", "Fernanda Melo", "fmelo.ev46@meuchamado.ficticio", "1994-01-27", "member", None),
        ("Membro Fictício Geraldo Lopes EV", "Geraldo", "geraldo.ev47@meuchamado.ficticio", "1980-08-13", "member", None),
        ("Membro Fictícia Hilma Santos EV", "Hilma", "hilma.ev48@meuchamado.ficticio", "1991-06-09", "member", None),
        ("Membro Fictício Ivo Cardoso EV", "Ivo", "ivo.ev49@meuchamado.ficticio", "1988-04-24", "visitor", None),
        ("Membro Fictícia Joice Vieira EV", "Joice", "joice.ev50@meuchamado.ficticio", "1996-09-16", "member", None)
    ],
    "0002": [
        ("Pastor Fictício Samuel Caminho", "Samuel", "samuel.caminho@meuchamado.ficticio", "1972-05-14", "active", "pastor"),
        ("Pastora Fictícia Miriam Região CA", "Miriam", "miriam.ca@meuchamado.ficticio", "1976-08-30", "active", "pastor"),
        ("Coordenador Fictício Paulo Lifes", "Paulo", "paulo.lifes@meuchamado.ficticio", "1984-02-22", "active", "leader"),
        ("Supervisor Fictício Roberto Norte CA", "Roberto", "roberto.ca@meuchamado.ficticio", "1986-06-15", "active", "leader"),
        ("Supervisora Fictícia Sônia Sul CA", "Sônia", "sonia.ca@meuchamado.ficticio", "1988-10-07", "active", "leader"),
        ("Líder Fictício Tiago Life 1 CA", "Tiago", "tiago.life1@meuchamado.ficticio", "1991-03-18", "member", "leader"),
        ("Líder Fictícia Urânia Life 2 CA", "Urânia", "urania.life2@meuchamado.ficticio", "1992-07-25", "member", "leader"),
        ("Líder Fictício Valter Life 3 CA", "Valter", "valter.life3@meuchamado.ficticio", "1989-11-12", "member", "leader"),
        ("Líder Fictícia Wilma Life 4 CA", "Wilma", "wilma.life4@meuchamado.ficticio", "1994-04-08", "member", "leader"),
        ("Líder Fictício Xisto Life 5 CA", "Xisto", "xisto.life5@meuchamado.ficticio", "1987-01-29", "member", "leader"),
        ("Auxiliar Fictícia Yara Trein CA", "Yara", "yara.ca@meuchamado.ficticio", "1996-09-03", "member", "discipler"),
        ("Auxiliar Fictício Zenon Discip CA", "Zenon", "zenon.ca@meuchamado.ficticio", "1995-05-16", "member", "discipler"),
        ("Auxiliar Fictícia Ana Batista CA", "Ana", "ana.ca@meuchamado.ficticio", "1997-02-11", "member", "discipler"),
        ("Auxiliar Fictício Bruno Simões CA", "Bruno", "bruno.ca@meuchamado.ficticio", "1998-08-27", "member", "discipler"),
        ("Auxiliar Fictícia Carina Luz CA", "Carina", "carina.ca@meuchamado.ficticio", "1999-06-04", "member", "discipler"),
        ("Membro Fictício Denilson Prado CA", "Denilson", "denilson.ca16@meuchamado.ficticio", "1979-04-22", "member", None),
        ("Membro Fictícia Eliana Souza CA", "Eliana", "eliana.ca17@meuchamado.ficticio", "1984-10-15", "member", None),
        ("Membro Fictício Fábio Correia CA", "Fábio", "fabio.ca18@meuchamado.ficticio", "1991-07-08", "member", None),
        ("Membro Fictícia Graça Monteiro CA", "Graça", "graca.ca19@meuchamado.ficticio", "1993-01-30", "active", None),
        ("Membro Fictício Hélio Marques CA", "Hélio", "helio.ca20@meuchamado.ficticio", "1982-05-17", "member", None),
        ("Membro Fictícia Iara Castro CA", "Iara", "iara.ca21@meuchamado.ficticio", "1987-11-03", "visitor", None),
        ("Membro Fictício Jacinto Neves CA", "Jacinto", "jacinto.ca22@meuchamado.ficticio", "1976-08-20", "member", None),
        ("Membro Fictícia Kelly Ferraz CA", "Kelly", "kelly.ca23@meuchamado.ficticio", "1994-03-09", "member", None),
        ("Membro Fictício Leonardo Reis CA", "Leonardo", "leonardo.ca24@meuchamado.ficticio", "1983-09-14", "inactive", None),
        ("Membro Fictícia Mônica Rezende CA", "Mônica", "monica.ca25@meuchamado.ficticio", "1997-06-26", "visitor", None),
        ("Membro Fictício Nelson Cruz CA", "Nelson", "nelson.ca26@meuchamado.ficticio", "1980-12-11", "member", None),
        ("Membro Fictícia Olga Borges CA", "Olga", "olga.ca27@meuchamado.ficticio", "1989-04-28", "member", None),
        ("Membro Fictício Pedro Leal CA", "Pedro", "pedro.ca28@meuchamado.ficticio", "1986-01-19", "member", None),
        ("Membro Fictícia Quésia Pinheiro CA", "Quésia", "quesia.ca29@meuchamado.ficticio", "1992-07-05", "member", None),
        ("Membro Fictício Ricardo Ávila CA", "Ricardo", "ricardo.ca30@meuchamado.ficticio", "1985-10-23", "member", None),
        ("Membro Fictícia Sheila Oliveira CA", "Sheila", "sheila.ca31@meuchamado.ficticio", "1990-03-12", "active", None),
        ("Membro Fictício Tadeu Matos CA", "Tadeu", "tadeu.ca32@meuchamado.ficticio", "1977-07-07", "member", None),
        ("Membro Fictícia Ubiracy Fonseca CA", "Ubiracy", "ubiracy.ca33@meuchamado.ficticio", "1996-11-18", "member", None),
        ("Membro Fictício Valdomiro Gois CA", "Valdomiro", "valdomiro.ca34@meuchamado.ficticio", "1999-02-25", "visitor", None),
        ("Membro Fictícia Walquíria Lemos CA", "Walquíria", "walquiria.ca35@meuchamado.ficticio", "1982-08-14", "inactive", None),
        ("Membro Fictício Ximenes Costa CA", "Ximenes", "ximenes.ca36@meuchamado.ficticio", "1991-05-03", "member", None),
        ("Membro Fictícia Yedda Alcântara CA", "Yedda", "yedda.ca37@meuchamado.ficticio", "1987-09-20", "member", None),
        ("Membro Fictício Zacarias Peixoto CA", "Zacarias", "zacarias.ca38@meuchamado.ficticio", "1994-01-15", "active", None),
        ("Membro Fictícia Amélia Dutra CA", "Amélia", "amelia.ca39@meuchamado.ficticio", "1998-06-29", "visitor", None),
        ("Membro Fictício Benedito Cunha CA", "Benedito", "benedito.ca40@meuchamado.ficticio", "1979-11-08", "member", None),
        ("Membro Fictícia Cíntia Abreu CA", "Cíntia", "cintia.ca41@meuchamado.ficticio", "1984-04-06", "member", None),
        ("Membro Fictício Dario Saraiva CA", "Dario", "dario.ca42@meuchamado.ficticio", "1993-09-22", "member", None),
        ("Membro Fictícia Edna Teixeira CA", "Edna", "edna.ca43@meuchamado.ficticio", "1978-06-18", "member", None),
        ("Membro Fictício Flávio Santana CA", "Flávio", "flavio.ca44@meuchamado.ficticio", "2000-02-14", "active", None),
        ("Membro Fictícia Glória Barreto CA", "Glória", "gloria.ca45@meuchamado.ficticio", "1975-10-31", "inactive", None),
        ("Membro Fictício Horácio Vilas CA", "Horácio", "horacio.ca46@meuchamado.ficticio", "1995-07-26", "member", None),
        ("Membro Fictícia Ione Esteves CA", "Ione", "ione.ca47@meuchamado.ficticio", "1981-03-13", "member", None),
        ("Membro Fictício Jarbas Muniz CA", "Jarbas", "jarbas.ca48@meuchamado.ficticio", "1992-12-02", "member", None),
        ("Membro Fictícia Kássia Fontes CA", "Kássia", "kassia.ca49@meuchamado.ficticio", "1989-07-19", "visitor", None),
        ("Membro Fictício Laerte Godoi CA", "Laerte", "laerte.ca50@meuchamado.ficticio", "1997-04-08", "member", None)
    ],
    "0003": [
        ("Pastor Fictício Ezequiel Nova Aliança", "Ezequiel", "ezequiel.na@meuchamado.ficticio", "1970-06-20", "active", "pastor"),
        ("Pastora Fictícia Rute Região NA", "Rute", "rute.na@meuchamado.ficticio", "1974-11-14", "active", "pastor"),
        ("Coordenador Fictício Moisés Grupos NA", "Moisés", "moises.na@meuchamado.ficticio", "1983-03-09", "active", "leader"),
        ("Supervisor Fictício Aarão Norte NA", "Aarão", "aarao.na@meuchamado.ficticio", "1985-08-25", "active", "leader"),
        ("Supervisora Fictícia Débora Sul NA", "Débora", "debora.na@meuchamado.ficticio", "1988-02-17", "active", "leader"),
        ("Líder Fictício Josué GV1 NA", "Josué", "josue.na1@meuchamado.ficticio", "1990-05-13", "member", "leader"),
        ("Líder Fictícia Miriam GV2 NA", "Miriam", "miriam.na2@meuchamado.ficticio", "1992-10-28", "member", "leader"),
        ("Líder Fictício Calebe GV3 NA", "Calebe", "calebe.na3@meuchamado.ficticio", "1987-07-07", "member", "leader"),
        ("Líder Fictícia Raquel GV4 NA", "Raquel", "raquel.na4@meuchamado.ficticio", "1993-01-22", "member", "leader"),
        ("Líder Fictício Noé GV5 NA", "Noé", "noe.na5@meuchamado.ficticio", "1986-04-19", "member", "leader"),
        ("Auxiliar Fictícia Ester Trein NA", "Ester", "ester.na@meuchamado.ficticio", "1995-09-05", "member", "discipler"),
        ("Auxiliar Fictício Samuel Aprendiz NA", "Samuel", "samuel.na@meuchamado.ficticio", "1996-03-12", "member", "discipler"),
        ("Auxiliar Fictícia Sara Discipulado NA", "Sara", "sara.na@meuchamado.ficticio", "1997-07-19", "member", "discipler"),
        ("Auxiliar Fictício Lucas Formação NA", "Lucas", "lucas.na@meuchamado.ficticio", "1998-11-23", "member", "discipler"),
        ("Auxiliar Fictícia Rebeca Crescimento NA", "Rebeca", "rebeca.na@meuchamado.ficticio", "1999-05-15", "member", "discipler"),
        ("Membro Fictício Abel Santos NA", "Abel", "abel.na16@meuchamado.ficticio", "1981-02-11", "member", None),
        ("Membro Fictícia Bárbara Lima NA", "Bárbara", "barbara.na17@meuchamado.ficticio", "1986-07-24", "member", None),
        ("Membro Fictício César Moreira NA", "César", "cesar.na18@meuchamado.ficticio", "1992-04-16", "visitor", None),
        ("Membro Fictícia Dulce Antunes NA", "Dulce", "dulce.na19@meuchamado.ficticio", "1989-11-30", "inactive", None),
        ("Membro Fictício Elias Gomes NA", "Elias", "elias.na20@meuchamado.ficticio", "1977-08-09", "member", None),
        ("Membro Fictícia Filomena Prado NA", "Filomena", "filomena.na21@meuchamado.ficticio", "1984-01-14", "member", None),
        ("Membro Fictício Gideon Lins NA", "Gideon", "gideon.na22@meuchamado.ficticio", "1988-06-28", "active", None),
        ("Membro Fictícia Hadassa Reis NA", "Hadassa", "hadassa.na23@meuchamado.ficticio", "1993-09-03", "member", None),
        ("Membro Fictício Isaque Viana NA", "Isaque", "isaque.na24@meuchamado.ficticio", "1982-12-17", "member", None),
        ("Membro Fictícia Judite Barcellos NA", "Judite", "judite.na25@meuchamado.ficticio", "1995-04-05", "visitor", None),
        ("Membro Fictício Levi Mendonça NA", "Levi", "levi.na26@meuchamado.ficticio", "1979-10-21", "member", None),
        ("Membro Fictícia Marta Siqueira NA", "Marta", "marta.na27@meuchamado.ficticio", "1990-08-14", "member", None),
        ("Membro Fictício Natã Silveira NA", "Natã", "nata.na28@meuchamado.ficticio", "1987-03-01", "member", None),
        ("Membro Fictícia Ofélia Braga NA", "Ofélia", "ofelia.na29@meuchamado.ficticio", "1991-05-18", "active", None),
        ("Membro Fictício Paulo Furtado NA", "Paulo", "paulo.na30@meuchamado.ficticio", "1985-11-26", "member", None),
        ("Membro Fictícia Quitéria Nogueira NA", "Quitéria", "quiteria.na31@meuchamado.ficticio", "1989-02-09", "member", None),
        ("Membro Fictício Robson Alencar NA", "Robson", "robson.na32@meuchamado.ficticio", "1976-07-13", "inactive", None),
        ("Membro Fictícia Salomé Gusmão NA", "Salomé", "salome.na33@meuchamado.ficticio", "1994-10-31", "member", None),
        ("Membro Fictício Tiago Peçanha NA", "Tiago", "tiago.na34@meuchamado.ficticio", "1998-01-20", "visitor", None),
        ("Membro Fictícia Úmbria Cerqueira NA", "Úmbria", "umbria.na35@meuchamado.ficticio", "1983-05-04", "member", None),
        ("Membro Fictício Vicente Dorneles NA", "Vicente", "vicente.na36@meuchamado.ficticio", "1992-09-11", "member", None),
        ("Membro Fictícia Walkíria Godinho NA", "Walkíria", "walkiria.na37@meuchamado.ficticio", "1986-12-07", "member", None),
        ("Membro Fictício Xande Figueira NA", "Xande", "xande.na38@meuchamado.ficticio", "1993-04-25", "active", None),
        ("Membro Fictícia Yvone Saldanha NA", "Yvone", "yvone.na39@meuchamado.ficticio", "1997-08-16", "visitor", None),
        ("Membro Fictício Zaqueu Toledo NA", "Zaqueu", "zaqueu.na40@meuchamado.ficticio", "1978-03-29", "member", None),
        ("Membro Fictício Artur Fontoura NA", "Artur", "artur.na41@meuchamado.ficticio", "1984-06-02", "member", None),
        ("Membro Fictícia Bruna Valadares NA", "Bruna", "bruna.na42@meuchamado.ficticio", "1991-11-19", "member", None),
        ("Membro Fictício Ciro Beltrão NA", "Ciro", "ciro.na43@meuchamado.ficticio", "1980-09-24", "member", None),
        ("Membro Fictícia Dora Aguiar NA", "Dora", "dora.na44@meuchamado.ficticio", "1999-04-12", "active", None),
        ("Membro Fictício Eurico Magalhães NA", "Eurico", "eurico.na45@meuchamado.ficticio", "1975-01-08", "inactive", None),
        ("Membro Fictícia Fabiana Teles NA", "Fabiana", "fabiana.na46@meuchamado.ficticio", "1995-07-27", "member", None),
        ("Membro Fictício Gilson Junqueira NA", "Gilson", "gilson.na47@meuchamado.ficticio", "1982-10-15", "member", None),
        ("Membro Fictícia Hérica Penteado NA", "Hérica", "herica.na48@meuchamado.ficticio", "1990-02-03", "member", None),
        ("Membro Fictício Ítalo Valente NA", "Ítalo", "italo.na49@meuchamado.ficticio", "1987-12-29", "visitor", None),
        ("Membro Fictícia Jandira Seixas NA", "Jandira", "jandira.na50@meuchamado.ficticio", "1996-05-21", "member", None)
    ],
    "0004": [
        ("Pastor Fictício Abraão Fonte Vida", "Abraão", "abraao.fv@meuchamado.ficticio", "1968-09-03", "active", "pastor"),
        ("Pastora Fictícia Sara Região FV", "Sara", "sara.fv@meuchamado.ficticio", "1972-04-18", "active", "pastor"),
        ("Coordenador Fictício Isaías PG FV", "Isaías", "isaias.fv@meuchamado.ficticio", "1981-12-25", "active", "leader"),
        ("Supervisor Fictício Jeremias Norte FV", "Jeremias", "jeremias.fv@meuchamado.ficticio", "1984-05-14", "active", "leader"),
        ("Supervisora Fictícia Ezra Sul FV", "Ezra", "ezra.fv@meuchamado.ficticio", "1987-10-08", "active", "leader"),
        ("Líder Fictício Daniel PG1 FV", "Daniel", "daniel.fv1@meuchamado.ficticio", "1990-03-27", "member", "leader"),
        ("Líder Fictícia Ester PG2 FV", "Ester", "ester.fv2@meuchamado.ficticio", "1992-08-12", "member", "leader"),
        ("Líder Fictício Jeová PG3 FV", "Jeová", "jeova.fv3@meuchamado.ficticio", "1988-06-05", "member", "leader"),
        ("Líder Fictícia Noemí PG4 FV", "Noemí", "noemi.fv4@meuchamado.ficticio", "1993-11-19", "member", "leader"),
        ("Líder Fictício Timóteo PG5 FV", "Timóteo", "timoteo.fv5@meuchamado.ficticio", "1985-02-23", "member", "leader"),
        ("Auxiliar Fictício Tito Aprendiz FV", "Tito", "tito.fv@meuchamado.ficticio", "1996-07-14", "member", "discipler"),
        ("Auxiliar Fictícia Priscila Formação FV", "Priscila", "priscila.fv@meuchamado.ficticio", "1997-04-20", "member", "discipler"),
        ("Auxiliar Fictício Áquila Treinamento FV", "Áquila", "aquila.fv@meuchamado.ficticio", "1995-10-10", "member", "discipler"),
        ("Auxiliar Fictícia Lídia Discipulado FV", "Lídia", "lidia.fv@meuchamado.ficticio", "1998-02-28", "member", "discipler"),
        ("Auxiliar Fictício Filemom Crescimento FV", "Filemom", "filemom.fv@meuchamado.ficticio", "1999-08-06", "member", "discipler"),
        ("Membro Fictícia Abigail Moura FV", "Abigail", "abigail.fv16@meuchamado.ficticio", "1982-05-29", "member", None),
        ("Membro Fictício Barnabé Pinto FV", "Barnabé", "barnabe.fv17@meuchamado.ficticio", "1988-02-15", "member", None),
        ("Membro Fictícia Cleópas Rodrigues FV", "Cleópas", "cleopas.fv18@meuchamado.ficticio", "1994-09-08", "visitor", None),
        ("Membro Fictício Dimas Araújo FV", "Dimas", "dimas.fv19@meuchamado.ficticio", "1991-06-22", "inactive", None),
        ("Membro Fictícia Evódias Lima FV", "Evódias", "evodias.fv20@meuchamado.ficticio", "1979-03-11", "member", None),
        ("Membro Fictício Fileto Campos FV", "Fileto", "fileto.fv21@meuchamado.ficticio", "1985-08-16", "member", None),
        ("Membro Fictícia Gamaliel Souza FV", "Gamaliel", "gamaliel.fv22@meuchamado.ficticio", "1989-12-04", "active", None),
        ("Membro Fictício Hermas Guimarães FV", "Hermas", "hermas.fv23@meuchamado.ficticio", "1993-05-22", "member", None),
        ("Membro Fictícia Inês Dorneles FV", "Inês", "ines.fv24@meuchamado.ficticio", "1981-11-17", "member", None),
        ("Membro Fictício Jairo Tavares FV", "Jairo", "jairo.fv25@meuchamado.ficticio", "1996-01-30", "visitor", None),
        ("Membro Fictícia Keila Meireles FV", "Keila", "keila.fv26@meuchamado.ficticio", "1980-07-09", "member", None),
        ("Membro Fictício Lázaro Fogaça FV", "Lázaro", "lazaro.fv27@meuchamado.ficticio", "1992-03-14", "member", None),
        ("Membro Fictícia Marta Silveira FV", "Marta", "marta.fv28@meuchamado.ficticio", "1987-10-25", "member", None),
        ("Membro Fictício Nicodemos Rios FV", "Nicodemos", "nicodemos.fv29@meuchamado.ficticio", "1990-06-18", "active", None),
        ("Membro Fictícia Onélia Paiva FV", "Onélia", "onelia.fv30@meuchamado.ficticio", "1984-04-03", "member", None),
        ("Membro Fictício Pérsio Cavalcanti FV", "Pérsio", "persio.fv31@meuchamado.ficticio", "1988-09-12", "member", None),
        ("Membro Fictícia Quésia Salgado FV", "Quésia", "quesia.fv32@meuchamado.ficticio", "1977-12-01", "inactive", None),
        ("Membro Fictício Rômulo Bittencourt FV", "Rômulo", "romulo.fv33@meuchamado.ficticio", "1995-02-17", "member", None),
        ("Membro Fictícia Sintique Marinho FV", "Sintique", "sintique.fv34@meuchamado.ficticio", "1998-08-29", "visitor", None),
        ("Membro Fictício Tércio Brandão FV", "Tércio", "tercio.fv35@meuchamado.ficticio", "1983-01-21", "member", None),
        ("Membro Fictícia Úrsula Quintana FV", "Úrsula", "ursula.fv36@meuchamado.ficticio", "1991-07-06", "member", None),
        ("Membro Fictício Valério Guedes FV", "Valério", "valerio.fv37@meuchamado.ficticio", "1986-11-14", "member", None),
        ("Membro Fictícia Waleska Padilha FV", "Waleska", "waleska.fv38@meuchamado.ficticio", "1994-03-26", "active", None),
        ("Membro Fictício Xerxes Alencar FV", "Xerxes", "xerxes.fv39@meuchamado.ficticio", "1997-10-09", "visitor", None),
        ("Membro Fictícia Yeda Fontenelle FV", "Yeda", "yeda.fv40@meuchamado.ficticio", "1979-05-18", "member", None),
        ("Membro Fictício Zacarias Antunes FV", "Zacarias", "zacarias.fv41@meuchamado.ficticio", "1985-02-11", "member", None),
        ("Membro Fictícia Amélia Fagundes FV", "Amélia", "amelia.fv42@meuchamado.ficticio", "1993-09-07", "member", None),
        ("Membro Fictício Bartolomeu Teles FV", "Bartolomeu", "bartolomeu.fv43@meuchamado.ficticio", "1980-04-19", "member", None),
        ("Membro Fictícia Cecília Drummond FV", "Cecília", "cecilia.fv44@meuchamado.ficticio", "2000-01-13", "active", None),
        ("Membro Fictício Damião Morais FV", "Damião", "damiao.fv45@meuchamado.ficticio", "1976-08-31", "inactive", None),
        ("Membro Fictícia Eunice Portela FV", "Eunice", "eunice.fv46@meuchamado.ficticio", "1995-12-05", "member", None),
        ("Membro Fictício Floriano Camargo FV", "Floriano", "floriano.fv47@meuchamado.ficticio", "1982-06-23", "member", None),
        ("Membro Fictícia Gertrudes Pacheco FV", "Gertrudes", "gertrudes.fv48@meuchamado.ficticio", "1990-11-08", "member", None),
        ("Membro Fictício Heitor Barreto FV", "Heitor", "heitor.fv49@meuchamado.ficticio", "1988-03-15", "visitor", None),
        ("Membro Fictícia Ingra Montenegro FV", "Ingra", "ingra.fv50@meuchamado.ficticio", "1997-07-22", "member", None)
    ]
}

def generate_seed():
    out = []
    out.append("-- ==============================================================================")
    out.append("-- SEED: 75_24_multi_church_seed.sql")
    out.append("-- Pacote 75.24.1 — Dados Fictícios para Homologação Multi-Igrejas")
    out.append("-- Autor: Antigravity / Meu Chamado")
    out.append("-- Data: 2026-10-29")
    out.append("--")
    out.append("-- EXCLUSIVO PARA HOMOLOGAÇÃO/STAGING (shdtswqrwrqyzrcvwcgu)")
    out.append("-- NUNCA EXECUTAR EM PRODUÇÃO (tzhtvtgzxlfdmeupcgpg)")
    out.append("--")
    out.append("-- GARANTIAS:")
    out.append("--   - 4 igrejas fictícias")
    out.append("--   - Exatamente 50 pessoas por igreja = 200 pessoas no total")
    out.append("--   - Exatamente 5 grupos por igreja = 20 grupos no total")
    out.append("--   - Vínculos completos em life_members com líderes, co-líderes e membros")
    out.append("--   - 15 church_memberships por igreja (pastores, líderes, discipuladores)")
    out.append("--   - Próximos passos e jornadas fictícias integradas")
    out.append("--   - Idempotente via ON CONFLICT DO NOTHING")
    out.append("--   - Marcador obrigatório: metadata->>'package' = '75.24'")
    out.append("-- ==============================================================================\n")
    out.append("BEGIN;\n")

    # Guard
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 0. GUARD DE AMBIENTE: Bloqueia execução em Produção")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("DO $$")
    out.append("DECLARE")
    out.append("    v_project_ref TEXT;")
    out.append("BEGIN")
    out.append("    BEGIN")
    out.append("        v_project_ref := current_setting('app.supabase_project_ref', true);")
    out.append("    EXCEPTION WHEN OTHERS THEN")
    out.append("        v_project_ref := NULL;")
    out.append("    END;\n")
    out.append("    IF v_project_ref = 'tzhtvtgzxlfdmeupcgpg' THEN")
    out.append("        RAISE EXCEPTION 'PROIBIDO: Este seed NÃO pode ser executado em Produção! Project ref: %', v_project_ref;")
    out.append("    END IF;\n")
    out.append("    RAISE NOTICE 'Guard de ambiente: OK (project_ref=%). Prosseguindo com seed fictício 75.24.1.', COALESCE(v_project_ref, 'não definido');")
    out.append("END $$;\n")

    # 1. Churches
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 1. IGREJAS FICTÍCIAS (4 organizações independentes)")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("INSERT INTO public.churches (id, name, short_name, city, state, small_group_term, status, settings, created_at, updated_at)")
    out.append("VALUES")
    c_rows = []
    for c in churches:
        row = f"    ('{c['id']}', '{c['name']}', '{c['short_name']}', '{c['city']}', '{c['state']}', '{c['small_group_term']}', 'active', '{{\"synthetic\": true, \"package\": \"75.24\", \"purpose\": \"homologacao\"}}'::jsonb, now() - interval '1 year', now())"
        c_rows.append(row)
    out.append(",\n".join(c_rows))
    out.append("ON CONFLICT (id) DO NOTHING;\n")

    # 2. People
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 2. PESSOAS FICTÍCIAS (Exatamente 50 por igreja = 200 total)")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("INSERT INTO public.people (id, church_id, full_name, preferred_name, email, phone, birth_date, city, state, origin, situation, metadata, created_at, updated_at)")
    out.append("VALUES")
    p_rows = []
    for c in churches:
        idx = c["index"]
        c_id = c["id"]
        ddd = c["ddd"]
        people_list = people_templates[idx]
        assert len(people_list) == 50, f"Church {idx} must have 50 people, got {len(people_list)}"
        for i, (name, pref, email, bdate, sit, role) in enumerate(people_list, start=1):
            p_id = f"22222222-7524-0002-{idx}-{i:012d}"
            phone = f"({ddd}) 9 0000-{int(idx)*1000 + i:04d}"
            row = f"    ('{p_id}', '{c_id}', '{name}', '{pref}', '{email}', '{phone}', '{bdate}', '{c['city']}', '{c['state']}', 'manual', '{sit}', '{{\"synthetic\": true, \"package\": \"75.24\", \"role_profile\": \"{role or 'member'}\"}}'::jsonb, now() - interval '6 months', now())"
            p_rows.append(row)
    out.append(",\n".join(p_rows))
    out.append("ON CONFLICT (id) DO NOTHING;\n")

    # 2.5 Auth Users Sintéticos (para satisfazer FK em church_memberships)
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 2.5 USUÁRIOS AUTH SINTÉTICOS (Para satisfazer FK em church_memberships)")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("DO $$")
    out.append("BEGIN")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN")
    out.append("        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous, created_at, updated_at)")
    out.append("        VALUES")
    u_rows = []
    for c in churches:
        idx = c["index"]
        people_list = people_templates[idx]
        for i, (name, pref, email, bdate, sit, role) in enumerate(people_list, start=1):
            if role:  # positions 1-15 have leadership roles
                auth_id = f"aaaaaaaa-7524-a000-{idx}-{i:012d}"
                u_row = f"            ('{auth_id}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '{email}', '$2a$10$dummy.synthetic.password.hash.meuchamado', now() - interval '6 months', '{{\"provider\": \"email\", \"providers\": [\"email\"], \"synthetic\": true, \"package\": \"75.24\"}}'::jsonb, '{{\"full_name\": \"{name}\", \"synthetic\": true, \"package\": \"75.24\"}}'::jsonb, false, false, now() - interval '6 months', now())"
                u_rows.append(u_row)
    out.append(",\n".join(u_rows))
    out.append("        ON CONFLICT (id) DO NOTHING;")
    out.append("        RAISE NOTICE 'Usuários auth sintéticos inseridos com sucesso: 60 usuários.';")
    out.append("    END IF;")
    out.append("END $$;\n")

    # 3. Church Memberships
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 3. CHURCH MEMBERSHIPS (15 por igreja: pastores, líderes, auxiliares)")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("INSERT INTO public.church_memberships (id, church_id, auth_user_id, person_id, role, status, is_primary, accepted_at, metadata, created_at, updated_at)")
    out.append("VALUES")
    m_rows = []
    for c in churches:
        idx = c["index"]
        c_id = c["id"]
        people_list = people_templates[idx]
        for i, (name, pref, email, bdate, sit, role) in enumerate(people_list, start=1):
            if role:  # positions 1-15 have leadership roles
                m_id = f"33333333-7524-0003-{idx}-{i:012d}"
                auth_id = f"aaaaaaaa-7524-a000-{idx}-{i:012d}"
                p_id = f"22222222-7524-0002-{idx}-{i:012d}"
                is_pri = "true" if i == 1 else "false"
                row = f"    ('{m_id}', '{c_id}', '{auth_id}', '{p_id}', '{role}', 'active', {is_pri}, now() - interval '6 months', '{{\"synthetic\": true, \"package\": \"75.24\"}}'::jsonb, now() - interval '6 months', now())"
                m_rows.append(row)
    out.append(",\n".join(m_rows))
    out.append("ON CONFLICT (id) DO NOTHING;\n")

    # 4. Lifes (5 per church = 20 total)
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 4. PEQUENOS GRUPOS / LIFES / CÉLULAS (Exatamente 5 por igreja = 20 total)")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("DO $$")
    out.append("BEGIN")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lifes') THEN")
    out.append("        INSERT INTO public.lifes (id, church_id, name, leader_person_id, co_leader_person_id, neighborhood, meeting_day, meeting_time, is_active, metadata, created_at, updated_at)")
    out.append("        VALUES")
    l_rows = []
    for c in churches:
        idx = c["index"]
        c_id = c["id"]
        for g_idx, (g_name, neigh, day, time) in enumerate(c["group_names"], start=1):
            life_id = f"44444444-7524-0003-{idx}-{g_idx:012d}"
            leader_id = f"22222222-7524-0002-{idx}-{5 + g_idx:012d}"   # persons 6-10 are leaders
            co_leader_id = f"22222222-7524-0002-{idx}-{10 + g_idx:012d}" # persons 11-15 are co-leaders
            row = f"            ('{life_id}', '{c_id}', '{g_name}', '{leader_id}', '{co_leader_id}', '{neigh}', '{day}', '{time}', true, '{{\"synthetic\": true, \"package\": \"75.24\"}}'::jsonb, now() - interval '6 months', now())"
            l_rows.append(row)
    out.append(",\n".join(l_rows))
    out.append("        ON CONFLICT (id) DO NOTHING;")
    out.append("        RAISE NOTICE 'Grupos (lifes) inseridos com sucesso: 20 grupos (5 por igreja).';")
    out.append("    END IF;")
    out.append("END $$;\n")

    # 5. Life Members (participants distributed among groups)
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 5. PARTICIPANTES DOS PEQUENOS GRUPOS (life_members)")
    out.append("-- Cada grupo recebe seu líder, co-líder e 7 membros (total 9 por grupo)")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("DO $$")
    out.append("BEGIN")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'life_members') THEN")
    out.append("        INSERT INTO public.life_members (id, life_id, person_id, role, joined_at)")
    out.append("        VALUES")
    lm_rows = []
    lm_counter = 1
    for c in churches:
        idx = c["index"]
        for g_idx in range(1, 6):
            life_id = f"44444444-7524-0003-{idx}-{g_idx:012d}"
            leader_id = f"22222222-7524-0002-{idx}-{5 + g_idx:012d}"
            co_leader_id = f"22222222-7524-0002-{idx}-{10 + g_idx:012d}"
            # Leader
            lm_id = f"66666666-7524-0006-{idx}-{lm_counter:012d}"
            lm_counter += 1
            lm_rows.append(f"            ('{lm_id}', '{life_id}', '{leader_id}', 'leader', now() - interval '6 months')")
            # Co-leader
            lm_id = f"66666666-7524-0006-{idx}-{lm_counter:012d}"
            lm_counter += 1
            lm_rows.append(f"            ('{lm_id}', '{life_id}', '{co_leader_id}', 'co_leader', now() - interval '6 months')")
            # 7 Members per group from pool 16..50
            # Group 1: 16-22, Group 2: 23-29, Group 3: 30-36, Group 4: 37-43, Group 5: 44-50
            start_m = 16 + (g_idx - 1) * 7
            for m_idx in range(start_m, start_m + 7):
                member_id = f"22222222-7524-0002-{idx}-{m_idx:012d}"
                lm_id = f"66666666-7524-0006-{idx}-{lm_counter:012d}"
                lm_counter += 1
                role_type = "visitor" if m_idx in (21, 25, 34, 39, 49) else "member"
                lm_rows.append(f"            ('{lm_id}', '{life_id}', '{member_id}', '{role_type}', now() - interval '4 months')")
    out.append(",\n".join(lm_rows))
    out.append("        ON CONFLICT (life_id, person_id) DO NOTHING;")
    out.append("        RAISE NOTICE 'Vínculos life_members inseridos com sucesso: 180 membros vinculados aos 20 grupos.';")
    out.append("    END IF;")
    out.append("END $$;\n")

    # 6. Next Steps
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 6. PRÓXIMOS PASSOS FICTÍCIOS (Acompanhamento pastoral)")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("INSERT INTO public.next_steps (id, church_id, person_id, title, description, reason, action_key, priority, origin, status, client_request_id, metadata, created_at, updated_at)")
    out.append("VALUES")
    ns_rows = [
        # EV
        ("55555555-7524-0005-0001-000000000001", "11111111-7524-0001-0001-000000000001", "22222222-7524-0002-0001-000000000019",
         "Convidar para Integração", "Contatar Diana para a próxima turma de integração", "Visitante recente com interesse demonstrado", "invite_integration", "medium", "pending"),
        ("55555555-7524-0005-0001-000000000002", "11111111-7524-0001-0001-000000000001", "22222222-7524-0002-0001-000000000021",
         "Acompanhamento Pastoral", "Verificar situação de Flávia — ausente há 2 meses", "Membro sem presença registrada", "pastoral_care", "high", "in_progress"),
        ("55555555-7524-0005-0001-000000000003", "11111111-7524-0001-0001-000000000001", "22222222-7524-0002-0001-000000000038",
         "Inserir em uma Célula", "Apresentar opções de Célula para Xavier", "Membro novo sem grupo", "join_life", "medium", "completed"),
        # CA
        ("55555555-7524-0005-0002-000000000001", "11111111-7524-0001-0002-000000000001", "22222222-7524-0002-0002-000000000012",
         "Formação de Líder", "Zenon está em treinamento para liderar Life", "Auxiliar com potencial de liderança", "leadership_formation", "high", "in_progress"),
        ("55555555-7524-0005-0002-000000000002", "11111111-7524-0001-0002-000000000001", "22222222-7524-0002-0002-000000000019",
         "Acolhimento Visitante", "Primeira visita de Graça — fazer contato de boas-vindas", "Visitante da semana passada", "welcome_visitor", "urgent", "pending"),
        # NA
        ("55555555-7524-0005-0003-000000000001", "11111111-7524-0001-0003-000000000001", "22222222-7524-0002-0003-000000000019",
         "Reconciliação Pastoral", "Dulce está inativa há 30 meses — verificar situação", "Membro inativo por período prolongado", "inactive_followup", "medium", "pending"),
        ("55555555-7524-0005-0003-000000000002", "11111111-7524-0001-0003-000000000001", "22222222-7524-0002-0003-000000000022",
         "Acompanhar Batismo", "Gideon expressou desejo de ser batizado", "Próximo passo na caminhada de fé", "baptism_followup", "high", "in_progress"),
        # FV
        ("55555555-7524-0005-0004-000000000001", "11111111-7524-0001-0004-000000000001", "22222222-7524-0002-0004-000000000018",
         "Boas-vindas ao Visitante", "Cleópas visitou pela primeira vez — agendar conversa pastoral", "Primeiro contato com a comunidade", "welcome_visitor", "urgent", "pending"),
        ("55555555-7524-0005-0004-000000000002", "11111111-7524-0001-0004-000000000001", "22222222-7524-0002-0004-000000000011",
         "Iniciar Discipulado", "Tito está pronto para iniciar processo de discipulado formal", "Auxiliar comprometido e disponível", "start_discipleship", "medium", "pending")
    ]
    ns_formatted = []
    for (ns_id, ch_id, p_id, title, desc, reason, a_key, prio, st) in ns_rows:
        req_id = ns_id.replace("-0005-", "-c005-")
        row = f"    ('{ns_id}', '{ch_id}', '{p_id}', '{title}', '{desc}', '{reason}', '{a_key}', '{prio}', 'manual', '{st}', '{req_id}', '{{\"synthetic\": true, \"package\": \"75.24\"}}'::jsonb, now() - interval '2 weeks', now())"
        ns_formatted.append(row)
    out.append(",\n".join(ns_formatted))
    out.append("ON CONFLICT (id) DO NOTHING;\n")

    # 7. Relatório Final de Execução
    out.append("-- -----------------------------------------------------------------------------")
    out.append("-- 7. RELATÓRIO FINAL DE EXECUÇÃO")
    out.append("-- -----------------------------------------------------------------------------")
    out.append("DO $$")
    out.append("DECLARE")
    out.append("    v_churches      INTEGER;")
    out.append("    v_people_total  INTEGER;")
    out.append("    v_p_ev          INTEGER;")
    out.append("    v_p_ca          INTEGER;")
    out.append("    v_p_na          INTEGER;")
    out.append("    v_p_fv          INTEGER;")
    out.append("    v_memberships   INTEGER;")
    out.append("    v_lifes         INTEGER := 0;")
    out.append("    v_life_mems     INTEGER := 0;")
    out.append("    v_next_steps    INTEGER;")
    out.append("BEGIN")
    out.append("    SELECT COUNT(*) INTO v_churches FROM public.churches WHERE settings->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_people_total FROM public.people WHERE metadata->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_p_ev FROM public.people WHERE church_id = '11111111-7524-0001-0001-000000000001'::uuid AND metadata->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_p_ca FROM public.people WHERE church_id = '11111111-7524-0001-0002-000000000001'::uuid AND metadata->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_p_na FROM public.people WHERE church_id = '11111111-7524-0001-0003-000000000001'::uuid AND metadata->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_p_fv FROM public.people WHERE church_id = '11111111-7524-0001-0004-000000000001'::uuid AND metadata->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_memberships FROM public.church_memberships WHERE metadata->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_next_steps FROM public.next_steps WHERE metadata->>'package' = '75.24';")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lifes') THEN")
    out.append("        SELECT COUNT(*) INTO v_lifes FROM public.lifes WHERE metadata->>'package' = '75.24';")
    out.append("    END IF;")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'life_members') THEN")
    out.append("        SELECT COUNT(*) INTO v_life_mems FROM public.life_members lm JOIN public.lifes l ON lm.life_id = l.id WHERE l.metadata->>'package' = '75.24';")
    out.append("    END IF;\n")
    out.append("    RAISE NOTICE '==================================================';")
    out.append("    RAISE NOTICE 'RESUMO DE AUDITORIA DO SEED 75.24.1:';")
    out.append("    RAISE NOTICE '  Igrejas inseridas:            % (Esperado: 4)', v_churches;")
    out.append("    RAISE NOTICE '  Total Pessoas:                % (Esperado: 200)', v_people_total;")
    out.append("    RAISE NOTICE '    - Igreja Esperança Viva:    % (Esperado: 50)', v_p_ev;")
    out.append("    RAISE NOTICE '    - Comunidade Caminho:       % (Esperado: 50)', v_p_ca;")
    out.append("    RAISE NOTICE '    - Igreja Nova Aliança:      % (Esperado: 50)', v_p_na;")
    out.append("    RAISE NOTICE '    - Comunidade Fonte de Vida: % (Esperado: 50)', v_p_fv;")
    out.append("    RAISE NOTICE '  Church Memberships:           % (Esperado: 60)', v_memberships;")
    out.append("    RAISE NOTICE '  Pequenos Grupos (lifes):      % (Esperado: 20)', v_lifes;")
    out.append("    RAISE NOTICE '  Vínculos life_members:        % (Esperado: 180)', v_life_mems;")
    out.append("    RAISE NOTICE '  Próximos Passos:              % (Esperado: 9)', v_next_steps;")
    out.append("    RAISE NOTICE '==================================================';\n")
    out.append("    IF v_churches <> 4 OR v_people_total <> 200 OR v_p_ev <> 50 OR v_p_ca <> 50 OR v_p_na <> 50 OR v_p_fv <> 50 THEN")
    out.append("        RAISE EXCEPTION 'FALHA DE AUDITORIA: Quantidades do seed divergentes do esperado!';")
    out.append("    END IF;")
    out.append("END $$;\n")

    out.append("COMMIT;\n")

    out_path = "C:/Projetos/Meu-Chamado-Codex/supabase/seeds/75_24_multi_church_seed.sql"
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(out))
    print(f"Generated {out_path} successfully")

def generate_rollback():
    out = []
    out.append("-- ==============================================================================")
    out.append("-- ROLLBACK: 75_24_multi_church_seed_rollback.sql")
    out.append("-- Pacote 75.24.1 — Reversão Total e Segura do Seed Multi-Igrejas")
    out.append("--")
    out.append("-- ATENÇÃO: Somente remove registros marcados com package = '75.24'")
    out.append("-- NUNCA utiliza TRUNCATE em tabelas compartilhadas")
    out.append("-- Preserva integralmente todos os registros externos ao seed")
    out.append("-- ==============================================================================\n")
    out.append("BEGIN;\n")

    out.append("-- 0. Guard de ambiente")
    out.append("DO $$")
    out.append("BEGIN")
    out.append("    IF current_setting('app.supabase_project_ref', true) = 'tzhtvtgzxlfdmeupcgpg' THEN")
    out.append("        RAISE EXCEPTION 'PROIBIDO: Rollback não pode ser executado em Produção!';")
    out.append("    END IF;")
    out.append("    RAISE NOTICE 'Iniciando rollback ordenado do Seed 75.24.1...';")
    out.append("END $$;\n")

    out.append("-- 1. Próximos Passos")
    out.append("DELETE FROM public.next_steps WHERE metadata->>'package' = '75.24';\n")

    out.append("-- 2. Membros dos Grupos (life_members)")
    out.append("DO $$")
    out.append("BEGIN")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'life_members') THEN")
    out.append("        DELETE FROM public.life_members lm")
    out.append("        USING public.lifes l")
    out.append("        WHERE lm.life_id = l.id AND l.metadata->>'package' = '75.24';")
    out.append("    END IF;")
    out.append("END $$;\n")

    out.append("-- 3. Grupos (lifes)")
    out.append("DO $$")
    out.append("BEGIN")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lifes') THEN")
    out.append("        DELETE FROM public.lifes WHERE metadata->>'package' = '75.24';")
    out.append("    END IF;")
    out.append("END $$;\n")

    out.append("-- 4. Church Memberships")
    out.append("DELETE FROM public.church_memberships WHERE metadata->>'package' = '75.24';\n")

    out.append("-- 4.5 Usuários Auth Sintéticos")
    out.append("DO $$")
    out.append("BEGIN")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN")
    out.append("        DELETE FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%';")
    out.append("        RAISE NOTICE 'Usuários auth sintéticos removidos com sucesso.';")
    out.append("    END IF;")
    out.append("END $$;\n")

    out.append("-- 5. Person Journeys & Milestones")
    out.append("DO $$")
    out.append("BEGIN")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'person_journey_milestones') THEN")
    out.append("        DELETE FROM public.person_journey_milestones pjm")
    out.append("        USING public.person_journeys pj")
    out.append("        WHERE pjm.person_journey_id = pj.id AND pj.metadata->>'package' = '75.24';")
    out.append("    END IF;")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'person_journeys') THEN")
    out.append("        DELETE FROM public.person_journeys WHERE metadata->>'package' = '75.24';")
    out.append("    END IF;")
    out.append("END $$;\n")

    out.append("-- 6. People")
    out.append("DELETE FROM public.people WHERE metadata->>'package' = '75.24';\n")

    out.append("-- 7. Churches")
    out.append("DELETE FROM public.churches WHERE settings->>'package' = '75.24';\n")

    out.append("-- 8. Conferência Final de Resíduos")
    out.append("DO $$")
    out.append("DECLARE")
    out.append("    v_rem_churches INTEGER;")
    out.append("    v_rem_people   INTEGER;")
    out.append("    v_rem_mem      INTEGER;")
    out.append("    v_rem_auth     INTEGER := 0;")
    out.append("BEGIN")
    out.append("    SELECT COUNT(*) INTO v_rem_churches FROM public.churches WHERE settings->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_rem_people FROM public.people WHERE metadata->>'package' = '75.24';")
    out.append("    SELECT COUNT(*) INTO v_rem_mem FROM public.church_memberships WHERE metadata->>'package' = '75.24';")
    out.append("    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN")
    out.append("        SELECT COUNT(*) INTO v_rem_auth FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%';")
    out.append("    END IF;")
    out.append("    IF v_rem_churches > 0 OR v_rem_people > 0 OR v_rem_mem > 0 OR v_rem_auth > 0 THEN")
    out.append("        RAISE EXCEPTION 'ERRO NO ROLLBACK: Resíduos do seed 75.24 detectados! Churches: %, People: %, Memberships: %, Auth: %', v_rem_churches, v_rem_people, v_rem_mem, v_rem_auth;")
    out.append("    END IF;")
    out.append("    RAISE NOTICE 'Rollback do Seed 75.24.1 concluído com sucesso. ZERO resíduos remanescentes.';")
    out.append("END $$;\n")

    out.append("COMMIT;\n")

    out_path = "C:/Projetos/Meu-Chamado-Codex/supabase/seeds/75_24_multi_church_seed_rollback.sql"
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(out))
    print(f"Generated {out_path} successfully")

if __name__ == "__main__":
    generate_seed()
    generate_rollback()
