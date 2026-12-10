declare module 'busboy' {
  import type { IncomingHttpHeaders } from 'node:http';
  import type { Readable, Writable } from 'node:stream';

  export type FileInfo = {
    filename: string;
    encoding: string;
    mimeType: string;
  };

  export type FieldInfo = {
    nameTruncated: boolean;
    valueTruncated: boolean;
    encoding: string;
    mimeType: string;
  };

  export interface BusboyParser extends Writable {
    on(event: 'file', listener: (name: string, stream: Readable, info: FileInfo) => void): this;
    on(event: 'field', listener: (name: string, value: string, info: FieldInfo) => void): this;
    on(event: 'filesLimit' | 'fieldsLimit' | 'close', listener: () => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
  }

  function Busboy(options: {
    headers: IncomingHttpHeaders;
    limits?: { fileSize?: number; files?: number; fields?: number };
  }): BusboyParser;

  export = Busboy;
}
