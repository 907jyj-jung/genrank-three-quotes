import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://907jyj-jung.github.io',
  base: '/genrank-three-quotes/',
  output: 'static',
  integrations: [sitemap()],
});
