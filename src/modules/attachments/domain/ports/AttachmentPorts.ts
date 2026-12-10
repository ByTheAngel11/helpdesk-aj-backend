import type { ConversationActor } from '../../../conversations/domain/ports/ConversationRepository';

export type AttachmentParent =
  | { type: 'TICKET'; id: string }
  | { type: 'MESSAGE'; id: string };

export type AttachmentMetadata = {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: Date;
};

export interface AttachmentRepository {
  assertCanAttach(parent: AttachmentParent, actor: ConversationActor): Promise<void>;
  create(input: {
    parent: AttachmentParent;
    storageKey: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<AttachmentMetadata>;
  findAuthorized(id: string, actor: ConversationActor): Promise<{
    storageKey: string;
    originalName: string;
    mimeType: string;
  } | null>;
}

export interface FileStoragePort {
  save(content: Buffer, extension: string): Promise<string>;
  read(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
}

export class AttachmentError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'AttachmentError';
  }
}
