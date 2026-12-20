import { defineConfig, type Plugin } from 'vite';

/** Public site id of Cloudflare Web Analytics; it is visible in the page source by design. */
const ANALYTICS_TOKEN = '8a04e363af6d4b10927cdfa7327e4941';

/** Adds the visit counter to every built page. The dev server leaves it out, so local work is not counted. */
function analytics(): Plugin {
  return {
    name: 'cloudflare-web-analytics',
    apply: 'build',
    transformIndexHtml: () => [{
      tag: 'script',
      injectTo: 'body',
      attrs: {
        type: 'module',
        src: 'https://static.cloudflareinsights.com/beacon.min.js',
        'data-cf-beacon': JSON.stringify({ token: ANALYTICS_TOKEN }),
      },
    }],
  };
}

export default defineConfig({
  base: './',
  plugins: [analytics()],
  build: { rollupOptions: { input: ['index.html', 'privacy.html', 'maker.html'] } },
});
