import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const base = '/genrank-three-quotes/';

export default defineConfig({
  site: 'https://907jyj-jung.github.io',
  base,
  output: 'static',
  integrations: [sitemap({ filter: (page) => !new URL(page).pathname.startsWith(`${base}og/`) })],
});
