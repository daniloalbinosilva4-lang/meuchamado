# Mobile Release Runbook — Meu Chamado (Android & iOS)

Guia operacional oficial para desenvolvimento local, geração de builds de homologação (Staging), compilação para lojas (Google Play & App Store) e submissão via EAS.

> **GUARDRAIL DE AMBIENTE:** Por padrão de segurança, este projeto aponta para **Staging** (`shdtswqrwrqyzrcvwcgu`). Nunca altere variáveis ou `eas.json` para **Produção** (`tzhtvtgzxlfdmeupcgpg`) sem aprovação explícita do fundador e execução prévia de todas as migrations pendentes.

---

## 1. Pré-requisitos

1. Node.js 20+ e dependências instaladas na raiz e em `apps/mobile`:
   ```bash
   npm install
   npm --prefix apps/mobile install
   ```
2. CLI do Expo / EAS instalada e autenticada na conta Expo do projeto (`extra.eas.projectId = c549f3ad-9f97-48d5-81c8-5830a8c90688`):
   ```bash
   npm install -g eas-cli
   eas login
   ```
3. Configurar variáveis locais copiando `apps/mobile/.env.example` para `apps/mobile/.env`:
   ```bash
   cp apps/mobile/.env.example apps/mobile/.env
   ```
   Preencha `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY` com os valores de **Staging**.
4. **(Para Push Notifications nativas em build nativo):** Certifique-se de que `expo-notifications` e `expo-device` estejam instalados caso vá gerar APK/IPA com notificações push ativas em aparelho físico:
   ```bash
   npx --prefix apps/mobile expo install expo-notifications expo-device
   ```
   E garanta que a migration `supabase/proposed_migrations/202611210011_mobile_device_push_tokens.sql` esteja aplicada no Supabase Staging antes dos testes em aparelho físico.

---

## 2. Rodar Localmente em Staging (Expo Go / Dev Client)

Na pasta `apps/mobile`:

```bash
cd apps/mobile
npx expo start
```

- **Android (dispositivo físico):** Escaneie o QR Code no aplicativo Expo Go.
- **iOS (iPhone físico):** Escaneie o QR Code pela câmera do iOS para abrir no Expo Go.
- **Limpar cache de bundler quando necessário:**
  ```bash
  npx expo start --clear
  ```

---

## 3. Verificações Obrigatórias Antes de Qualquer Build

Na raiz do repositório (`C:\Projetos\Meu-Chamado-Codex`):

```bash
npm --prefix apps/mobile run typecheck
npm run test:mobile
npx tsc --noEmit
npm run test:unit
```

---

## 4. Build Interno de Homologação (Staging)

### Android (`.apk` instalável diretamente)
```bash
cd apps/mobile
eas build --platform android --profile preview
```
- Gera `.apk` (`buildType: "apk"`) com `EXPO_PUBLIC_SUPABASE_URL` apontando para Staging.

### iOS (Ad-Hoc / Dispositivo Físico Registrado — não simulador)
```bash
cd apps/mobile
eas build --platform ios --profile preview
```
- Configurado com `"ios": { "simulator": false }` em `eas.json` para validação em iPhone físico ou distribuição interna/TestFlight.

---

## 5. Build de Loja (Google Play & App Store)

> **Atenção:** Verifique antes se `production.env` em `apps/mobile/eas.json` ou EAS Secrets estão apontando para o ambiente correto aprovado pelo fundador antes de gerar builds finais de loja.

### Android (`.aab` — Android App Bundle para Google Play)
```bash
cd apps/mobile
eas build --platform android --profile production
```
- Configurado com `"buildType": "app-bundle"` e `"autoIncrement": true`.

### iOS (`.ipa` para App Store Connect / TestFlight)
```bash
cd apps/mobile
eas build --platform ios --profile production
```

---

## 6. Submissão para Lojas (`eas submit`)

Após concluir os builds de produção:

### Google Play Console
```bash
cd apps/mobile
eas submit --platform android --profile production
```
- Recomenda-se publicar primeiro na faixa **Teste Interno** do Google Play Console antes de promover para Produção.

### App Store Connect (TestFlight / Review)
```bash
cd apps/mobile
eas submit --platform ios --profile production
```

---

## 7. Checklist de Compliance para Lojas (Play Store & App Store)

- [x] **Identificador único:** `org.meuchamado.app` em Android (`package`) e iOS (`bundleIdentifier`).
- [x] **Permissões mínimas:** Apenas `POST_NOTIFICATIONS` e `CAMERA` no Android (sem `READ_EXTERNAL_STORAGE`/`WRITE_EXTERNAL_STORAGE`); descrições em Português no `ios.infoPlist`.
- [x] **Privacidade (LGPD) & Termos:** Acessíveis em **Meu Perfil → Privacidade, Termos e Conta (LGPD)**.
- [x] **Exclusão de conta in-app:** Botão **Solicitar Exclusão de Conta** disponível e funcional na tela de perfil (`MemberProfileScreen`).
- [x] **Sigilo Pastoral & Multi-Tenant:** Notas e ações `visibility = 'pastoral'` bloqueadas para não pastores; troca de igreja limpa estado anterior e recarrega todos os dados filtrados por `church_id`.
