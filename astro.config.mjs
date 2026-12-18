import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

const siteBase = process.env.SITE_BASE || '/';
const siteOrigin =
  process.env.SITE_ORIGIN ||
  (siteBase === '/' ? 'https://sdkyuanpanda.github.io' : 'https://www.mit.edu');

export default defineConfig({
  site: siteOrigin,
  base: siteBase,
  trailingSlash: 'always',
  integrations: [
    sitemap({
      filter: (page) =>
        !page.includes('/drafts/') &&
        !page.endsWith('/~sdkyuan') &&
        !page.endsWith('/404/') &&
        !page.endsWith('/404.html'),
      namespaces: {
        news: false,
        xhtml: false,
        image: false,
        video: false,
      },
    }),
  ],
  markdown: {
    remarkPlugins: [remarkMath],
    rehypePlugins: [rehypeKatex],
    shikiConfig: {
      theme: 'github-dark',
      wrap: true,
    },
  },
  image: {
    service: {
      entrypoint: 'astro/assets/services/sharp',
    },
  },
});
