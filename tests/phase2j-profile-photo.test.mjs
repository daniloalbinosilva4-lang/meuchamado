import test from "node:test";
import assert from "node:assert";
import fs from "node:fs/promises";

test("API prevents double confirmation by checking photo_url equality", async () => {
  const routeContent = await fs.readFile(
    new URL("../src/app/api/pessoas/[id]/photo/route.ts", import.meta.url),
    "utf8"
  );
  
  assert.match(
    routeContent,
    /if\s*\(\s*person\.photo_url\s*===\s*filePath\s*\)\s*\{[\s\S]*?return\s+NextResponse\.json/m,
    "Deve retornar 200 caso filePath já esteja vinculado"
  );

  assert.match(
    routeContent,
    /if\s*\(\s*expectedPhotoUrl\s*!==\s*undefined\s*&&\s*expectedPhotoUrl\s*!==\s*person\.photo_url\s*\)/m,
    "Deve falhar com 409 caso expectedPhotoUrl divirja do DB atual (corrida)"
  );

  // Testa se há double check apos updateError
  assert.match(
    routeContent,
    /const\s+\{\s*data:\s*checkData\s*\}\s*=\s*await\s+supabase\.from\("people"\)\.select\("photo_url"\)/m,
    "Deve fazer select novamente em updateError para garantir que não excluiremos uma vitória de concorrência"
  );
});

test("API always uses expectedPhotoUrl conditional update for POST", async () => {
  const routeContent = await fs.readFile(
    new URL("../src/app/api/pessoas/[id]/photo/route.ts", import.meta.url),
    "utf8"
  );

  assert.match(
    routeContent,
    /query\s*=\s*query\.eq\("photo_url",\s*person\.photo_url\)/,
    "O update usa eq(photo_url) para travar concorrência no upload"
  );
});

test("API requires Sharp decoding and validates extension", async () => {
  const routeContent = await fs.readFile(
    new URL("../src/app/api/pessoas/[id]/photo/route.ts", import.meta.url),
    "utf8"
  );

  assert.match(
    routeContent,
    /const\s+actualExt\s*=\s*await\s+decodeAndValidateImage\(\s*buffer\s*\);/,
    "Chama decodeAndValidateImage que depende do Sharp"
  );
  assert.match(
    routeContent,
    /if\s*\(\s*normalizedClientExt\s*!==\s*actualExt\s*\)/,
    "Extensão fornecida pelo cliente precisa bater com a lida pelo Sharp"
  );
});

test("DELETE requires expectedPhotoUrl and prevents deletion of active file in Storage RLS", async () => {
  const routeContent = await fs.readFile(
    new URL("../src/app/api/pessoas/[id]/photo/route.ts", import.meta.url),
    "utf8"
  );

  assert.match(
    routeContent,
    /if\s*\(\s*currentPhotoUrl\s*!==\s*expectedPhotoUrl\s*\)/,
    "DELETE recusa caso a foto já não seja a esperada"
  );

  const rlsContent = await fs.readFile(
    new URL("../supabase/migrations/20261001103000_setup_profile_photos_storage.sql", import.meta.url),
    "utf8"
  );

  assert.match(
    rlsContent,
    /NOT\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+public\.people\s+p\s+WHERE[\s\S]*?p\.photo_url\s*=\s*name\s*\)/m,
    "RLS de DELETE proíbe exclusão da foto ativa do banco"
  );
});

test("UI PersonAvatar has Save, Cancel, and clears states correctly", async () => {
  const uiContent = await fs.readFile(
    new URL("../src/app/pessoas/[id]/PersonAvatar.tsx", import.meta.url),
    "utf8"
  );

  assert.match(
    uiContent,
    /handleCancel\s*=\s*\(\)\s*=>\s*\{[^}]*URL\.revokeObjectURL\(previewUrl\)[^}]*setSelectedFile\(null\)/m,
    "Cancela corretamente objeto local"
  );
  
  // Não apagar a mensagem de erro ao cancelar
  assert.doesNotMatch(
    uiContent,
    /handleCancel\s*=\s*\(\)\s*=>\s*\{[^}]*setErrorMsg\(null\)[^}]*\}/m,
    "Cancelamento não deve limpar errorMsg"
  );

  assert.match(
    uiContent,
    /return\s*\(\s*\)\s*=>\s*\{\s*if\s*\(previewUrl\)\s*URL\.revokeObjectURL\(previewUrl\)/m,
    "Revoga objectUrl no unmount"
  );

  assert.match(
    uiContent,
    /onError=\{\(\)\s*=>\s*\{[\s\S]*setImgError\(true\)/m,
    "Fallback real via onError e state de erro"
  );
});
