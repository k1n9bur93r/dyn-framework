import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig(({ command }) => {
  if (command === 'serve') {
    const port = process.env.PORT ? Number(process.env.PORT) : 5173;
    return {
      root: resolve(__dirname, 'website'),
      server: { host: '127.0.0.1', port, strictPort: false },
      resolve: {
        alias: { 'dyn-framework': resolve(__dirname, 'src/index.ts') },
      },
    };
  }
  return {
    publicDir: false,
    build: {
      lib: {
        entry: resolve(__dirname, 'src/index.ts'),
        name: 'Dyn',
        formats: ['es', 'cjs'],
        fileName: (format) => `dyn.${format === 'es' ? 'mjs' : 'cjs'}`,
      },
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: true,
    },
  };
});
