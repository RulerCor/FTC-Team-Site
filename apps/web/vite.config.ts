import { defineConfig } from 'vite';
const local = { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8347' } };
export default defineConfig(({ mode }) => ({
  server: local,
  preview: local,
  ...(mode === 'landing'
    ? {
        build: { outDir: 'dist/landing' },
        plugins: [
          {
            name: 'public-landing',
            transformIndexHtml: {
              order: 'pre' as const,
              handler: (html: string) => html.replace('/src/main.tsx', '/src/landing.tsx'),
            },
          },
        ],
      }
    : {}),
}));
