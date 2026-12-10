import { basename } from 'node:path';
import type { ConversationActor } from '../../conversations/domain/ports/ConversationRepository';
import type {
  AttachmentMetadata,
  AttachmentParent,
  AttachmentRepository,
  FileStoragePort
} from '../domain/ports/AttachmentPorts';
import { AttachmentError } from '../domain/ports/AttachmentPorts';

const MAX_FILE_SIZE = 5 * 1024 * 1024;

function identifyFile(content: Buffer): { mimeType: string; extension: string } {
  if (
    content.length >= 3 &&
    content[0] === 0xff &&
    content[1] === 0xd8 &&
    content[2] === 0xff
  ) return { mimeType: 'image/jpeg', extension: 'jpg' };

  if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  if (content.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mimeType: 'application/pdf', extension: 'pdf' };
  }

  throw new AttachmentError(415, 'El archivo debe ser JPG, PNG o PDF');
}

function safeOriginalName(value: string): string {
  const normalized = basename(value.replace(/\\/g, '/'))
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 200);
  return normalized || 'archivo';
}

export class AttachmentService {
  constructor(
    private readonly repository: AttachmentRepository,
    private readonly storage: FileStoragePort
  ) {}

  async upload(
    actor: ConversationActor,
    parent: AttachmentParent,
    originalName: string,
    content: Buffer
  ): Promise<AttachmentMetadata> {
    if (!content.length || content.length > MAX_FILE_SIZE) {
      throw new AttachmentError(413, 'El archivo debe pesar entre 1 byte y 5 MB');
    }

    const type = identifyFile(content);
    await this.repository.assertCanAttach(parent, actor);

    const storageKey = await this.storage.save(content, type.extension);
    try {
      return await this.repository.create({
        parent,
        storageKey,
        originalName: safeOriginalName(originalName),
        mimeType: type.mimeType,
        sizeBytes: content.length
      });
    } catch (error) {
      await this.storage.delete(storageKey);
      throw error;
    }
  }

  async download(id: string, actor: ConversationActor) {
    const attachment = await this.repository.findAuthorized(id, actor);
    if (!attachment) throw new AttachmentError(404, 'Archivo no encontrado');
    const content = await this.storage.read(attachment.storageKey);
    return { ...attachment, content };
  }
}
