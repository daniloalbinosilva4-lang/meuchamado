import { NextResponse } from "next/server";
import { resolveCurrentChurchContext, CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import { enforceApiWriteBillingGuard } from "@/lib/billing/guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import sharp from "sharp";
import { SupabaseClient } from "@supabase/supabase-js";
import crypto from "crypto";

export interface PhotoRequest {
  json: () => Promise<unknown>;
  headers?: {
    get: (name: string) => string | null;
  };
}

export interface MinimalSupabaseDbChain {
  eq: (column: string, value: unknown) => MinimalSupabaseDbChain;
  is: (column: string, value: unknown) => MinimalSupabaseDbChain;
  select: (columns?: string) => MinimalSupabaseDbChain;
  maybeSingle: () => Promise<{ data: Record<string, unknown> | null, error: Error | null }>;
}

export interface MinimalSupabaseClient {
  from: (table: string) => {
    select: (columns?: string) => MinimalSupabaseDbChain;
    update: (payload: Record<string, unknown>) => MinimalSupabaseDbChain;
  };
  storage: {
    from: (bucket: string) => {
      download: (path: string) => Promise<{ data: Blob | null; error: Error | null }>;
      remove: (paths: string[]) => Promise<{ data: unknown[] | null; error: Error | null }>;
      list: (folder: string, options?: Record<string, unknown>) => Promise<{ data: { name: string }[] | null; error: Error | null }>;
    }
  }
  rpc: (fn: string, params?: Record<string, unknown>) => Promise<{ data: unknown; error: Error | null }>;
  auth: {
    getUser: () => Promise<{ data: { user: { id: string } | null }; error: Error | null }>;
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_EXT_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

function isSameOrigin(request: PhotoRequest): boolean {
  if (!request.headers) return true;
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host");

  if (!origin) return true;
  if (!host) return false;

  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

async function decodeAndValidateImage(buffer: ArrayBuffer): Promise<'jpg' | 'png' | 'webp' | null> {
  try {
    const image = sharp(buffer, { limitInputPixels: 8000 * 8000 });
    const metadata = await image.metadata();

    if (!metadata.width || !metadata.height) return null;

    await image.stats();

    if (metadata.format === 'jpeg') return 'jpg';
    if (metadata.format === 'png') return 'png';
    if (metadata.format === 'webp') return 'webp';

    return null;
  } catch {
    return null;
  }
}

export function generateValidationProof(
  userId: string,
  churchId: string,
  personId: string,
  filePath: string,
  expectedPhotoUrl: string | null
): { kid: string; exp: number; signature: string } {
  const kid = process.env.PHOTO_VALIDATION_KEY_ID;
  const secretHex = process.env.PHOTO_VALIDATION_SECRET;

  if (!kid || !secretHex) {
    throw new Error("Configuração HMAC ausente no servidor.");
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(kid) || !uuidRegex.test(userId) || !uuidRegex.test(churchId) || !uuidRegex.test(personId)) {
    throw new Error("UUID(s) inválido(s) para assinatura.");
  }

  if (!/^[0-9a-fA-F]{64,}$/.test(secretHex) || secretHex.length % 2 !== 0) {
    throw new Error("Segredo inválido (exigido hexadecimal par de no mínimo 64 caracteres).");
  }

  // expectedPhotoUrl aceita NULL ou caminho válido. String vazia é rejeitada.
  if (expectedPhotoUrl === "") {
    throw new Error("expectedPhotoUrl não pode ser string vazia.");
  }

  const expectedPathRegex = new RegExp(`^${churchId}/${personId}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png|webp)$`, 'i');
  if (!expectedPathRegex.test(filePath)) {
    throw new Error("O caminho do arquivo a validar não pertence à igreja e pessoa informadas.");
  }

  if (expectedPhotoUrl && !expectedPathRegex.test(expectedPhotoUrl)) {
    throw new Error("O caminho do arquivo esperado possui formato inválido.");
  }

  if (filePath.includes('|') || (expectedPhotoUrl && expectedPhotoUrl.includes('|'))) {
    throw new Error("Formato de caminho inválido.");
  }

  const exp = Math.floor(Date.now() / 1000) + 300; // 5 minutos
  const payload = `v1|${kid}|${userId}|${churchId}|${personId}|${filePath}|${expectedPhotoUrl || ''}|${exp}`;

  const signature = crypto.createHmac('sha256', Buffer.from(secretHex, 'hex')).update(payload, 'utf8').digest('hex');

  if (signature.length !== 64) {
    throw new Error("Falha interna de criptografia (assinatura deve ter 64 caracteres).");
  }

  return { kid, exp, signature };
}

async function performStorageCleanup(
  supabase: MinimalSupabaseClient,
  filePath: string,
  churchId: string,
  personId: string
): Promise<{ success: boolean; warning?: string }> {
  const expectedPathRegex = new RegExp(`^${churchId}/${personId}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png|webp)$`, 'i');
  if (!expectedPathRegex.test(filePath)) {
    return { success: false, warning: "Caminho do arquivo não pertence à igreja/pessoa." };
  }

  const { data: intentData, error: intentError } = await supabase.from('person_photo_intents')
    .select('status')
    .eq('file_path', filePath)
    .maybeSingle();

  if (intentError || !intentData || intentData.status !== 'obsolete') {
    return { success: false, warning: "Arquivo não está marcado como obsolete no banco de dados." };
  }

  const { data: removeData, error: removeError } = await supabase.storage.from("profile-photos").remove([filePath]);
  if (removeError) {
    return { success: false, warning: "Exclusão do arquivo falhou no Storage." };
  }

  const fileName = filePath.split('/').pop() || "";
  const removedFiles = (removeData || []) as Array<{ name?: string; id?: string }>;
  const removedOk = removedFiles.some(f => f.name === fileName || f.name === filePath);
  if (removedOk) {
    return { success: true };
  }

  const { data: listData, error: listError } = await supabase.storage.from("profile-photos").list(`${churchId}/${personId}`, { search: fileName });
  if (listError || !listData) {
    return { success: false, warning: "Não foi possível comprovar a exclusão do arquivo." };
  }

  const listedFiles = listData as Array<{ name?: string }>;
  const exists = listedFiles.some(f => f.name === fileName);
  if (exists) {
    return { success: false, warning: "Exclusão do arquivo foi bloqueada." };
  }

  return { success: true };
}

export async function executePrepareLogic(
  request: PhotoRequest,
  params: { id: string },
  injectedSupabase: MinimalSupabaseClient | null,
  injectedContext: CurrentChurchContextResult | null
) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
    }

    const { id } = params;
    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json({ message: "Identificador de pessoa inválido." }, { status: 400 });
    }

    const rawBody = await request.json().catch(() => ({}));
    if (typeof rawBody !== "object" || rawBody === null) {
      return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
    }
    const body = rawBody as Record<string, unknown>;
    const ext = body.ext as string | undefined;

    if (!ext || !['jpg', 'png', 'webp'].includes(ext)) {
      return NextResponse.json({ message: "Extensão inválida." }, { status: 400 });
    }

    let supabase = injectedSupabase;
    if (!supabase) supabase = await createServerSupabaseClient() as unknown as MinimalSupabaseClient;
    const contextResult = injectedContext || await resolveCurrentChurchContext(supabase as unknown as SupabaseClient);

    if (!contextResult.ok) {
      return NextResponse.json(
        { message: contextResult.reason === "unauthenticated" ? "Sessão expirada." : "Sem permissão." },
        { status: contextResult.reason === "unauthenticated" ? 401 : 403 }
      );
    }

    const { context } = contextResult;
    const canManagePerson = ["owner", "administrator", "pastor"].includes(context.role) || (context.personId !== null && context.personId === id);
    if (!canManagePerson) {
      return NextResponse.json({ message: "Você não possui permissão para editar pessoas." }, { status: 403 });
    }

    const billingBlock = await enforceApiWriteBillingGuard(
      context,
      "/api/pessoas/photo",
      { supabaseClient: injectedSupabase ?? undefined },
    );
    if (billingBlock) {
      return billingBlock;
    }

    const { data: filePath, error } = await supabase.rpc('prepare_profile_photo_upload', {
      p_church_id: contextResult.context.churchId,
      p_person_id: id,
      p_ext: ext
    });

    if (error) {
      return NextResponse.json({ message: error.message }, { status: 400 });
    }

    return NextResponse.json({ filePath }, { status: 200 });
  } catch {
    return NextResponse.json({ message: "Erro interno no servidor." }, { status: 500 });
  }
}

