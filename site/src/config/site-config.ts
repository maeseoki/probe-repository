import type { TechnicalDomain } from '@probe/core';

export interface SiteBrandConfig {
  name: string;
  shortName: string;
  subtitle: string;
  tagline: string;
  platformSummary: string;
  defaultLocale: 'es';
  supportedLocales: readonly ('es' | 'en')[];
  copyrightNotice: string;
}

export const SITE_BRAND: SiteBrandConfig = {
  name: 'Probe Archive',
  shortName: 'PROBE·KB',
  subtitle: 'Ford Probe Knowledge Base',
  tagline: 'Biblioteca técnica y documental de referencia para el Ford Probe 2G y plataformas Mazda MX-6 / 626',
  platformSummary: '1993–1997 · 2G · 2.0L FS-DE I4 · 2.5L KL-DE V6 · OBD-I MECS / EEC-IV',
  defaultLocale: 'es',
  supportedLocales: ['es', 'en'],
  copyrightNotice: 'Archivo técnico sin fines comerciales. Los manuales originales conservan su estado editorial y derechos.',
};

export interface NavAreaConfig {
  id: string;
  labelKey: keyof typeof import('./ui-strings.js').UI_STRINGS.es.nav;
  href: string;
  requiresCorpus?: boolean;
}

export const NAV_AREAS: readonly NavAreaConfig[] = [
  { id: 'home', labelKey: 'home', href: '/' },
  { id: 'manuals', labelKey: 'manuals', href: '/manuals/', requiresCorpus: true },
  { id: 'systems', labelKey: 'systems', href: '/knowledge/' },
  { id: 'diagnostics', labelKey: 'diagnostics', href: '/diagnostics-hub/' },
  { id: 'technical', labelKey: 'technical', href: '/technical-index/' },
  { id: 'projects', labelKey: 'projects', href: '/projects/' },
  { id: 'llms', labelKey: 'llms', href: '/llms/' },
  { id: 'about', labelKey: 'about', href: '/about/' },
];

export interface VehicleSystemMeta {
  slug: string;
  title: string;
  code: string;
  summary: string;
  knowledgeHref: string;
  workshopGroups: readonly string[];
  technicalDomains: readonly TechnicalDomain[];
}

export const VEHICLE_SYSTEMS: readonly VehicleSystemMeta[] = [
  {
    slug: 'engine',
    title: 'Motor 2.0L FS / 2.5L KL-DE',
    code: 'SYS-03',
    summary: 'Especificaciones mecánicas, distribución, pares de apriete y tolerancias V6 e I4.',
    knowledgeHref: '/knowledge/engine/kl-de-25-v6-specifications-and-torques/',
    workshopGroups: ['Grupo 03', 'Grupo 02'],
    technicalDomains: ['tightening_torque', 'mechanical_tolerance', 'fluid_capacity'],
  },
  {
    slug: 'electrical',
    title: 'Electricidad y distribución',
    code: 'SYS-18',
    summary: 'Cajas de fusibles 14A067/14A068, relés, esquemas y conectores multipin.',
    knowledgeHref: '/knowledge/electrical/wiring-diagrams-and-interior-fuse-box/',
    workshopGroups: ['Grupo 13', 'Grupo 14', 'Grupo 15', 'Grupo 17', 'Grupo 18'],
    technicalDomains: ['relay_fuse', 'ecu_terminal', 'component_ref'],
  },
  {
    slug: 'diagnostics',
    title: 'Diagnóstico OBD-I y ECU',
    code: 'SYS-DTC',
    summary: 'Conectores DLC/STAR, puentes TEN–GND y STI–GND, códigos de destellos y PCM.',
    knowledgeHref: '/knowledge/diagnostics/obd1-codes-and-dlc-interfaces/',
    workshopGroups: ['Grupo 03', 'Grupo 18'],
    technicalDomains: ['obd1_dtc', 'diagnostic_connector', 'ecu_terminal', 'sensor_actuator'],
  },
  {
    slug: 'cooling',
    title: 'Refrigeración y ventiladores',
    code: 'SYS-03C',
    summary: 'Circuitos de electroventiladores KL-DE vs FS-DE, sensores ECT/ECTF y refrigerante.',
    knowledgeHref: '/knowledge/cooling/coolants-and-thermal-specs/',
    workshopGroups: ['Grupo 03'],
    technicalDomains: ['cooling_system', 'sensor_actuator', 'fluid_capacity'],
  },
  {
    slug: 'ignition',
    title: 'Encendido y calado base',
    code: 'SYS-03E',
    summary: 'Distribuidor HEI/V6, orden de encendido 1-2-3-4-5-6, avance y bujías.',
    knowledgeHref: '/knowledge/ignition/distributor-and-ignition-timing/',
    workshopGroups: ['Grupo 03'],
    technicalDomains: ['sensor_actuator', 'component_ref'],
  },
  {
    slug: 'fuel',
    title: 'Alimentación y emisiones',
    code: 'SYS-10',
    summary: 'Bomba de combustible, control EGR, vacío VRIS, escape y emisiones.',
    knowledgeHref: '/knowledge/fuel/fuel-and-emissions-overview/',
    workshopGroups: ['Grupo 09', 'Grupo 10'],
    technicalDomains: ['sensor_actuator', 'relay_fuse', 'component_ref'],
  },
  {
    slug: 'brakes',
    title: 'Sistema de frenos',
    code: 'SYS-06',
    summary: 'Bomba de freno, ABS, servo, pastillas, purga y líquido especificado DOT.',
    knowledgeHref: '/knowledge/brakes/brake-fluids-and-service-notes/',
    workshopGroups: ['Grupo 06'],
    technicalDomains: ['fluid_capacity', 'component_ref'],
  },
  {
    slug: 'transmission',
    title: 'Transmisión y embrague',
    code: 'SYS-07',
    summary: 'Cajas manuales G25M-R y automáticas F4A-EL / CD4E, embrague y lubricantes.',
    knowledgeHref: '/knowledge/transmission/',
    workshopGroups: ['Grupo 05', 'Grupo 07', 'Grupo 08'],
    technicalDomains: ['fluid_capacity', 'tightening_torque'],
  },
  {
    slug: 'suspension',
    title: 'Suspensión y ruedas',
    code: 'SYS-04',
    summary: 'Ejes delantero y trasero, bujes, alineación, neumáticos y pares de rueda.',
    knowledgeHref: '/knowledge/suspension/',
    workshopGroups: ['Grupo 04'],
    technicalDomains: ['tightening_torque', 'fluid_capacity'],
  },
  {
    slug: 'steering',
    title: 'Dirección asistida',
    code: 'SYS-11',
    summary: 'Cremallera, bomba hidráulica de servodirección, ATF DEXRON/MERCON y columna.',
    knowledgeHref: '/knowledge/steering/',
    workshopGroups: ['Grupo 11'],
    technicalDomains: ['fluid_capacity'],
  },
  {
    slug: 'hvac',
    title: 'Climatización (HVAC)',
    code: 'SYS-12',
    summary: 'Calefacción, A/C, resistencias del motor soplador y compresor.',
    knowledgeHref: '/knowledge/hvac/',
    workshopGroups: ['Grupo 12'],
    technicalDomains: ['sensor_actuator', 'relay_fuse'],
  },
  {
    slug: 'body',
    title: 'Carrocería e identificación',
    code: 'SYS-01',
    summary: 'Códigos VIN, placas de identificación, estructura, puertas y bastidor.',
    knowledgeHref: '/knowledge/body/',
    workshopGroups: ['Grupo 00', 'Grupo 01', 'Grupo 02'],
    technicalDomains: ['component_ref'],
  },
];

