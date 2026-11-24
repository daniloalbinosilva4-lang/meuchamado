/**
 * Script de Invocação Autenticada Real: link-staging-person-real.ts
 * 
 * Executa o vínculo pastoral no Supabase Staging através de uma SESSÃO REAL DO USUÁRIO
 * autenticado via GoTrue (Supabase Auth), eliminando qualquer falsificação de claims ou impersonação no SQL Editor.
 * 
 * Uso:
 *   npx tsx scripts/link-staging-person-real.ts
 */

import { createClient } from '@supabase/supabase-js';
import * as readline from 'node:readline';
import { stdin as input, stdout as output } from 'node:process';

const STAGING_URL = 'https://shdtswqrwrqyzrcvwcgu.supabase.co';
const STAGING_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNoZHRzd3Fyd3JxeXpyY3Z3Y2d1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIzNjE2NTQsImV4cCI6MjEwNzkzNzY1NH0.cQ4N5ppvObrk2eIRwXhYzC3XpD6Qho6dnGFCMqtUerQ';
const TESTE_CHURCH_ID = '91b66075-0300-461f-a731-4f2f337f8332';
const OWNER_EMAIL = 'daniloalbino@live.com';

function askPasswordMasked(query: string): Promise<string> {
  return new Promise((resolve) => {
    output.write(query);
    if (!input.isTTY) {
      const rl = readline.createInterface({ input, output });
      rl.question('', (ans) => {
        rl.close();
        resolve(ans);
      });
      return;
    }

    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');

    let password = '';
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\n' || char === '\r' || char === '\u0004') {
          input.setRawMode(false);
          input.pause();
          input.removeListener('data', onData);
          output.write('\n');
          resolve(password);
          return;
        } else if (char === '\u0003') {
          input.setRawMode(false);
          input.pause();
          input.removeListener('data', onData);
          output.write('\n');
          process.exit(1);
        } else if (char === '\b' || char === '\x7f') {
          if (password.length > 0) {
            password = password.slice(0, -1);
            output.write('\b \b');
          }
        } else {
          password += char;
          output.write('*');
        }
      }
    };

    input.on('data', onData);
  });
}

async function main() {
  console.log('=== MEU CHAMADO — VÍNCULO AUTENTICADO REAL NO STAGING ===');
  console.log('Ambiente:', STAGING_URL);
  console.log('Igreja Alvo:', TESTE_CHURCH_ID, '(Teste Church)');
  console.log('Usuário:', OWNER_EMAIL);

  let password = process.env.STAGING_OWNER_PASSWORD;

  if (!password) {
    password = await askPasswordMasked(`Informe a senha da conta ${OWNER_EMAIL} no Staging: `);
  }

  if (!password || !password.trim()) {
    console.error('ERRO: Senha não informada. Operação cancelada.');
    process.exit(1);
  }

  // 1. Inicializar cliente Supabase oficial com chave anônima pública
  const supabase = createClient(STAGING_URL, STAGING_ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // 2. Autenticação REAL via GoTrue (Supabase Auth)
  console.log('\n[1/3] Autenticando usuário via GoTrue...');
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: OWNER_EMAIL,
    password: password.trim(),
  });

  if (authError || !authData.user || !authData.session) {
    console.error('ERRO na autenticação:', authError?.message || 'Sessão nula');
    process.exit(1);
  }

  console.log('✓ Sessão criptográfica estabelecida com sucesso!');
  console.log('  Auth User ID:', authData.user.id);
  console.log('  E-mail confirmado:', authData.user.email);
  console.log('  Sessão JWT: Ativa e válida (token protegido)');

  // 3. Invocação da RPC link_church_membership_person com o Bearer Token real
  console.log('\n[2/3] Invocando RPC link_church_membership_person nativamente via client SDK...');
  const { data: rpcData, error: rpcError } = await supabase.rpc('link_church_membership_person', {
    target_church_id: TESTE_CHURCH_ID,
    target_person_id: null,
  });

  if (rpcError) {
    console.error('ERRO na execução da RPC:', rpcError.message);
    console.error('Detalhes:', rpcError.details, rpcError.hint);
    process.exit(1);
  }

  console.log('✓ Resposta da RPC recebida com sucesso:');
  console.dir(rpcData, { depth: null });

  // 4. Verificação de integridade pós-vínculo
  console.log('\n[3/3] Verificando membros da Teste Church...');
  const { data: membershipData, error: membershipError } = await supabase
    .from('church_memberships')
    .select('id, church_id, auth_user_id, role, status, person_id')
    .eq('church_id', TESTE_CHURCH_ID)
    .eq('auth_user_id', authData.user.id)
    .single();

  if (membershipError) {
    console.warn('Aviso ao consultar membresia:', membershipError.message);
  } else {
    console.log('✓ Membresia atualizada:', membershipData);
  }

  console.log('\n=== OPERAÇÃO CONCLUÍDA COM SUCESSO E SEM FALSIFICAÇÃO DE CLAIMS ===');
}

main().catch((err) => {
  console.error('Erro fatal inesperado:', err);
  process.exit(1);
});