export async function executePostLogic(
  request: PhotoRequest,
  params: { id: string },
  injectedSupabase: MinimalSupabaseClient | null,
  injectedContext: CurrentChurchContextResult | null,
  testBarrier?: () => Promise<void>
) {
  let supabase = injectedSupabase;

  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
    }

    const { id } = params;
    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json({ message: "Identificador de pessoa inválido." }, { status: 400 });
    }

    const rawBody = await request.json().catch(() => ({}));
    if (typeof rawBody !== "object" || rawBody === null) {
      return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
    }
    const body = rawBody as Record<string, unknown>;
    const filePath = body.filePath as string | undefined;
    const expectedPhotoUrl = body.expectedPhotoUrl;
    const orphanedPhotoUrl = body.orphanedPhotoUrl as string | undefined;

    if (expectedPhotoUrl === undefined) {
      return NextResponse.json({ message: "expectedPhotoUrl explícito é obrigatório." }, { status: 400 });
    }
    if (expectedPhotoUrl === "") {
      return NextResponse.json({ message: "expectedPhotoUrl não pode ser vazio. Use null para vínculo inicial." }, { status: 400 });
    }
    if (expectedPhotoUrl !== null && typeof expectedPhotoUrl !== 'string') {
      return NextResponse.json({ message: "expectedPhotoUrl inválido." }, { status: 400 });
    }

    if (!supabase) supabase = await createServerSupabaseClient() as unknown as MinimalSupabaseClient;
    const contextResult = injectedContext || await resolveCurrentChurchContext(supabase as unknown as SupabaseClient);

    if (!contextResult.ok) {
      return NextResponse.json(
        { message: contextResult.reason === "unauthenticated" ? "Sessão expirada." : "Sem permissão." },
        { status: contextResult.reason === "unauthenticated" ? 401 : 403 }
      );
    }

    const { context } = contextResult;
    const canManagePerson = ["owner", "administrator", "pastor"].includes(context.role) || (context.personId !== null && context.personId === id);
    if (!canManagePerson) {
      return NextResponse.json({ message: "Você não possui permissão para editar pessoas." }, { status: 403 });
    }

    const billingBlock = await enforceApiWriteBillingGuard(
      context,
      "/api/pessoas/photo",
      { supabaseClient: injectedSupabase ?? undefined },
    );
    if (billingBlock) {
      return billingBlock;
    }

    // LIMPEZA ÓRFÃ SEGURA
    if (orphanedPhotoUrl) {
      if (typeof orphanedPhotoUrl !== "string") return NextResponse.json({ message: "Caminho órfão inválido." }, { status: 400 });
      if (!orphanedPhotoUrl.startsWith(`${context.churchId}/${id}/`)) {
        return NextResponse.json({ message: "Não é permitido limpar arquivos de outra pessoa/igreja." }, { status: 403 });
      }
      const orphanRegex = new RegExp(`^${context.churchId}/${id}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png|webp)$`, 'i');
      if (!orphanRegex.test(orphanedPhotoUrl)) {
        return NextResponse.json({ message: "Caminho do arquivo órfão inválido." }, { status: 400 });
      }
      const { data: pCheck } = await supabase.from("people").select("photo_url").eq("id", id).maybeSingle();
      if (pCheck?.photo_url === orphanedPhotoUrl) {
         return NextResponse.json({ message: "O arquivo informado é o oficial atual, não pode ser limpo desta forma." }, { status: 400 });
      }

      const cleanup = await performStorageCleanup(supabase, orphanedPhotoUrl, context.churchId, id);

      if (!cleanup.success) {
        if (cleanup.warning?.includes("bloqueada") || cleanup.warning?.includes("não está marcado como obsolete")) {
           return NextResponse.json({ message: "Não foi possível remover o arquivo: " + cleanup.warning }, { status: 403 });
        }
        return NextResponse.json({ message: cleanup.warning || "Falha na limpeza." }, { status: 500 });
      }
      return NextResponse.json({ message: "Limpeza segura concluída." }, { status: 200 });
    }

    // UPLOAD REGULAR
    if (!filePath || typeof filePath !== "string") {
      return NextResponse.json({ message: "Caminho do arquivo inválido." }, { status: 400 });
    }

    if (expectedPhotoUrl !== null) {
      const expectedRegex = new RegExp(`^${context.churchId}/${id}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png|webp)$`, 'i');
      if (!expectedRegex.test(expectedPhotoUrl)) {
        return NextResponse.json({ message: "Caminho da foto esperada possui formato inválido." }, { status: 400 });
      }
    }

    const pathParts = filePath.split("/");
    if (pathParts.length !== 3 || pathParts[0] !== context.churchId || pathParts[1] !== id || !UUID_EXT_REGEX.test(pathParts[2])) {
      return NextResponse.json({ message: "Caminho do arquivo não autorizado ou estrutura inválida." }, { status: 400 });
    }
    const clientExt = pathParts[2].split(".").pop()?.toLowerCase();

    const { data: person, error: personError } = await supabase
      .from("people")
      .select("id, photo_url")
      .eq("id", id)
      .eq("church_id", context.churchId)
      .maybeSingle();

    if (personError || !person) return NextResponse.json({ message: "Pessoa não encontrada na sua igreja." }, { status: 404 });

    const { data: fileBlob, error: downloadError } = await supabase.storage.from("profile-photos").download(filePath);
    if (downloadError || !fileBlob) {
      return NextResponse.json({ message: "Arquivo não encontrado no Storage." }, { status: 400 });
    }

    if (fileBlob.size === 0 || fileBlob.size > 5 * 1024 * 1024) {
      return NextResponse.json({ message: "O arquivo excede o limite de 5MB ou está vazio." }, { status: 400 });
    }

    const buffer = await fileBlob.arrayBuffer();
    const actualExt = await decodeAndValidateImage(buffer);
    if (!actualExt) {
      return NextResponse.json({ message: "Arquivo corrompido, truncado ou não suportado (exigido JPG/PNG/WebP)." }, { status: 400 });
    }

    const normalizedClientExt = clientExt === 'jpeg' ? 'jpg' : clientExt;
    if (normalizedClientExt !== actualExt) {
      return NextResponse.json({ message: "Extensão de arquivo incompatível com seu conteúdo real." }, { status: 400 });
    }

    if (expectedPhotoUrl !== person.photo_url && filePath !== person.photo_url) {
      return NextResponse.json({ message: "Conflito: A foto foi alterada em outra janela. Atualize a página." }, { status: 409 });
    }

    // Ponto de injeção da barreira de teste para simular corrida entre este update e o delete da limpeza
    if (testBarrier) await testBarrier();

    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return NextResponse.json({ message: "Usuário não autenticado." }, { status: 401 });
    }

    let proof;
    try {
      proof = generateValidationProof(
        authData.user.id,
        context.churchId,
        id,
        filePath,
        expectedPhotoUrl as string | null
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro desconhecido";
      return NextResponse.json({ message: "Erro ao gerar prova de validação: " + msg }, { status: 500 });
    }

    const { error: rpcError } = await supabase.rpc('confirm_profile_photo', {
      p_church_id: context.churchId,
      p_person_id: id,
      p_file_path: filePath,
      p_expected_photo: expectedPhotoUrl as string | null,
      p_proof_kid: proof.kid,
      p_proof_exp: proof.exp,
      p_proof_signature: proof.signature
    });

    if (rpcError) {
      return NextResponse.json({ message: "Conflito ao confirmar a foto. " + rpcError.message }, { status: 409 });
    }

    if (expectedPhotoUrl) {
      const cleanup = await performStorageCleanup(supabase, expectedPhotoUrl, context.churchId, id);

      if (!cleanup.success) {
        return NextResponse.json(
          { photo_url: filePath, orphanedPhotoUrl: expectedPhotoUrl, warning: "Vínculo salvo. " + (cleanup.warning || "Erro na limpeza.") },
          { status: 207 }
        );
      }
    }

    return NextResponse.json({ photo_url: filePath }, { status: 200 });
  } catch {
    return NextResponse.json({ message: "Erro interno no servidor." }, { status: 500 });
  }
}

