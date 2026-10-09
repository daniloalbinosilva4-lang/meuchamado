-- supabase/migrations/20261001103000_setup_profile_photos_storage.sql

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-photos',
  'profile-photos',
  false,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 1. Leitura (SELECT)
CREATE POLICY "Permitir leitura de fotos da própria igreja" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'profile-photos' AND
  array_length(string_to_array(name, '/'), 1) = 3 AND
  (string_to_array(name, '/'))[1] IN (
    SELECT church_id::text
    FROM public.church_memberships
    WHERE auth_user_id = auth.uid()
      AND status = 'active'
      AND accepted_at IS NOT NULL
  ) AND
  EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id::text = (string_to_array(name, '/'))[2]
      AND p.church_id::text = (string_to_array(name, '/'))[1]
  ) AND
  (string_to_array(name, '/'))[3] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|jpeg)$'
);

-- 2. Inserção (INSERT)
CREATE POLICY "Permitir inserção de fotos para administradores" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'profile-photos' AND
  array_length(string_to_array(name, '/'), 1) = 3 AND
  (string_to_array(name, '/'))[1] IN (
    SELECT church_id::text
    FROM public.church_memberships
    WHERE auth_user_id = auth.uid()
      AND status = 'active'
      AND accepted_at IS NOT NULL
      AND role IN ('owner', 'administrator', 'pastor')
  ) AND
  EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id::text = (string_to_array(name, '/'))[2]
      AND p.church_id::text = (string_to_array(name, '/'))[1]
  ) AND
  (string_to_array(name, '/'))[3] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|jpeg)$'
);

-- UPDATE removido: uploads de fotos usam upsert:false e geram um UUID único por arquivo.

-- 3. Exclusão (DELETE)
-- A exclusão deve falhar se o arquivo ainda estiver ativamente vinculado na tabela people
CREATE POLICY "Permitir exclusão de fotos para administradores" ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'profile-photos' AND
  array_length(string_to_array(name, '/'), 1) = 3 AND
  (string_to_array(name, '/'))[1] IN (
    SELECT church_id::text
    FROM public.church_memberships
    WHERE auth_user_id = auth.uid()
      AND status = 'active'
      AND accepted_at IS NOT NULL
      AND role IN ('owner', 'administrator', 'pastor')
  ) AND
  NOT EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id::text = (string_to_array(name, '/'))[2]
      AND p.photo_url = name
  ) AND
  (string_to_array(name, '/'))[3] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|jpeg)$'
);
