import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  // A static SPA: hosts on S3/CloudFront or any CDN, and can be wrapped in Tauri/Capacitor later.
  plugins: [sveltekit({ adapter: adapter({ fallback: '200.html' }) })],
  server: { port: 5180, strictPort: true, host: true }
});