export async function executeDeleteLogic(
  request: PhotoRequest,
  params: { id: string },
  injectedSupabase: MinimalSupabaseClient | null,
  injectedContext: CurrentChurchContextResult | null
) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
    }

    const { id } = params;
    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json({ message: "Identificador de pessoa inválido." }, { status: 400 });
    }

    const rawBody = await request.json().catch(() => ({}));
    if (typeof rawBody !== "object" || rawBody === null) {
      return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
    }
    const body = rawBody as Record<string, unknown>;
    const expectedPhotoUrl = body.expectedPhotoUrl;

    if (!expectedPhotoUrl || typeof expectedPhotoUrl !== "string") {
      return NextResponse.json({ message: "expectedPhotoUrl explícito é obrigatório." }, { status: 400 });
    }

    let supabase = injectedSupabase;
    if (!supabase) supabase = await createServerSupabaseClient() as unknown as MinimalSupabaseClient;

    const contextResult = injectedContext || await resolveCurrentChurchContext(supabase as unknown as SupabaseClient);

    if (!contextResult.ok) {
      return NextResponse.json(
        { message: contextResult.reason === "unauthenticated" ? "Sessão expirada." : "Sem permissão." },
        { status: contextResult.reason === "unauthenticated" ? 401 : 403 }
      );
    }

    const { context } = contextResult;
    const canManagePerson = ["owner", "administrator", "pastor"].includes(context.role) || (context.personId !== null && context.personId === id);
    if (!canManagePerson) {
      return NextResponse.json({ message: "Você não possui permissão para editar pessoas." }, { status: 403 });
    }

    const billingBlock = await enforceApiWriteBillingGuard(
      context,
      "/api/pessoas/photo",
      { supabaseClient: injectedSupabase ?? undefined },
    );
    if (billingBlock) {
      return billingBlock;
    }

    const expectedRegex = new RegExp(`^${context.churchId}/${id}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png|webp)$`, 'i');
    if (!expectedRegex.test(expectedPhotoUrl)) {
      return NextResponse.json({ message: "Caminho da foto esperada inválido ou não pertence a esta pessoa." }, { status: 400 });
    }

    const { error: rpcError } = await supabase.rpc('remove_profile_photo', {
      p_church_id: context.churchId,
      p_person_id: id,
      p_expected_photo: expectedPhotoUrl
    });

    if (rpcError) {
      if (rpcError.message.includes("já não possui foto")) return NextResponse.json({ message: "A pessoa já não possui foto." }, { status: 200 });
      if (rpcError.message.includes("não encontrada")) return NextResponse.json({ message: "Pessoa não encontrada." }, { status: 404 });
      return NextResponse.json({ message: "Conflito ao remover o vínculo: " + rpcError.message }, { status: 409 });
    }

    const cleanup = await performStorageCleanup(supabase, expectedPhotoUrl, context.churchId, id);
    if (!cleanup.success) {
      return NextResponse.json(
        { orphanedPhotoUrl: expectedPhotoUrl, warning: "Vínculo removido do banco. " + (cleanup.warning || "Erro na exclusão do arquivo.") },
        { status: 207 }
      );
    }

    return NextResponse.json({ message: "Foto removida com sucesso." }, { status: 200 });
  } catch {
    return NextResponse.json({ message: "Erro inesperado." }, { status: 500 });
  }
}
