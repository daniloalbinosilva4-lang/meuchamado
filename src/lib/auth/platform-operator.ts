export type PlatformOperator = {
  id: string;
  authUserId: string;
  status: "active" | "suspended";
  createdAt: string;
  createdBy: string | null;
};

export type PlatformOperatorFailure =
  | "unauthenticated"
  | "forbidden"
  | "database_error";

export type PlatformOperatorResult =
  | {
      ok: true;
      operator: PlatformOperator;
      user: {
        id: string;
        email?: string;
      };
    }
  | {
      ok: false;
      reason: PlatformOperatorFailure;
    };

export type SupabaseAuthClientLike = {
  auth: {
    getUser: () => Promise<{
      data: {
        user: {
          id: string;
          email?: string;
        } | null;
      };
      error: {
        message?: string;
        code?: string;
        status?: number;
      } | null;
    }>;
  };
};

export type PlatformOperatorRow = {
  id: string;
  auth_user_id: string;
  status: string;
  created_at: string;
  created_by: string | null;
};

export type SupabaseAdminClientLike = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: string) => {
        maybeSingle: () => PromiseLike<{
          data: PlatformOperatorRow | null;
          error: {
            message?: string;
            code?: string;
          } | null;
        }>;
      };
    };
  };
};

export type AdminClientFactory =
  | SupabaseAdminClientLike
  | (() =>
      | SupabaseAdminClientLike
      | Promise<SupabaseAdminClientLike>);

function sanitizeErrorCode(code: unknown): string {
  if (typeof code === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(code)) {
    return code;
  }
  return "unknown_error";
}

export async function verifyPlatformOperator(
  supabaseClient: SupabaseAuthClientLike,
  adminClientOrFactory: AdminClientFactory,
): Promise<PlatformOperatorResult> {
  // 1. Obter e validar a sessão do usuário antes de instanciar o cliente administrativo
  let userResult;
  try {
    userResult = await supabaseClient.auth.getUser();
  } catch {
    console.error(
      "[requirePlatformOperator] diagnostic_stage: auth_service_exception",
    );
    return { ok: false, reason: "database_error" };
  }

  const { data, error: userError } = userResult || {};

  if (userError) {
    // Distinguir indisponibilidade do serviço Auth (5xx) de ausência de sessão
    const isServiceUnavailable =
      typeof userError.status === "number" && userError.status >= 500;

    if (isServiceUnavailable) {
      console.error(
        "[requirePlatformOperator] diagnostic_stage: auth_service_unavailable",
        {
          code: sanitizeErrorCode(userError.code),
        },
      );
      return { ok: false, reason: "database_error" };
    }

    return { ok: false, reason: "unauthenticated" };
  }

  const user = data?.user;
  if (!user) {
    // Usuário anônimo: retorna unauthenticated imediatamente,
    // garantindo que o cliente administrativo nunca seja instanciado ou consultado.
    return { ok: false, reason: "unauthenticated" };
  }

  // 2. Instanciação segura do cliente administrativo somente após sessão confirmada
  let adminClient: SupabaseAdminClientLike;
  try {
    adminClient =
      typeof adminClientOrFactory === "function"
        ? await adminClientOrFactory()
        : adminClientOrFactory;
  } catch {
    console.error(
      "[requirePlatformOperator] diagnostic_stage: admin_client_init_error",
    );
    return { ok: false, reason: "database_error" };
  }

  // 3. Consulta à tabela de operadores com tratamento estrito de exceções
  let queryResult;
  try {
    queryResult = await adminClient
      .from("platform_operators")
      .select("id, auth_user_id, status, created_at, created_by")
      .eq("auth_user_id", user.id)
      .maybeSingle();
  } catch {
    console.error(
      "[requirePlatformOperator] diagnostic_stage: operator_query_exception",
    );
    return { ok: false, reason: "database_error" };
  }

  const { data: operator, error: operatorError } = queryResult || {};

  if (operatorError) {
    console.error(
      "[requirePlatformOperator] diagnostic_stage: operator_query_error",
      {
        code: sanitizeErrorCode(operatorError.code),
      },
    );
    return { ok: false, reason: "database_error" };
  }

  // 4. Verificação de autorização ativa
  if (!operator || operator.status !== "active") {
    return { ok: false, reason: "forbidden" };
  }

  return {
    ok: true,
    operator: {
      id: operator.id,
      authUserId: operator.auth_user_id,
      status: operator.status as "active" | "suspended",
      createdAt: operator.created_at,
      createdBy: operator.created_by,
    },
    user: {
      id: user.id,
      email: user.email,
    },
  };
}
