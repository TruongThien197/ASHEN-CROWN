import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function localHavokWasmPlugin(): Plugin {
  const wasmSourcePath = path.resolve(
    process.cwd(),
    'node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm',
  );

  return {
    name: 'local-havok-wasm',
    configureServer(server) {
      server.middlewares.use('/havok/HavokPhysics.wasm', (_req, res, next) => {
        if (!fs.existsSync(wasmSourcePath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/wasm');
        fs.createReadStream(wasmSourcePath).pipe(res);
      });
    },
    generateBundle() {
      if (!fs.existsSync(wasmSourcePath)) {
        this.error(`Missing Havok WASM at ${wasmSourcePath}`);
      }
      this.emitFile({
        type: 'asset',
        fileName: 'havok/HavokPhysics.wasm',
        source: fs.readFileSync(wasmSourcePath),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localHavokWasmPlugin()],
  optimizeDeps: {
    exclude: ['@babylonjs/havok'],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
