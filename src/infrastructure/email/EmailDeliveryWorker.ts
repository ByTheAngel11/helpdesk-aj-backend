import type { EmailDeliveryRepository } from '../../modules/notifications/domain/ports/EmailDeliveryRepository';
import { decryptEmailPayload } from './email-payload';
import type { EmailSenderPort } from './EmailSenderPort';

const INTERVAL_MS = 15_000;

function renderDelivery(templateType: string, payload: Record<string, unknown>) {
  if (templateType === 'GUEST_VERIFICATION') {
    if (typeof payload.code !== 'string') throw new Error('Código de verificación inválido');
    const code = payload.code;
    return {
      subject: 'Verifica tu correo electrónico | Helpdesk AJ',
      text: `Tu código de verificación es ${code}. Tiene una vigencia de 10 minutos. Si no solicitaste este código, ignora este mensaje.`,
      html: `<p>Tu código de verificación es:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>Tiene una vigencia de 10 minutos. Si no solicitaste este código, ignora este mensaje.</p>`
    };
  }

  if (templateType === 'TICKET_RESOLUTION') {
    if (typeof payload.ticketCode !== 'string' || typeof payload.resolutionText !== 'string') {
      throw new Error('Datos del aviso de resolución inválidos');
    }
    return {
      subject: `Tu solicitud ${payload.ticketCode} fue resuelta | Helpdesk AJ`,
      text: `Tu solicitud ${payload.ticketCode} fue marcada como resuelta.\n\nSolución registrada:\n${payload.resolutionText}`,
      html: `<p>Tu solicitud <strong>${payload.ticketCode}</strong> fue marcada como resuelta.</p><p><strong>Solución registrada:</strong></p><p>${payload.resolutionText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
    };
  }

  if (templateType === 'AGENT_MESSAGE') {
    if (typeof payload.ticketCode !== 'string') {
      throw new Error(
        'Datos de la notificación inválidos'
      );
    }

    const ticketCode = payload.ticketCode;

    const messageBody =
      typeof payload.messageBody === 'string'
        ? payload.messageBody
        : 'Tienes una nueva respuesta disponible.';

    const safeMessageBody = messageBody
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');

    const safeTicketCode = ticketCode
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const notification =
      `Hay una nueva respuesta en el ticket ${ticketCode}`;

    return {
      subject: `Nueva respuesta en ${ticketCode} | Helpdesk AJ`,

      text: [
        notification,
        'Un agente de soporte ha respondido a tu solicitud.',
        'Ingresa a Helpdesk AJ para consultar la respuesta y continuar la conversación.',
        'Este correo fue generado automáticamente.'
      ].join('\n\n'),

      html: `
        <div style="
          max-width:600px;
          margin:20px auto;
          font-family:Arial,sans-serif;
          color:#14243b;
          border:1px solid #e2e8f0;
          border-radius:12px;
          overflow:hidden;
        ">
          <div style="
            background:#2855c5;
            color:#ffffff;
            padding:24px;
          ">
            <h2 style="margin:0">
              Helpdesk AJ
            </h2>
            <p>Centro de atención al cliente</p>
          </div>

          <div style="padding:24px">
            <h2>Nueva respuesta de soporte</h2>

            <p>Un agente ha respondido a tu solicitud.</p>

            <div style="
              padding:16px;
              background:#edf3fc;
              border-radius:8px;
            ">
              <strong>Ticket: ${safeTicketCode}</strong>
              <p><strong>Respuesta del agente:</strong></p>
              <p>${safeMessageBody}</p>
            </div>

            <p>
              Ingresa a Helpdesk AJ para consultar
              la respuesta y continuar la conversación.
            </p>

            <p>Gracias por utilizar nuestro servicio.</p>
          </div>

          <div style="
            background:#f1f5f9;
            padding:16px;
            font-size:12px;
            color:#64748b;
          ">
            Este correo fue generado automáticamente
            por Helpdesk AJ.
          </div>
        </div>
      `
    };
  }

  throw new Error(`Tipo de correo no soportado: ${templateType}`);
}

export class EmailDeliveryWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly repository: EmailDeliveryRepository,
    private readonly sender: EmailSenderPort
  ) {}

  start(): void {
    if (this.timer) return;
    void this.execute();
    this.timer = setInterval(() => void this.execute(), INTERVAL_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async execute(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      for (let index = 0; index < 10; index++) {
        const delivery = await this.repository.claimDue(new Date());
        if (!delivery) break;

        try {
          const payload = decryptEmailPayload(delivery.payload);
          const rendered = renderDelivery(delivery.templateType, payload);
          await this.sender.send({
            to: delivery.recipientEmail,
            ...rendered
          });
          await this.repository.markSent(delivery.id, new Date());
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Error de envío';
          const retryDelay = Math.min(60, 2 ** delivery.attempts) * 60_000;
          await this.repository.markFailed(
            delivery.id,
            delivery.attempts,
            message,
            delivery.attempts >= 5 ? null : new Date(Date.now() + retryDelay)
          );
          console.error(`[Email] No se pudo entregar el registro ${delivery.id}.`);
        }
      }
    } catch (error) {
      console.error('[Email] Error al procesar la cola de correo:', error);
    } finally {
      this.running = false;
    }
  }
}
