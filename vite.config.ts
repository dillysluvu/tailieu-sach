import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import pdfToWordHandler from './api/pdf-to-word.ts'

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '')
  // Tem bản build để đối chiếu bản đang chạy trên trình duyệt.
  const buildStamp = new Date().toISOString().slice(0, 16).replace('T', ' ')

  return {
  define: {
    __BUILD_STAMP__: JSON.stringify(buildStamp),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'local-pdf-ai-api',
      apply: 'serve',
      configureServer(server) {
        for (const key of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'ACCESS_PIN']) {
          if (!process.env[key] && fileEnv[key]) process.env[key] = fileEnv[key]
        }
        server.middlewares.use('/api/pdf-to-word', (req, res) => {
          void pdfToWordHandler(req, res).catch(() => {
            if (!res.headersSent) res.statusCode = 500
            res.end(JSON.stringify({ error: 'Lỗi máy chủ AI cục bộ.' }))
          })
        })
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      // Ta tự đăng ký SW trong src/lib/pwaUpdate.ts để chủ động kiểm tra bản mới.
      injectRegister: false,
      includeAssets: ['favicon.svg', 'og-image.png'],
      manifest: {
        name: 'Tài liệu PDF — Cắt gộp, tách file & chuyển Word',
        short_name: 'Tài liệu PDF',
        description: 'Cắt, gộp, tách PDF, xuất ảnh gửi Zalo và chuyển PDF ↔ Word cho dạy học.',
        theme_color: '#f2f2f6',
        background_color: '#e8e8ed',
        display: 'standalone',
        lang: 'vi',
        start_url: '/',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        // Xoá cache của bản build cũ mỗi khi SW mới kích hoạt.
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        // Không precache asset OCR (~25 MB): chỉ cache khi người dùng bật OCR lần đầu.
        globPatterns: ['**/*.{js,css,html,svg,woff2,mjs}'],
        globIgnores: ['ocr/**'],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /\/ocr\/.*\.(?:js|wasm|gz)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ts-ocr-assets',
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 3 },
            { name: 'motion-vendor', test: /node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/, priority: 3 },
            { name: 'pdf-vendor', test: /node_modules[\\/]pdf-lib[\\/]/, priority: 2 },
            {
              name: 'word-vendor',
              test: /node_modules[\\/](docx-preview|mammoth|html2pdf\.js|jspdf|html2canvas|dompurify)[\\/]/,
              priority: 2,
            },
            {
              name: 'docx-vendor',
              test: /node_modules[\\/](markdown-docx|docx|katex|marked|fast-xml-parser)[\\/]/,
              priority: 2,
            },
            {
              name: 'zip-vendor',
              test: /node_modules[\\/]fflate[\\/]/,
              priority: 2,
            },
            {
              name: 'convert-vendor',
              test: /node_modules[\\/]pdfjs-dist[\\/]/,
              priority: 2,
            },
          ],
        },
      },
    },
  },
  }
})
