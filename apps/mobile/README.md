# Meu Chamado — Aplicativo Mobile Oficial

> Aplicativo multiplataforma (Android e iOS) do **Meu Chamado**, desenvolvido em **React Native / Expo / TypeScript** e conectado de forma segura ao **Supabase Staging**.

---

## 1. Princípio Arquitetural: Um App, Duas Experiências

O aplicativo unifica a jornada de toda a igreja em uma única base de código, oferecendo duas visões contextuais:

1. **Visão do Membro (`member`)**:
   - Acompanhamento da **Jornada Ministerial** em 6 marcos canônicos: *Integração*, *Life*, *Batismo*, *Crescimento*, *Serviço* e *Liderança*.
   - Execução do **Teste de Dons Espirituais** (90 perguntas canônicas cobrindo os 18 dons).
   - Vida em comunidade: Meu Life (pequeno grupo), Ministérios vinculados, confirmação de Escalas de Serviço, e inscrição em Cursos e Eventos.
   - Perfil pessoal e histórico de participação.

2. **Visão do Líder (`leader`)**:
   - Ativada via alternância fluida no topo do aplicativo (`RoleViewContext`) quando o usuário possui privilégios pastorais (`owner`, `administrator`, `pastor`, `leader`, `cell_leader`, `discipler`).
   - Painel de liderança com contadores e indicadores de atenção.
   - Pessoas sob cuidado com progresso visual da jornada e sinalização de ações pendentes/atrasadas.
   - Perfil 360° pastoral móvel: inspeção de marcos, conclusão de etapas e início de novas jornadas.
   - Gestão de próximos passos pastorais: conclusão com anotação confidencial e criação de novas ações.
   - Recepção e acolhimento de visitantes, com conversão direta em membro.

---

## 2. Estrutura de Diretórios (`apps/mobile`)

```text
apps/mobile/
├── app.json                     # Manifesto do Expo (nome, ícones, splash, scheme meuchamado)
├── package.json                 # Configurações do pacote e scripts de execução
├── tsconfig.json                # Configuração TypeScript estrita
├── src/
│   ├── index.ts                 # Ponto de entrada do app com provedores de contexto
│   ├── constants/               # Constantes de configuração, temas e dados canônicos
│   │   ├── config.ts            # URLs e chaves públicas de staging (sem secrets de admin)
│   │   ├── giftsData.ts         # 90 perguntas e 18 dons espirituais canônicos
│   │   └── journeyMilestones.ts # 6 marcos da jornada ministerial
│   ├── types/                   # Contratos de tipos TypeScript compartilhados
│   │   ├── auth.ts              # Sessão, perfis, membership e papéis (RBAC)
│   │   ├── journey.ts           # Marcos, jornada e eventos de linha do tempo
│   │   ├── gifts.ts             # Perguntas, respostas Likert e resultados de dons
│   │   ├── pastoral.ts          # Próximos passos, notas, pessoas sob cuidado e visitantes
│   │   ├── lifes.ts             # Pequenos grupos (Lifes) e reuniões
│   │   ├── ministries.ts        # Ministérios e voluntários
│   │   ├── scales.ts            # Escalas de serviço e confirmações
│   │   ├── events.ts            # Eventos institucionais e inscrições
│   │   └── courses.ts           # Cursos e trilhas de capacitação
│   ├── theme/                   # Design System oficial (Navy, Ouro, Off-white, tipografia, espaçamentos)
│   ├── components/              # Componentes base reutilizáveis (Button, Input, Card, Badge, ProgressBar, etc.)
│   ├── context/                 # Provedores de estado global (AuthContext, RoleViewContext)
│   ├── services/                # Camada de serviços (Supabase client, storage, auth, jornada, dons, pastoral, comunidade)
│   ├── screens/                 # Telas organizadas por domínio
│   │   ├── auth/                # LoginScreen
│   │   ├── member/              # MemberHomeScreen, MemberProfileScreen, JourneyScreen, GiftsTestScreen, etc.
│   │   └── leader/              # LeaderHomeScreen, PeopleUnderCareScreen, PersonDetailScreen, ActionsScreen, VisitorsScreen
│   ├── navigation/              # RootNavigator com controle de abas e alternância de papel
│   └── utils/                   # Utilitários de cálculo (jornada, dons, datas, RBAC)
└── tests/                       # Suíte de testes automatizados dedicados ao mobile
    ├── rbac.test.ts
    ├── journey-progress.test.ts
    ├── spiritual-gifts-engine.test.ts
    ├── mobile-contracts.test.ts
    └── mobile-screens.test.ts
```

