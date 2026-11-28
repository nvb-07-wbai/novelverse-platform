import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@firebase/firestore') || id.includes('firebase/firestore')) {
            return 'vendor-firestore';
          }
          if (
            id.includes('@firebase/auth') ||
            id.includes('firebase/auth') ||
            id.includes('@firebase/app') ||
            id.includes('firebase/app')
          ) {
            return 'vendor-firebase-auth';
          }
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (
            id.includes('node_modules/dexie') ||
            id.includes('node_modules/dompurify') ||
            id.includes('node_modules/marked') ||
            id.includes('node_modules/minisearch')
          ) {
            return 'vendor-reader-libs';
          }
          return undefined;
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'NovelVerse',
        short_name: 'NovelVerse',
        description: 'Thư viện truyện riêng tư',
        theme_color: '#1e3a5f',
        background_color: '#f8f7f3',
        display: 'standalone',
        lang: 'vi',
      },
    }),
  ],
});
