import type { NotificationPayload, NotificationTemplate } from "./types";

/**
 * Renderiza templates de notificação de acordo com o tipo e payload fornecidos.
 */
export function renderNotificationTemplate(
  payload: NotificationPayload
): NotificationTemplate {
  const { type, churchName, recipient, data } = payload;
  const name = recipient.name || "Irmão(ã)";

  switch (type) {
    case "visitor_welcome": {
      const subject = `Seja bem-vindo(a) à ${churchName}!`;
      const text = `Olá ${name}, foi uma alegria imensa receber você em nossa igreja. Conte conosco para o que precisar em sua caminhada de fé. Que Deus abençoe sua vida e família!`;
      const html = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #122B4A; background-color: #FFFCF7; padding: 24px; border-radius: 12px; border: 1px solid #E8E2D2;">
          <h1 style="color: #0B1D36; font-size: 22px; margin-bottom: 16px;">Seja muito bem-vindo(a)!</h1>
          <p style="font-size: 15px; line-height: 1.6; margin-bottom: 16px;">
            Olá, <strong>${name}</strong>!
          </p>
          <p style="font-size: 15px; line-height: 1.6; margin-bottom: 20px;">
            Foi uma alegria imensa receber você na <strong>${churchName}</strong>. Queremos caminhar ao seu lado e apoiar seu crescimento espiritual.
          </p>
          <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #E8E2D2; font-size: 12px; color: #8B7139;">
            <p>Mensagem enviada pela liderança da ${churchName} através do Meu Chamado.</p>
          </div>
        </div>
      `;
      return { subject, text, html };
    }

    case "scale_reminder": {
      const ministry = String(data.ministryName ?? "Ministério");
      const eventDate = String(data.eventDate ?? "Próximo Domingo");
      const eventTime = String(data.eventTime ?? "");
      const subject = `Lembrete de Escala: ${ministry} - ${eventDate}`;
      const text = `Olá ${name}, você está escalado(a) no ministério ${ministry} no dia ${eventDate} às ${eventTime}.`;
      const html = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #122B4A; background-color: #FFFCF7; padding: 24px; border-radius: 12px; border: 1px solid #E8E2D2;">
          <h1 style="color: #0B1D36; font-size: 22px; margin-bottom: 16px;">Lembrete de Escala Ministerial</h1>
          <p style="font-size: 15px; line-height: 1.6; margin-bottom: 16px;">
            Olá, <strong>${name}</strong>!
          </p>
          <p style="font-size: 15px; line-height: 1.6; margin-bottom: 16px;">
            Confirmamos sua participação no ministério <strong>${ministry}</strong> da <strong>${churchName}</strong>.
          </p>
          <div style="background-color: #F6F2E9; padding: 16px; border-radius: 8px; margin-bottom: 20px;">
            <p style="margin: 0; font-weight: bold; color: #0B1D36;">Data: ${eventDate}</p>
            ${eventTime ? `<p style="margin: 4px 0 0 0; color: #122B4A;">Horário: ${eventTime}</p>` : ""}
          </div>
          <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #E8E2D2; font-size: 12px; color: #8B7139;">
            <p>Obrigado por servir e fazer a diferença no Corpo de Cristo.</p>
          </div>
        </div>
      `;
      return { subject, text, html };
    }

    case "next_step_assigned": {
      const stepTitle = String(data.stepTitle ?? "Novo Passo de Fé");
      const subject = `Novo passo de crescimento: ${stepTitle}`;
      const text = `Olá ${name}, um novo passo de desenvolvimento foi planejado para você na ${churchName}: "${stepTitle}".`;
      const html = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #122B4A; background-color: #FFFCF7; padding: 24px; border-radius: 12px; border: 1px solid #E8E2D2;">
          <h1 style="color: #0B1D36; font-size: 22px; margin-bottom: 16px;">Seu Próximo Passo na Jornada</h1>
          <p style="font-size: 15px; line-height: 1.6; margin-bottom: 16px;">
            Olá, <strong>${name}</strong>!
          </p>
          <p style="font-size: 15px; line-height: 1.6; margin-bottom: 20px;">
            Um novo passo foi atribuído em sua jornada ministerial na <strong>${churchName}</strong>:
          </p>
          <div style="background-color: #F6F2E9; padding: 16px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #C4A35A;">
            <p style="margin: 0; font-weight: bold; font-size: 16px; color: #0B1D36;">${stepTitle}</p>
          </div>
        </div>
      `;
      return { subject, text, html };
    }

    case "prayer_alert": {
      const subject = `Novo pedido de oração e cuidado pastoral - ${churchName}`;
      const text = `Olá ${name}, um novo pedido de oração requer a intercessão da liderança pastoral.`;
      const html = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #122B4A; background-color: #FFFCF7; padding: 24px; border-radius: 12px; border: 1px solid #E8E2D2;">
          <h1 style="color: #0B1D36; font-size: 22px; margin-bottom: 16px;">Cuidado Pastoral: Intercessão</h1>
          <p style="font-size: 15px; line-height: 1.6; margin-bottom: 16px;">
            A liderança da <strong>${churchName}</strong> foi notificada de um novo motivo de intercessão e acompanhamento.
          </p>
        </div>
      `;
      return { subject, text, html };
    }

    case "broadcast_announcement": {
      const subject = String(data.subject ?? `Comunicado - ${churchName}`);
      const message = String(data.message ?? "");
      const text = `Olá ${name},\n\n${message}\n\n— ${churchName}`;
      const html = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #122B4A; background-color: #FFFFFF; padding: 24px; border-radius: 12px; border: 1px solid #E2E8F0;">
          <h1 style="color: #0B1D36; font-size: 20px; margin-bottom: 12px;">${subject}</h1>
          <p style="font-size: 15px; line-height: 1.6; margin-bottom: 16px;">Olá, <strong>${name}</strong>!</p>
          <p style="font-size: 15px; line-height: 1.6; white-space: pre-line;">${message}</p>
          <div style="margin-top: 24px; padding-top: 12px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #64748B;">
            Enviado por ${churchName} via Meu Chamado.
          </div>
        </div>
      `;
      return { subject, text, html };
    }

    case "sla_alert": {
      const personName = String(data.visitorName ?? "Visitante");
      const deadlineLabel = String(data.deadlineLabel ?? "SLA 24h");
      const subject = `[SLA 24h] Alerta de acolhimento: ${personName} (${deadlineLabel})`;
      const text = `Olá ${name}, o acolhimento de ${personName} na ${churchName} está em status ${deadlineLabel} e requer atenção.`;
      const html = `<p>${text}</p>`;
      return { subject, text, html };
    }

    case "team_invitation":
    default: {
      const subject = `Convite de Equipe - ${churchName}`;
      const text = `Olá ${name}, você recebeu um convite para atuar na liderança da ${churchName}.`;
      const html = `<p>${text}</p>`;
      return { subject, text, html };
    }
  }
}
