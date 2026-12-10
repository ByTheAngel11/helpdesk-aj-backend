import { createRequire } from 'node:module';
import type { EmailMessage, EmailSenderPort } from './EmailSenderPort';

type MailTransport = {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<unknown>;
};

type NodemailerModule = {
  createTransport(options: Record<string, unknown>): MailTransport;
};

const nodemailerRequire = createRequire(__filename);

export class NodemailerAdapter implements EmailSenderPort {
  private readonly transport: MailTransport;
  private readonly from: string;

  constructor() {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASSWORD;
    this.from = process.env.SMTP_FROM || user || '';

    if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !this.from) {
      throw new Error('Configura SMTP_HOST, SMTP_PORT y SMTP_FROM');
    }

    const nodemailer = nodemailerRequire('nodemailer') as NodemailerModule;
    this.transport = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE === 'true',
      auth: user && pass ? { user, pass } : undefined
    });
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...message });
  }
}
