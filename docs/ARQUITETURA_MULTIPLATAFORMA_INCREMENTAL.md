# MEU CHAMADO — ARQUITETURA MULTIPLATAFORMA INCREMENTAL
## EVOLUÇÃO INTEGRADA: WEB, ANDROID E IOS (PACOTE 75.41)

**Data:** 30 de Outubro de 2026  
**Ambiente:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Classificação:** IMPORTANTE (Evolução sem acoplamento prematuro)  

---

### 1. PRINCÍPIOS ARQUITETURAIS
Para garantir agilidade no MVP sem a complexidade excessiva de ferramentas monorepo pesadas (como Turborepo ou Nx), a estratégia adotada é a **paridade contratual por especificação de interfaces**, garantindo interoperabilidade entre Next.js (Web) e React Native / Expo (Mobile).

- **Zero Abstrações Prematuras:** Evita pacotes internos compilados antecipadamente antes da consolidação do modelo comercial.
- **Tipagem Canônica Compartilhável:** Estruturas de dados (Dons, Jornada, Próximos Passos, Pessoas) compartilham contratos espelhados e verificados por testes unitários cruzados.
- **Isolamento de Runtime:** O código Web utiliza SSR com cookies HttpOnly; o código Mobile utiliza armazenamento em cofre seguro (`expo-secure-store`) com fallback gracioso.

---

### 2. MATRIZ DE CONTRATOS E PARIDADE MULTIPLATAFORMA

| Entidade / Recurso | Web (Next.js) | Android (React Native) | iOS (Expo / Apple) | Status de Paridade |
| :--- | :--- | :--- | :--- | :--- |
| **Identificador do App** | `meuchamado.org` | `org.meuchamado.app` | `org.meuchamado.app` | **100% Alinhado** |
| **Versão / Build** | Semântica (0.1.0) | `versionCode: 10` | `buildNumber: "10"` | **100% Alinhado** |
| **Autenticação** | `@supabase/ssr` (Cookies HttpOnly) | `@supabase/supabase-js` + SecureStorage | Idem ao Android | **100% Alinhado** |
| **Armazenamento de Sessão**| Cookie `sb-access-token` | `SecureStore` (Fallback AsyncStorage) | `Keychain` via `SecureStore` | **100% Alinhado** |
| **Contexto de Igreja** | Cookie `mc_active_church` | AsyncStorage (`mc_active_church`) | Idem ao Android | **100% Alinhado** |
| **Prioridades Pastorais** | `low`, `medium`, `high`, `urgent` | `low`, `medium`, `high`, `urgent` | `low`, `medium`, `high`, `urgent` | **100% Alinhado** |
| **Marcos da Jornada** | Modelo Canônico de 10 etapas | Modelo Canônico de 10 etapas | Modelo Canônico de 10 etapas | **100% Alinhado** |
| **Nomenclatura Grupos** | `churches.small_group_term` | `churches.small_group_term` | `churches.small_group_term` | **100% Alinhado** |

---

### 3. CONFIGURAÇÃO EXPO E COMPATIBILIDADE IOS
No arquivo `apps/mobile/app.json`:
- **Android:**
  - `package`: `org.meuchamado.app`
  - `versionCode`: `10`
  - Permissões: `CAMERA`, `READ_MEDIA_IMAGES`
- **iOS:**
  - `bundleIdentifier`: `org.meuchamado.app`
  - `buildNumber`: `"10"`
  - `supportsTablet`: `true`
  - Permissões de fotos e câmera configuradas em conformidade com as diretrizes da Apple App Store (mensagens amigáveis em pt-BR).

---

### 4. ESTRATÉGIA DE PUBLICAÇÃO E DISTRIBUIÇÃO
1. **Web:**
   - Produção: Vercel conectada ao repositório oficial apontando para o Supabase de Produção (`tzhtvtgzxlfdmeupcgpg`).
   - Homologação / Staging: Vercel Preview ou domínio `preview-staging.meuchamado.org` com barreira de acesso e Supabase Staging (`shdtswqrwrqyzrcvwcgu`).
2. **Mobile (Android):**
   - Perfil `preview` do EAS Build gera APK direto para homologação física em aparelhos de teste.
   - Perfil `production` gera AAB para Google Play Console.
3. **Mobile (iOS):**
   - Perfil `preview` com distribuição interna via TestFlight ou ad-hoc provisioning profile.

---

### 5. CONCLUSÃO
A base técnica atual está plenamente unificada nos contratos de dados, prioridades e nomenclaturas, sem necessidade de reestruturação do monorepo durante a fase de piloto comercial.
