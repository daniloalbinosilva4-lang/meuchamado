-- Fixtures para o Ensaio de Backup (Fase 2J)
-- Contempla relacionamentos necessários para passar nas políticas de RLS

-- 1. Inserir Usuários de Auth
INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin_igreja_a@test.com'),
('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin_igreja_b@test.com')
ON CONFLICT DO NOTHING;

-- 2. Inserir Igrejas
INSERT INTO public.churches (id, name) VALUES
('11111111-1111-1111-1111-111111111111', 'Igreja A'),
('22222222-2222-2222-2222-222222222222', 'Igreja B')
ON CONFLICT DO NOTHING;

-- 3. Inserir Pessoas
INSERT INTO public.people (id, church_id, full_name, email) VALUES
('33333333-3333-3333-3333-333333333331', '11111111-1111-1111-1111-111111111111', 'Lider A', 'admin_igreja_a@test.com'),
('33333333-3333-3333-3333-333333333332', '22222222-2222-2222-2222-222222222222', 'Lider B', 'admin_igreja_b@test.com'),
('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Membro Comum A', 'membro_a@test.com')
ON CONFLICT DO NOTHING;

-- 4. Inserir User Profiles (Requisito para has_church_role)
INSERT INTO public.user_profiles (auth_user_id, display_name, status) VALUES
('00000000-0000-0000-0000-000000000001', 'Lider A', 'active'),
('00000000-0000-0000-0000-000000000002', 'Lider B', 'active')
ON CONFLICT DO NOTHING;

-- 5. Inserir Church Memberships (Requisito para has_church_role)
INSERT INTO public.church_memberships (church_id, auth_user_id, person_id, role, status, accepted_at) VALUES
('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333331', 'administrator', 'active', now()),
('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000002', '33333333-3333-3333-3333-333333333332', 'administrator', 'active', now())
ON CONFLICT DO NOTHING;