export interface PriorityQueryPreset {
  label: string;
  query: string;
  note: string;
}

export const PRIORITY_SEARCH_QUERIES: readonly PriorityQueryPreset[] = [
  { label: 'RPM / Tacómetro', query: 'tacometro rpm', note: 'Señal PCM, cuadro e instrumentación' },
  { label: 'Ventilador / ECTF', query: 'ventilador ectf', note: 'Circuitos de refrigeración KL-DE vs FS' },
  { label: 'EGR', query: 'EGR', note: 'Válvula, solenoides y códigos OBD-I 16/28' },
  { label: 'ECU 1993 y 1994', query: 'ECU 1993 1994', note: 'Pinout PCM y diferencias entre años' },
  { label: 'Pares de apriete', query: 'par de apriete', note: 'Culata, bancada, volante y chasis' },
  { label: 'Bomba de freno', query: 'bomba de freno', note: 'Circuito hidráulico, vacío y DOT' },
];

export const DIAGNOSTIC_SHORTCUTS = [
  {
    domain: 'obd1_dtc' as const,
    title: 'Códigos DTC OBD-I y OBD-II',
    description: 'Destellos de 2 dígitos (MECS), 3 dígitos (EEC-IV) y códigos P0xxx en Haynes.',
    href: '/technical-index/obd1_dtc/',
  },
  {
    domain: 'diagnostic_connector' as const,
    title: 'Conectores DLC y STAR',
    description: 'Puentes TEN–GND / STI–GND junto a batería y discrepancias por mercado/año.',
    href: '/technical-index/diagnostic_connector/',
  },
  {
    domain: 'ecu_terminal' as const,
    title: 'Terminales PCM / ECU',
    description: 'Correspondencia entre conectores 1A–3N, pines de caja 1–60 y alertas de microtexto.',
    href: '/technical-index/ecu_terminal/',
  },
  {
    domain: 'relay_fuse' as const,
    title: 'Fusibles y relés',
    description: 'Panel interior 14A068, caja bajo capó 14A067 y discrepancia F/P INJ 30 A vs 36 A.',
    href: '/technical-index/relay_fuse/',
  },
  {
    domain: 'cooling_system' as const,
    title: 'Electroventiladores y ECT',
    description: 'Esquemas 2.5L KL-DE vs 2.0L FS-DE, sensores ECTF y variantes UK.',
    href: '/technical-index/cooling_system/',
  },
  {
    domain: 'sensor_actuator' as const,
    title: 'Sensores y actuadores',
    description: 'CKP, CMP, TPS, EGR, VRIS, MAF y valores de comprobación.',
    href: '/technical-index/sensor_actuator/',
  },
] as const;
