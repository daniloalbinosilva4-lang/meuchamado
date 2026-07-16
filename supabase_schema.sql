-- =========================================================================
-- SCRIPT DE BANCO DE DADOS - APLICATIVO "MEU CHAMADO"
-- Execute estas consultas no painel SQL Editor do seu projeto Supabase.
-- =========================================================================

-- 1. CRIAR A TABELA DE PARTICIPANTES
CREATE TABLE IF NOT EXISTS public.participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    whatsapp TEXT NOT NULL,
    email TEXT NOT NULL,
    church TEXT,
    city TEXT,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 2. CRIAR A TABELA DE RESULTADOS DO TESTE
CREATE TABLE IF NOT EXISTS public.results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id UUID REFERENCES public.participants(id) ON DELETE CASCADE NOT NULL,
    answers JSONB NOT NULL,
    scores JSONB NOT NULL,
    top_gifts JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 3. CRIAR A TABELA DE ADMINISTRADORES AUTORIZADOS
CREATE TABLE IF NOT EXISTS public.admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    role TEXT DEFAULT 'admin' NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- =========================================================================
-- SEGURANÇA E POLÍTICAS DE RLS (ROW LEVEL SECURITY)
-- =========================================================================

-- Habilitar Row Level Security em todas as tabelas
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

-- POLÍTICAS PARA A TABELA 'participants'
-- Permitir inserção pública para qualquer visitante que faça o teste
CREATE POLICY "Permitir inserções públicas de participantes" 
ON public.participants FOR INSERT WITH CHECK (true);

-- Permitir leitura e edição completas apenas para administradores autenticados
CREATE POLICY "Acesso completo aos participantes para admins autenticados"
ON public.participants FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.admins WHERE email = auth.jwt()->>'email')
);

-- POLÍTICAS PARA A TABELA 'results'
-- Permitir inserção pública para qualquer visitante que finalize o teste
CREATE POLICY "Permitir inserções públicas de resultados" 
ON public.results FOR INSERT WITH CHECK (true);

-- Permitir leitura e edição completas apenas para administradores autenticados
CREATE POLICY "Acesso completo aos resultados para admins autenticados"
ON public.results FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.admins WHERE email = auth.jwt()->>'email')
);

-- POLÍTICAS PARA A TABELA 'admins'
-- Permitir leitura pública dos e-mails administrativos (usado na validação de login)
CREATE POLICY "Permitir leitura pública de administradores" 
ON public.admins FOR SELECT USING (true);

-- Permitir modificações na tabela de administradores apenas para outros administradores autenticados
CREATE POLICY "Acesso completo aos administradores para admins autenticados"
ON public.admins FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.admins WHERE email = auth.jwt()->>'email')
);

-- =========================================================================
-- INSERIR ADMINISTRADOR INICIAL DE EXEMPLO
-- Substitua 'seu-email-admin@exemplo.com' pelo e-mail do administrador real
-- que fará login via Supabase Auth.
-- =========================================================================
-- INSERT INTO public.admins (email, role) VALUES ('seu-email-admin@exemplo.com', 'admin');
