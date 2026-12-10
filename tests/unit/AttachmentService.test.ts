import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AttachmentService } from '../../src/modules/attachments/application/AttachmentService';
import type { AttachmentRepository, FileStoragePort } from '../../src/modules/attachments/domain/ports/AttachmentPorts';

const actor = { id: 'customer-1', role: 'CUSTOMER' as const };
const parent = { type: 'TICKET' as const, id: 'ticket-1' };

test('Valida la firma real del archivo antes de almacenarlo', async () => {
  let saved = false;
  const repository = {
    assertCanAttach: async () => {},
    create: async () => ({ id: 'attachment-1', originalName: 'photo.jpg', mimeType: 'image/jpeg', sizeBytes: 3, createdAt: new Date() })
  } as unknown as AttachmentRepository;
  const storage: FileStoragePort = {
    save: async (_content, extension) => { saved = extension === 'jpg'; return 'storage-key'; },
    read: async () => Buffer.alloc(0),
    delete: async () => {}
  };
  const service = new AttachmentService(repository, storage);

  await service.upload(actor, parent, '../../photo.jpg', Buffer.from([0xff, 0xd8, 0xff]));
  assert.equal(saved, true);
});

test('Rechaza archivos que no son JPG, PNG o PDF', async () => {
  let saved = false;
  const repository = {
    assertCanAttach: async () => {},
    create: async () => { throw new Error('No debe persistir'); }
  } as unknown as AttachmentRepository;
  const storage: FileStoragePort = {
    save: async () => { saved = true; return 'storage-key'; },
    read: async () => Buffer.alloc(0),
    delete: async () => {}
  };
  const service = new AttachmentService(repository, storage);

  await assert.rejects(
    () => service.upload(actor, parent, 'script.js', Buffer.from('console.log(1)')),
    /JPG, PNG o PDF/
  );
  assert.equal(saved, false);
});

test('Elimina el archivo físico si falla la persistencia de metadatos', async () => {
  let deleted = false;
  const repository = {
    assertCanAttach: async () => {},
    create: async () => { throw new Error('Database failure'); }
  } as unknown as AttachmentRepository;
  const storage: FileStoragePort = {
    save: async () => 'a8a9b5b6-2f80-4c8f-a3a0-0f7d80b15d02.jpg',
    read: async () => Buffer.alloc(0),
    delete: async () => { deleted = true; }
  };
  const service = new AttachmentService(repository, storage);

  await assert.rejects(
    () => service.upload(actor, parent, 'photo.jpg', Buffer.from([0xff, 0xd8, 0xff])),
    /Database failure/
  );
  assert.equal(deleted, true);
});
