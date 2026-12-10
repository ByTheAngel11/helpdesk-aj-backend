import { Router, type Request, type Response, type NextFunction } from 'express';
import Busboy from 'busboy';
import { z } from 'zod';
import type { ConversationActor } from '../../../conversations/domain/ports/ConversationRepository';
import { requireAuth } from '../../../auth/adapters/inbound/auth.routes';
import { requireGuestAuth, requireVerifiedGuest } from '../../../guest/adapters/inbound/guest.routes';
import { AttachmentService } from '../../application/AttachmentService';
import { AttachmentError, type AttachmentParent } from '../../domain/ports/AttachmentPorts';
import { PrismaAttachmentRepository } from '../outbound/PrismaAttachmentRepository';
import { LocalFileStorage } from '../outbound/LocalFileStorage';

export const attachmentRouter = Router();
export const guestAttachmentRouter = Router();
const service = new AttachmentService(new PrismaAttachmentRepository(), new LocalFileStorage());
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const idSchema = z.uuid();

type ParsedUpload = {
  fields: Record<string, string>;
  file: { filename: string; buffer: Buffer };
};

async function parseMultipart(req: Request): Promise<ParsedUpload> {
  return new Promise((resolve, reject) => {
    let file: ParsedUpload['file'] | null = null;
    let failure: Error | null = null;
    const fields: Record<string, string> = {};

    let parser: ReturnType<typeof Busboy>;
    try {
      parser = Busboy({
        headers: req.headers,
        limits: { files: 1, fields: 2, fileSize: MAX_FILE_SIZE }
      });
    } catch {
      reject(new AttachmentError(400, 'La solicitud debe utilizar multipart/form-data'));
      return;
    }

    parser.on('field', (name, value) => {
      if (!['ticketId', 'messageId'].includes(name) || fields[name] !== undefined) {
        failure = new AttachmentError(400, 'Campos de carga no válidos');
        return;
      }
      fields[name] = value;
    });

    parser.on('file', (fieldName, stream, info) => {
      if (fieldName !== 'file' || file) {
        failure = new AttachmentError(400, 'Se permite un único archivo en el campo file');
        stream.resume();
        return;
      }

      const chunks: Buffer[] = [];
      let size = 0;
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size <= MAX_FILE_SIZE) chunks.push(Buffer.from(chunk));
      });
      stream.on('limit', () => {
        failure = new AttachmentError(413, 'El archivo supera el límite de 5 MB');
      });
      stream.on('end', () => {
        file = { filename: info.filename, buffer: Buffer.concat(chunks) };
      });
    });

    parser.on('filesLimit', () => {
      failure = new AttachmentError(400, 'Solo se permite un archivo');
    });
    parser.on('fieldsLimit', () => {
      failure = new AttachmentError(400, 'Se recibieron demasiados campos');
    });
    parser.on('error', error => reject(error));
    parser.on('close', () => {
      if (failure) {
        reject(failure);
        return;
      }
      if (!file) {
        reject(new AttachmentError(400, 'No se recibió el archivo'));
        return;
      }
      resolve({ fields, file });
    });

    req.pipe(parser);
  });
}

function parseParent(fields: Record<string, string>): AttachmentParent {
  const hasTicket = typeof fields.ticketId === 'string';
  const hasMessage = typeof fields.messageId === 'string';
  if (hasTicket === hasMessage) {
    throw new AttachmentError(400, 'Indica exactamente un ticketId o messageId');
  }
  const parsed = idSchema.safeParse(hasTicket ? fields.ticketId : fields.messageId);
  if (!parsed.success) throw new AttachmentError(400, 'ID del recurso inválido');
  return hasTicket
    ? { type: 'TICKET', id: parsed.data }
    : { type: 'MESSAGE', id: parsed.data };
}

function wrap(handler: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(error => {
      if (error instanceof AttachmentError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      next(error);
    });
  };
}

async function upload(req: Request, res: Response, actor: ConversationActor) {
  const parsed = await parseMultipart(req);
  const parent = parseParent(parsed.fields);
  const attachment = await service.upload(actor, parent, parsed.file.filename, parsed.file.buffer);
  res.status(201).json({ attachment });
}

async function download(req: Request, res: Response, actor: ConversationActor) {
  const parsed = idSchema.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: 'ID inválido' });
    return;
  }

  const file = await service.download(parsed.data, actor);
  const filename = encodeURIComponent(file.originalName);
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', file.content.length);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).send(file.content);
}

attachmentRouter.use(requireAuth);
attachmentRouter.post('/', wrap(async (req, res) => {
  await upload(req, res, req.authUser!);
}));
attachmentRouter.get('/:id', wrap(async (req, res) => {
  await download(req, res, req.authUser!);
}));

guestAttachmentRouter.use(requireGuestAuth);
guestAttachmentRouter.post('/', wrap(async (req, res) => {
  await upload(req, res, { id: req.guestSession!.id, role: 'GUEST' });
}));
guestAttachmentRouter.get('/:id', requireVerifiedGuest, wrap(async (req, res) => {
  await download(req, res, { id: req.guestSession!.id, role: 'GUEST' });
}));
