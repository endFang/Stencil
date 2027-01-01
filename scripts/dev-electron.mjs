import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { buildElectron } from './build-electron.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const DEV_PORT = Number(process.env.PORT || 3000);

async function main() {
  await buildElectron();

  const viteServer = await createServer({
    root: rootDir,
    server: {
      port: DEV_PORT,
    },
  });
  await viteServer.listen();
  const devUrl = viteServer.resolvedUrls?.local[0] ?? `http://localhost:${DEV_PORT}`;

  let shuttingDown = false;
  let electronProc = null;

  const cleanup = async (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (electronProc && !electronProc.killed) {
      electronProc.kill();
    }
    try {
      await viteServer.close();
    } catch {
      // Ignore shutdown errors on exit.
    }
    process.exit(exitCode);
  };

  process.on('SIGINT', () => void cleanup(0));
  process.on('SIGTERM', () => void cleanup(0));

  const electronBinary = require('electron');
  electronProc = spawn(electronBinary, ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl,
    },
  });

  electronProc.on('exit', (code) => {
    void cleanup(code ?? 0);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
