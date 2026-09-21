import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { churchName, userName, email, password } = body;

    const cleanChurchName = churchName?.trim();
    const cleanUserName = userName?.trim();
    const cleanEmail = email?.trim()?.toLowerCase();

    if (!cleanChurchName || !cleanUserName || !cleanEmail || !password) {
      return NextResponse.json(
        { error: "Dados incompletos fornecidos." },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "A senha deve ter pelo menos 6 caracteres." },
        { status: 400 }
      );
    }

    const serverClient = await createServerSupabaseClient();
    
    // Criar o usuário respeitando PKCE e Confirmação de Email
    const { data: authData, error: authError } = await serverClient.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          full_name: cleanUserName,
        },
      },
    });

    if (authError) {
      // Caso retorne um erro explícito de usuário existente
      if (authError.message.toLowerCase().includes("already registered")) {
        return NextResponse.json(
          { error: "Este e-mail já está cadastrado. Entre ou utilize a recuperação de senha." },
          { status: 400 }
        );
      }

      // Erros de validação (ex: senha fraca do Supabase retorna 422)
      if (authError.status === 422) {
        return NextResponse.json(
          { error: "Os dados informados não atendem aos requisitos de cadastro. Verifique o e-mail e a senha e tente novamente." },
          { status: 400 }
        );
      }

      // Fallback genérico e seguro
      return NextResponse.json(
        { error: "Não foi possível criar a conta. Tente novamente." },
        { status: 400 }
      );
    }

    const user = authData.user;
    
    if (!user) {
      return NextResponse.json(
        { error: "Erro interno ao gerar o usuário." },
        { status: 500 }
      );
    }

    // Segurança Supabase: Em configurações padrão, se o usuário já existe e tenta 
    // assinar de novo, o Supabase retorna uma conta "fake" (identities vazio) para 
    // evitar enumeração de e-mail. Vamos bloquear isso.
    if (user.identities && user.identities.length === 0) {
      return NextResponse.json(
        { error: "Este e-mail já está cadastrado. Entre ou utilize a recuperação de senha." },
        { status: 400 }
      );
    }

    // O usuário é efetivamente NOVO. Vamos criar o Tenant.
    // Importante: usamos Service Role Server-Side para bypass de RLS temporário
    const adminClient = createAdminSupabaseClient();
    let compensationNeeded = false;

    try {
      const { data: church, error: churchError } = await adminClient
        .from("churches")
        .insert({
          name: cleanChurchName,
          status: "active",
        })
        .select("id")
        .single();

      if (churchError || !church) {
        throw new Error("Falha ao criar o registro da igreja.");
      }

      const { error: membershipError } = await adminClient
        .from("church_memberships")
        .insert({
          church_id: church.id,
          auth_user_id: user.id,
          role: "owner",
          status: "active",
          is_primary: true,
          accepted_at: new Date().toISOString(),
        });

      if (membershipError) {
        throw new Error("Falha ao vincular o usuário à igreja.");
      }

    } catch {
      compensationNeeded = true;
      // Logamos uma mensagem genérica limpa sem expor PII, SQL ou Tokens
      console.error("[register-church] Erro técnico na criação do tenant de nova igreja.");
    }

    // Tratamento Compensatório Isolado
    if (compensationNeeded) {
      try {
        // Exclusão estrita apenas do usuário recém-criado na MESMA requisição
        await adminClient.auth.admin.deleteUser(user.id);
        console.log(`[register-church] Rollback: Usuário órfão recém-criado foi excluído com sucesso.`);
      } catch {
        console.error("[register-church] Falha na exclusão compensatória do usuário recém-criado.");
      }
      
      return NextResponse.json(
        { error: "Não foi possível concluir o cadastro. Tente novamente." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true }, { status: 201 });

  } catch {
    console.error("[register-church] Erro inesperado no fluxo de cadastro.");
    return NextResponse.json(
      { error: "Erro interno no servidor." },
      { status: 500 }
    );
  }
}
