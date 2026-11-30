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
        { label: 'Manuales y Fuentes', autogenerate: { directory: 'manuals' } },
        { label: 'Base de Conocimiento', autogenerate: { directory: 'knowledge' } },
        { label: 'Proyectos', autogenerate: { directory: 'projects' } },
      ],
    }),
    sitemap(),
  ],
});
