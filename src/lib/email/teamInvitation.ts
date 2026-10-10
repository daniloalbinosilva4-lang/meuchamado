export class TeamInvitationEmailError extends Error {
  constructor() {
    super("team invitation email could not be sent");
    this.name = "TeamInvitationEmailError";
  }
}

export async function sendTeamInvitationEmail(
  toEmail: string,
  inviteeName: string,
  churchName: string,
  inviteUrl: string,
) {
  const RESEND_API_KEY = process.env.RESEND_API_KEY;
  const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL;

  if (!RESEND_API_KEY || !RESEND_FROM_EMAIL) {
    throw new TeamInvitationEmailError();
  }

  const subject = `Convite para participar da equipe - ${churchName}`;

  const html = `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #122B4A;">
      <h1 style="color: #0B1D36; font-size: 24px; margin-bottom: 20px;">Convite para a equipe</h1>
      <p style="font-size: 16px; line-height: 1.5; margin-bottom: 24px;">
        Olá${inviteeName ? ` <strong>${inviteeName}</strong>` : ""},
      </p>
      <p style="font-size: 16px; line-height: 1.5; margin-bottom: 24px;">
        Você foi convidado(a) para atuar na equipe de <strong>${churchName}</strong> no Meu Chamado.
        Como você já possui uma conta na plataforma, basta aceitar o convite para liberar seu acesso.
      </p>
      <div style="margin: 32px 0;">
        <a href="${inviteUrl}" style="background-color: #C4A35A; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
          Aceitar convite
        </a>
      </div>
      <p style="font-size: 14px; line-height: 1.5; color: #666; margin-bottom: 24px;">
        Se o botão acima não funcionar, copie e cole este link no seu navegador:
        <br />
        <a href="${inviteUrl}" style="color: #C4A35A; word-break: break-all;">${inviteUrl}</a>
      </p>
      <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #eee; font-size: 12px; color: #888;">
        <p>
          Este convite é válido por 72 horas.
        </p>
        <p>
          <strong>Segurança:</strong> O Meu Chamado nunca solicita sua senha por e-mail. Se você não esperava este convite, pode ignorar esta mensagem.
        </p>
      </div>
    </div>
  `;

  let response: Response;

  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `Meu Chamado <${RESEND_FROM_EMAIL}>`,
        to: [toEmail],
        subject,
        html,
      }),
    });
  } catch {
    throw new TeamInvitationEmailError();
  }

  if (!response.ok) {
    throw new TeamInvitationEmailError();
  }
}
