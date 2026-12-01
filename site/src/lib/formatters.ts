import type { Applicability } from '@probe/core';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  if (kib < 1024) return `${kib.toFixed(1)} KiB`;
  const mib = kib / 1024;
  if (mib < 1024) return `${mib.toFixed(1)} MiB`;
  return `${(mib / 1024).toFixed(2)} GiB`;
}

export function formatYearsRange(years: Applicability['years']): string {
  if (!years || years === 'unknown') return 'Sin especificar';
  return years.from === years.to ? `${years.from}` : `${years.from}–${years.to}`;
}

export function isApplicabilityPartialOrUnknown(app: Applicability): boolean {
  return (
    app.make === 'unknown' ||
    app.model === 'unknown' ||
    app.generation === 'unknown' ||
    app.years === 'unknown' ||
    app.engines.includes('unknown') ||
    app.transmissions.includes('unknown') ||
    app.markets.includes('unknown')
  );
}

export function formatApplicabilityLine(app: Applicability): string {
  const parts: string[] = [];
  if (app.make !== 'unknown' || app.model !== 'unknown') {
    parts.push(`${app.make === 'unknown' ? 'Marca N/D' : app.make} ${app.model === 'unknown' ? 'Modelo N/D' : app.model}`.trim());
  }
  if (app.generation !== 'unknown') parts.push(app.generation);
  parts.push(app.years === 'unknown' ? 'Años: sin especificar' : formatYearsRange(app.years));
  parts.push(
    app.engines.every((e) => e === 'unknown')
      ? 'Motores: sin especificar'
      : `Motores: ${app.engines.join(', ')}`,
  );
  parts.push(
    app.transmissions.every((t) => t === 'unknown')
      ? 'Transmisión: sin especificar'
      : `Transmisión: ${app.transmissions.join(', ')}`,
  );
  parts.push(
    app.markets.every((m) => m === 'unknown')
      ? 'Mercado: sin especificar'
      : `Mercado: ${app.markets.join(', ')}`,
  );
  return parts.join(' · ');
}

export function formatPrintedRange(
  printed: 'unknown' | { start: string; end: string; confidence?: string } | undefined,
): string {
  if (!printed || printed === 'unknown') return 'Folio impreso: sin verificar';
  const span = printed.start === printed.end ? printed.start : `${printed.start}–${printed.end}`;
  const confLabels: Record<string, string> = {
    verified: 'verificada',
    inferred: 'inferida',
    high: 'alta',
  };
  const conf =
    printed.confidence && printed.confidence !== 'unknown'
      ? ` (${confLabels[printed.confidence] ?? printed.confidence})`
      : '';
  return `Impresa ${span}${conf}`;
}

export function padPage(n: number): string {
  return String(n).padStart(4, '0');
}

export function classifyWorkshopGroup(title: string, fallbackSlug: string): {
  groupKey: string;
  groupLabel: string;
} {
  const match = title.match(/^(Grupo\s+\d+\s+[^·]+)/i);
  if (match) {
    const label = match[1]!.trim();
    const num = label.match(/Grupo\s+(\d+)/i)?.[1] ?? '99';
    return { groupKey: `grupo-${num}`, groupLabel: label };
  }
  if (/glosario/i.test(title) || /glosario/i.test(fallbackSlug)) {
    return { groupKey: 'apendice-glosario', groupLabel: '19 · Glosario técnico oficial' };
  }
  if (/índice/i.test(title) || /indice/i.test(fallbackSlug) || /^00-/.test(fallbackSlug)) {
    return { groupKey: '00-preliminares', groupLabel: '00 · Preliminares e índices' };
  }
  return { groupKey: 'otros', groupLabel: 'Otras secciones' };
}

export function escapeMdxAttributeText(value: string): string {
  return value.replaceAll('"', '&quot;');
}
