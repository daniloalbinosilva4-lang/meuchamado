-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202610210001_link_church_membership_person.sql
-- Finalidade: Permitir vinculação segura de contas (auth.users) a cadastros de pessoas (people)
-- Isolamento: Estritamente multi-tenant por church_id
-- Controle de Acesso: Apenas usuário com vínculo ativo pode associar sua conta
-- Titularidade Comprovada: Exige e-mail confirmado no Supabase Auth (auth.users.email_confirmed_at)
-- Anti-usurpação: Proíbe vinculação a terceiros sem correspondência comprovada de e-mail confirmado
-- Anti-ambiguidade: Bloqueia busca automática com erro explícito se múltiplos cadastros compartilharem o mesmo e-mail
-- Anti-duplicidade: Índice único parcial impede que uma mesma pessoa seja associada a duas contas ativas
-- Concorrência: Bloqueios transacionais FOR UPDATE evitam condições de corrida
-- Status: PROPOSTO (NÃO EXECUTAR EM PRODUÇÃO OU STAGING SEM AUTORIZAÇÃO EXPRESSA)
-- ==============================================================================

BEGIN;

-- 1. Garantir índice único de proteção contra duplicação de vínculos ativos
CREATE UNIQUE INDEX IF NOT EXISTS idx_church_memberships_unique_active_person
ON public.church_memberships (church_id, person_id)
WHERE person_id IS NOT NULL AND status = 'active';

-- 2. Definição da RPC com SECURITY DEFINER e isolamento rigoroso
CREATE OR REPLACE FUNCTION "public"."link_church_membership_person"(
  "target_church_id" "uuid",
  "target_person_id" "uuid" DEFAULT NULL::"uuid"
)
RETURNS TABLE (
  "membership_id" "uuid",
  "church_id" "uuid",
  "auth_user_id" "uuid",
  "person_id" "uuid",
  "person_name" "text",
  "status" "text"
)
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  caller_auth_user_id uuid;
  caller_email text;
  caller_email_confirmed boolean := false;
  caller_auth_user record;
  caller_profile record;
  caller_membership record;
  target_person record;
  existing_membership_with_person record;
  new_person_id uuid;
  final_person_name text;
  target_person_email text := '';
  matching_candidate_count int := 0;
  matching_person_id uuid;
