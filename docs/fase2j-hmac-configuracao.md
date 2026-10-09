# Fase 2J: Configuração e Provisionamento HMAC

A validação criptográfica (HMAC-SHA256) garante que a confirmação transacional de fotos de perfil seja realizada apenas com intenções validadas pelo back-end Node.js.

Para que este processo funcione, é necessário configurar um segredo compartilhado de forma segura entre a API (Node) e o Banco de Dados (PostgreSQL).

## Variáveis de Ambiente e Tabelas

### Ambiente Node (Variáveis do Servidor)

A API Node precisa de duas variáveis de ambiente:

1. `PHOTO_VALIDATION_KEY_ID`: UUID correspondente ao identificador da chave ativa.
2. `PHOTO_VALIDATION_SECRET`: String hexadecimal representando o segredo. **Deve conter no mínimo 64 caracteres hexadecimais (32 bytes)** e possuir comprimento par.

Exemplo (`.env.local`):
```env
PHOTO_VALIDATION_KEY_ID="<placeholder-uuid-da-chave>"
PHOTO_VALIDATION_SECRET="<placeholder-segredo-hex-64>"
```
*(Nota: não faça commit do segredo real)*

### Ambiente PostgreSQL (Tabela Privada)

O PostgreSQL armazena as chaves no schema `private`, em uma tabela não exposta pela API e sem permissões de leitura/escrita para clientes:

```sql
CREATE TABLE private.photo_validation_keys (
  kid UUID PRIMARY KEY,
  secret_key TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Segurança rigorosa:
REVOKE ALL ON SCHEMA private FROM public, anon, authenticated;
REVOKE ALL ON private.photo_validation_keys FROM public, anon, authenticated;
```

Apenas o administrador de banco ou procedimentos com privilégio `SECURITY DEFINER` rigorosamente desenhados possuem acesso a esta tabela.

## Regras de Provisionamento Administrativo

Para emitir uma nova chave, gere um UUID e um segredo forte. Insira a nova chave no PostgreSQL e defina as variáveis de ambiente na hospedagem.

**Criação de novo segredo:**
```bash
# Node
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# Output esperado: string de 64 caracteres
```

**Registro no Banco (Superuser/Administrador):**
```sql
INSERT INTO private.photo_validation_keys (kid, secret_key, is_active)
VALUES ('<uuid-gerado>', '<segredo-hex-64>', true);
```

**Revogação:**
Se uma chave vazar, não a apague, apenas desative-a:
```sql
UPDATE private.photo_validation_keys SET is_active = false WHERE kid = '<uuid-vazado>';
```

## Limitações do Desenho

- Não utilizar o `SUPABASE_JWT_SECRET` para validações internas, mantendo segregação de propósito.
- As chaves de validação afetam toda a instância. Para evitar indisponibilidade em rotação, recomenda-se configurar múltiplas chaves e manter a transição nos `.env` até que os deploys sejam concluídos.
- A expiração da prova (`exp`) **limita a janela para possíveis ataques de replay, mas não os impede sozinha**. Se a janela for muito larga, um invasor que interceptar uma assinatura válida poderá usá-la novamente até a expiração. Expirações curtas (< 300 segundos) atenuam esse impacto. A idempotência associada ao próprio estado e ao `expectedPhotoUrl` ajuda a previnir reuso lesivo.
