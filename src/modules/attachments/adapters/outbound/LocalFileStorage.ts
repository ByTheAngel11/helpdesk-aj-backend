import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { FileStoragePort } from '../../domain/ports/AttachmentPorts';
import { AttachmentError } from '../../domain/ports/AttachmentPorts';

export class LocalFileStorage implements FileStoragePort {
  private readonly directory = resolve(process.env.STORAGE_PATH || 'storage/attachments');

  async save(content: Buffer, extension: string): Promise<string> {
    await mkdir(this.directory, { recursive: true });
    const key = `${randomUUID()}.${extension}`;
    await writeFile(join(this.directory, key), content, { flag: 'wx' });
    return key;
  }

  async read(storageKey: string): Promise<Buffer> {
    if (!/^[a-f0-9-]{36}\.(jpg|png|pdf)$/.test(storageKey)) {
      throw new AttachmentError(404, 'Archivo no encontrado');
    }
    try {
      return await readFile(join(this.directory, storageKey));
    } catch {
      throw new AttachmentError(404, 'Archivo no encontrado');
    }
  }

  async delete(storageKey: string): Promise<void> {
    if (!/^[a-f0-9-]{36}\.(jpg|png|pdf)$/.test(storageKey)) return;
    await rm(join(this.directory, storageKey), { force: true });
  }
}
