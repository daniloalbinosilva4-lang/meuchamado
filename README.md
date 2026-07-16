# Meu Chamado 🕊️

**Meu Chamado** é uma plataforma moderna, acolhedora e responsiva para identificação de dons espirituais. O projeto foi projetado com uma interface *mobile-first*, podendo ser instalado diretamente no celular como um **PWA (Progressive Web App)**, e conta com um painel administrativo completo para acompanhamento dos resultados.

---

## 🚀 Tecnologias Utilizadas

- **Next.js** (App Router, TypeScript)
- **Tailwind CSS** (Design premium e responsivo)
- **Supabase** (Autenticação de admins e banco de dados relacional para participantes/resultados)
- **PWA** (Service workers e manifest customizados para instalação offline)
- **Recharts** (Gráficos interativos para os resultados individuais e estatísticas do admin)
- **Lucide React** (Pacote moderno de ícones)

---

## 🛠️ Configuração e Instalação Local

Siga o passo a passo para rodar o projeto em sua máquina:

### 1. Clonar ou Acessar a Pasta do Projeto
Abra o terminal no diretório do projeto `meu-chamado`.

### 2. Instalar as Dependências
Execute o comando abaixo para instalar todas as dependências necessárias:
```bash
npm install
```

### 3. Configurar Variáveis de Ambiente
Renomeie o arquivo `.env.example` para `.env.local` na raiz do projeto:
```bash
cp .env.example .env.local
```
Abra o arquivo `.env.local` e preencha com as credenciais do seu projeto Supabase:
```env
NEXT_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sua-chave-anonima-aqui
```

> [!TIP]
> **Modo de Demonstração (Sem Supabase)**: Se você não preencher estas variáveis, o sistema rodará automaticamente em **Modo de Demonstração**. O cadastro, o teste e a visualização do relatório funcionarão normalmente de forma local (`localStorage`). No painel admin (`/admin`), você conseguirá fazer login usando o e-mail **`admin@meuchamado.com`** e senha **`admin123`** para visualizar dados fictícios e testar a plataforma.

### 4. Executar em Modo de Desenvolvimento
Para iniciar o servidor local de desenvolvimento, rode:
```bash
npm run dev
```
Acesse [http://localhost:3000](http://localhost:3000) no seu navegador.

---

## 🗄️ Configuração do Supabase

Caso queira salvar os dados em nuvem, siga os passos abaixo para configurar seu banco:

1. Acesse o console do [Supabase](https://supabase.com) e crie um novo projeto.
2. No menu lateral esquerdo, clique em **SQL Editor**.
3. Crie uma nova consulta (New Query), cole todo o conteúdo do arquivo [supabase_schema.sql](file:///C:/Users/danilo.albino/.gemini/antigravity/scratch/meu-chamado/supabase_schema.sql) e clique em **Run**.
4. Isso criará automaticamente as tabelas `participants`, `results`, `admins` e configurará as políticas de segurança (RLS).
5. Para autorizar um e-mail a acessar o painel admin:
   - Vá em **Authentication** no Supabase e crie um novo usuário com o e-mail e senha desejados.
   - Vá na tabela `admins` (através do Table Editor) e insira uma nova linha informando o e-mail cadastrado e marcando a role como `admin`.

---

## 📱 Suporte a PWA (Instalação no Celular)

O aplicativo está configurado com manifest.json e service worker.
- **Android (Chrome)**: Ao abrir o link do aplicativo no celular, clique nos três pontinhos no canto superior e selecione **"Adicionar à tela inicial"** ou clique no banner de instalação que surge na parte inferior.
- **iPhone (Safari)**: Ao abrir o link do aplicativo no Safari, clique no botão de **Compartilhar** (ícone do quadrado com a seta para cima) na barra inferior e selecione **"Adicionar à Tela de Início"**.

---

## 🌐 Deploy (Vercel ou Netlify)

O projeto está totalmente otimizado e pronto para produção.

### Deploy na Vercel (Recomendado)
1. Crie uma conta gratuita em [vercel.com](https://vercel.com).
2. Instale a CLI da Vercel (`npm install -g vercel`) ou conecte seu repositório do GitHub.
3. Importe o projeto no painel da Vercel.
4. Adicione as variáveis de ambiente `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` nas configurações do projeto da Vercel.
5. O deploy será feito automaticamente em cada push.

### Deploy na Netlify
1. Crie uma conta em [netlify.com](https://netlify.com).
2. Conecte o repositório ou faça o upload manual da pasta compilada (`.next` obtido após rodar `npm run build`).
3. Adicione as variáveis de ambiente no painel de controle do site (Site settings > Environment variables).
4. O build command padrão é `npm run build` e a pasta de publicação é `.next`.
