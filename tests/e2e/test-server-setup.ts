import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { createApiApp } from '../../server/routes.ts';

let server: Server | undefined;
let tempUploadsDir: string | undefined;

export async function setup() {
  tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'settu-e2e-uploads-'));
  const { app } = createApiApp({ dbPath: ':memory:', uploadsDir: tempUploadsDir });

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server!.address();
      if (addr && typeof addr !== 'string') {
        process.env.SETTU_TEST_API_URL = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
}

export async function teardown() {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
  if (tempUploadsDir) {
    fs.rmSync(tempUploadsDir, { recursive: true, force: true });
  }
}
