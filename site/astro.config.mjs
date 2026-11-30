import { existsSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: process.env.SITE_URL || 'https://probe-kb.example',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Ford Probe Knowledge Base',
      pagefind: true,
      customCss: ['./src/styles/custom.css'],
      sidebar: [
        ...(existsSync(new URL('./src/content/docs/manuals/', import.meta.url)) ? [{ label: 'Manuales y Fuentes', collapsed: true, autogenerate: { directory: 'manuals', collapsed: true } }] : []),
        { label: 'Base de Conocimiento', autogenerate: { directory: 'knowledge' } },
        { label: 'Índice Técnico', autogenerate: { directory: 'technical-index' } },
        { label: 'Proyectos', autogenerate: { directory: 'projects' } },
      ],
    }),
    sitemap(),
  ],
});