begin
  -- 1. Validar usuário chamador autenticado via JWT criptográfico
  caller_auth_user_id := auth.uid();
  if caller_auth_user_id is null then
    raise exception 'Sessão não autenticada.';
  end if;

  -- 2. Obter e validar dados reais do usuário diretamente de auth.users (sem confiar apenas em claims)
  select
    u.id,
    nullif(trim(lower(coalesce(u.email, ''))), '') as email,
    (u.email_confirmed_at is not null) as is_email_confirmed
  into caller_auth_user
  from auth.users u
  where u.id = caller_auth_user_id;

  if caller_auth_user.id is null then
    raise exception 'Conta de autenticação não encontrada.';
  end if;

  caller_email := caller_auth_user.email;
  caller_email_confirmed := coalesce(caller_auth_user.is_email_confirmed, false);

  -- 3. Obter perfil do usuário chamador para complementar dados de contato
  select
    up.display_name,
    nullif(trim(coalesce(up.preferences->>'phone', '')), '') as phone
  into caller_profile
  from public.user_profiles up
  where up.auth_user_id = caller_auth_user_id;

  -- 4. Validar vínculo ativo na igreja informada com bloqueio transacional FOR UPDATE
  select cm.id, cm.church_id, cm.auth_user_id, cm.person_id, cm.role, cm.status
  into caller_membership
  from public.church_memberships cm
  where cm.auth_user_id = caller_auth_user_id
    and cm.church_id = target_church_id
    and cm.status = 'active'
  for update;

  if caller_membership.id is null then
    raise exception 'Vínculo ativo com a igreja informada não encontrado.';
  end if;

  -- 5. Idempotência: se a conta já possui person_id vinculado
  if caller_membership.person_id is not null then
    if target_person_id is null or target_person_id = caller_membership.person_id then
      select p.full_name into final_person_name
      from public.people p
      where p.id = caller_membership.person_id;

      return query
      select
        caller_membership.id as membership_id,
        target_church_id as church_id,
        caller_auth_user_id as auth_user_id,
        caller_membership.person_id as person_id,
        coalesce(final_person_name, 'Membro') as person_name,
        'already_linked'::text as status;
      return;
    else
      raise exception 'Esta conta já possui uma pessoa vinculada nesta igreja. Não é permitida a troca direta de identidade.';
    end if;
  end if;

  -- 6. Caso target_person_id seja fornecido: vincular a registro existente com validação anti-usurpação
  if target_person_id is not null then
    select p.id, p.church_id, p.full_name, p.situation, p.email, p.phone, p.metadata
    into target_person
    from public.people p
    where p.id = target_person_id
      and p.church_id = target_church_id
      and p.situation <> 'archived'
    for update;

    if target_person.id is null then
      raise exception 'Pessoa não encontrada na igreja ativa ou registro está arquivado.';
    end if;

    select cm.id, cm.auth_user_id
    into existing_membership_with_person
    from public.church_memberships cm
    where cm.church_id = target_church_id
      and cm.person_id = target_person_id
      and cm.id <> caller_membership.id
      and cm.status = 'active';

    if existing_membership_with_person.id is not null then
      raise exception 'Esta pessoa já está associada a outra conta de acesso.';
    end if;

    target_person_email := nullif(trim(lower(coalesce(target_person.email, ''))), '');

    -- Validação Anti-Usurpação Estrita:
    -- Permitido se:
    -- A) Proveniência explícita: metadata->>'created_for_auth_user_id' coincide com o chamador
    -- B) Correspondência exata de e-mail E confirmação efetiva de titularidade no Supabase Auth
    if coalesce(target_person.metadata->>'created_for_auth_user_id', '') <> caller_auth_user_id::text then
      if caller_email is null or target_person_email is null or caller_email <> target_person_email then
        raise exception 'Não é permitido vincular uma pessoa cujos dados comprovados de contato não correspondem à conta autenticada.';
      end if;

      if not caller_email_confirmed then
        raise exception 'A vinculação a cadastro preexistente exige que o e-mail da conta de acesso esteja confirmado no Supabase Auth.';
      end if;
    end if;

    new_person_id := target_person.id;
    final_person_name := target_person.full_name;

    update public.people
    set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'linked_by_auth_user_id', caller_auth_user_id,
          'linked_at', now()
        ),
        updated_at = now()
    where id = new_person_id;

  -- 7. Caso target_person_id seja NULL: busca automática diferenciando ausência, unicidade e ambiguidade
  else
    if caller_email is not null then
      -- Verificar se existem cadastros com este e-mail nesta igreja
      select count(*)
      into matching_candidate_count
      from public.people p
      where p.church_id = target_church_id
        and p.situation <> 'archived'
        and lower(trim(p.email)) = caller_email;

      -- Ambiguidade: mais de uma pessoa encontrada com o mesmo e-mail nesta igreja
      if matching_candidate_count > 1 then
        raise exception 'Foram encontrados múltiplos cadastros com este e-mail nesta igreja. Resolução administrativa necessária.';
      end if;

      -- Correspondência única encontrada
      if matching_candidate_count = 1 then
        -- Buscar e bloquear o único cadastro correspondente se estiver disponível para vínculo
        select p.id, p.full_name
        into matching_person_id, final_person_name
        from public.people p
        where p.church_id = target_church_id
          and p.situation <> 'archived'
          and lower(trim(p.email)) = caller_email
          and not exists (
            select 1 from public.church_memberships cm
            where cm.church_id = target_church_id
              and cm.person_id = p.id
              and cm.status = 'active'
          )
        for update;

        -- Se o único registro já estiver associado a outra conta ativa
        if matching_person_id is null then
          raise exception 'O cadastro correspondente a este e-mail já está associado a outra conta de acesso.';
        end if;

        -- Exigir confirmação efetiva de e-mail no Auth antes de associar ao cadastro preexistente
        if not caller_email_confirmed then
          raise exception 'Existe um cadastro com este e-mail, mas o e-mail da conta de acesso ainda não foi confirmado no Supabase Auth. Confirme seu e-mail antes de vincular.';
        end if;

        new_person_id := matching_person_id;

        update public.people
        set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
              'linked_by_auth_user_id', caller_auth_user_id,
              'linked_at', now()
            ),
            updated_at = now()
        where id = new_person_id;
      end if;
    end if;

    -- Nenhuma correspondência preexistente: criar novo cadastro seguro individual
    if new_person_id is null then
      insert into public.people (
        church_id,
        full_name,
        preferred_name,
        email,
        phone,
        origin,
        situation,
        metadata
      )
      values (
        target_church_id,
        coalesce(caller_profile.display_name, 'Membro ' || caller_membership.role),
        coalesce(caller_profile.display_name, 'Membro'),
        caller_email,
        caller_profile.phone,
        'account_link',
        'active',
        jsonb_build_object(
          'created_for_auth_user_id', caller_auth_user_id,
          'role', caller_membership.role,
          'linked_at', now()
        )
      )
      returning id, full_name into new_person_id, final_person_name;
    end if;
  end if;

  -- 8. Atualizar church_memberships com o person_id
  update public.church_memberships
  set person_id = new_person_id,
      updated_at = now()
  where id = caller_membership.id;

  return query
  select
    caller_membership.id as membership_id,
    target_church_id as church_id,
    caller_auth_user_id as auth_user_id,
    new_person_id as person_id,
    coalesce(final_person_name, 'Membro') as person_name,
    'linked'::text as status;
end;
$$;

ALTER FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") TO "service_role";

COMMIT;