---

## 3. Segurança e Isolamento

- **Zero Service Role**: O aplicativo consome exclusivamente chaves públicas anônimas (`EXPO_PUBLIC_SUPABASE_ANON_KEY`) e token de sessão do usuário (RLS). Nenhuma credencial administrativa reside no app.
- **Fail-Safe RBAC**: A alternância para a visão de líder é validada de forma estrita via `resolveAllowedViewMode`. Se um membro não autorizado forçar o parâmetro, o sistema rebaixa a visualização para `member` imediatamente.
- **Isolamento de Build**: O diretório `apps/` é explicitamente excluído do build web de produção (`tsconfig.json`), assegurando que Next.js e Expo coexistam de forma independente e estável.

---

## 4. Execução e Testes Automatizados

Para rodar a suíte de testes do aplicativo móvel a partir da raiz:

```bash
npm run test:mobile
```

Para validar a integridade de tipagem TypeScript no mobile:

```bash
npx tsc --noEmit -p apps/mobile/tsconfig.json
```

Para validar a integridade completa do repositório (testes web + testes mobile + build de produção web):

```bash
npm run test:unit
npm run test:mobile
npm run build
```

---

## 5. Execução Local com Metro Bundler & Expo Go (Sem Contratação de Serviços)

O desenvolvimento e a homologação do Meu Chamado Mobile utilizam o ecossistema Expo, permitindo testar em dispositivos físicos Android e iOS **sem necessidade de conta de desenvolvedor paga (Apple Developer ou Google Play)**.

### 5.1 Iniciar o Servidor de Desenvolvimento Metro

Acesse a raiz ou o diretório mobile e execute:

```bash
# Na raiz do projeto:
npx expo start --config apps/mobile/app.json

# Ou a partir da pasta apps/mobile:
cd apps/mobile
npx expo start
```

O Metro Bundler iniciará e exibirá um **QR Code interativo no terminal** e uma URL local (ex: `exp://192.168.x.x:8081`).

### 5.2 Teste no Android (Expo Go)
1. Instale o aplicativo gratuito **Expo Go** disponível na Google Play Store no seu dispositivo Android.
2. Certifique-se de que seu celular está conectado à mesma rede Wi-Fi do computador de desenvolvimento.
3. Abra o Expo Go e selecione **Scan QR Code**.
4. Aponte a câmera para o QR Code exibido no terminal. O app Meu Chamado será baixado e executado instantaneamente com Live Reload.

### 5.3 Teste no iOS / iPhone (Expo Go)
1. Instale o aplicativo gratuito **Expo Go** disponível na Apple App Store no seu iPhone ou iPad (não requer conta paga de desenvolvedor).
2. Conecte o iPhone à mesma rede Wi-Fi do computador.
3. Abra o aplicativo nativo da **Câmera do iOS** e aponte para o QR Code no terminal.
4. Toque no aviso amarelo *"Abrir no Expo Go"*. O Meu Chamado abrirá com suporte a todas as funcionalidades de Membro e Líder.

---

## 6. Geração de APK Android Instalável para Homologação (EAS Build)

O arquivo `apps/mobile/eas.json` está pré-configurado com o perfil `preview` (`buildType: apk`) para gerar um instalável `.apk` diretamente para homologação interna, sem passar pela Google Play.

### 6.1 Geração via EAS Cloud (Conta Gratuita Expo)
1. Crie uma conta gratuita em [expo.dev](https://expo.dev) (caso não possua).
2. Na pasta `apps/mobile`, autentique-se:
   ```bash
   npx eas-cli login
   ```
3. Dispare a compilação do APK de homologação:
   ```bash
   npx eas-cli build --platform android --profile preview
   ```
4. Ao finalizar, o EAS fornecerá uma URL direta para download do arquivo `meu-chamado.apk` e um QR Code para download direto no smartphone Android.

### 6.2 Geração Local do APK (Sem Nuvem)
Se preferir compilar localmente com o Android SDK instalado na máquina:
```bash
npx eas-cli build --platform android --profile preview --local
```
O arquivo gerado poderá ser copiado para o dispositivo via USB (`adb install meu-chamado.apk`) ou compartilhado para homologação interna.

