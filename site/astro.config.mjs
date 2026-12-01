import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';
import { SITE_BRAND } from './src/config/site-config.js';

const manualsDirUrl = new URL('./src/content/docs/manuals/', import.meta.url);
const manualsSidebarUrl = new URL('./src/content/docs/.manuals-sidebar.json', import.meta.url);

let manualsSidebarGroup = null;

if (existsSync(manualsDirUrl) && existsSync(manualsSidebarUrl)) {
  try {
    const parsed = JSON.parse(readFileSync(manualsSidebarUrl, 'utf8'));
    if (Array.isArray(parsed.items) && parsed.items.length > 0) {
      manualsSidebarGroup = parsed;
    }
  } catch {
    manualsSidebarGroup = null;
  }
}

export default defineConfig({
  site: (process.env.SITE_URL || 'https://probe-archive.example').replace(/\/+$/, ''),
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: SITE_BRAND.name,
      description: SITE_BRAND.tagline,
      defaultLocale: 'root',
      locales: {
        root: {
          label: 'Español',
          lang: 'es',
        },
      },
      pagefind: true,
      customCss: ['./src/styles/custom.css'],
      components: {
        SiteTitle: './src/components/starlight/SiteTitle.astro',
        Header: './src/components/starlight/Header.astro',
        Footer: './src/components/starlight/Footer.astro',
        Search: './src/components/starlight/Search.astro',
      },
      sidebar: [
        { label: 'Inicio', link: '/' },
        { label: 'Buscador global', link: '/search/' },
        ...(manualsSidebarGroup
          ? [manualsSidebarGroup]
          : existsSync(manualsDirUrl)
            ? [{ label: 'Biblioteca de manuales', collapsed: true, autogenerate: { directory: 'manuals', collapsed: true } }]
            : []),
        {
          label: 'Conocimiento por sistemas',
          collapsed: false,
          items: [
            { label: 'Visión general por sistemas', link: '/knowledge/' },
            { label: 'Motor (FS 2.0 / KL-DE 2.5)', collapsed: true, autogenerate: { directory: 'knowledge/engine' } },
            { label: 'Electricidad y 14A068', collapsed: true, autogenerate: { directory: 'knowledge/electrical' } },
            { label: 'Diagnóstico OBD-I y DLC', collapsed: true, autogenerate: { directory: 'knowledge/diagnostics' } },
            { label: 'Refrigeración y ECT', collapsed: true, autogenerate: { directory: 'knowledge/cooling' } },
            { label: 'Encendido y distribuidor', collapsed: true, autogenerate: { directory: 'knowledge/ignition' } },
            { label: 'Combustible y emisiones', collapsed: true, autogenerate: { directory: 'knowledge/fuel' } },
            { label: 'Frenos', collapsed: true, autogenerate: { directory: 'knowledge/brakes' } },
            { label: 'Transmisión y embrague', collapsed: true, autogenerate: { directory: 'knowledge/transmission' } },
            { label: 'Suspensión', collapsed: true, autogenerate: { directory: 'knowledge/suspension' } },
            { label: 'Dirección', collapsed: true, autogenerate: { directory: 'knowledge/steering' } },
            { label: 'Climatización y HVAC', collapsed: true, autogenerate: { directory: 'knowledge/hvac' } },
            { label: 'Carrocería y VIN', collapsed: true, autogenerate: { directory: 'knowledge/body' } },
          ],
        },
        {
          label: 'Electricidad y diagnóstico',
          collapsed: false,
          items: [
            { label: 'Hub eléctrico y OBD-I', link: '/diagnostics-hub/' },
            { label: 'DLC y códigos OBD-I', link: '/knowledge/diagnostics/obd1-codes-and-dlc-interfaces/' },
            { label: 'Esquemas y fusibles 14A068', link: '/knowledge/electrical/wiring-diagrams-and-interior-fuse-box/' },
            { label: 'Códigos DTC (OBD-I / II)', link: '/technical-index/obd1_dtc/' },
            { label: 'Terminales PCM / ECU', link: '/technical-index/ecu_terminal/' },
            { label: 'Fusibles y relés', link: '/technical-index/relay_fuse/' },
            { label: 'Electroventiladores y ECT', link: '/technical-index/cooling_system/' },
          ],
        },
        {
          label: 'Referencia técnica',
          collapsed: true,
          autogenerate: { directory: 'technical-index' },
        },
        {
          label: 'Proyectos e investigaciones',
          collapsed: false,
          autogenerate: { directory: 'projects' },
        },
        {
          label: 'Acceso para LLMs',
          link: '/llms/',
        },
        {
          label: 'Archivo y fuentes',
          collapsed: false,
          items: [
            { label: 'Sobre Probe Archive', link: '/about/' },
            { label: 'Metodología y calidad', link: '/about/methodology/' },
          ],
        },
      ],
    }),
    sitemap({
      filter: (page) => !page.endsWith('/404/') && !page.endsWith('/404.html'),
    }),
  ],
});
