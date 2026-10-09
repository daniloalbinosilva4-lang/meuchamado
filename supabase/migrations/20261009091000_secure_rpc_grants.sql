-- Revogar EXECUTE public e anon nas funcoes RPC de perfil
REVOKE EXECUTE ON FUNCTION public.prepare_profile_photo_upload(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_profile_photo_upload(uuid, uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.remove_profile_photo(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_profile_photo(uuid, uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text) TO authenticated;