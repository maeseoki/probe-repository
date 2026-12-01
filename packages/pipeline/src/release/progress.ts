export function formatByteCount(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  if (kib < 1024) return `${kib.toFixed(1)} KiB`;
  const mib = kib / 1024;
  if (mib < 1024) return `${mib.toFixed(2)} MiB`;
  const gib = mib / 1024;
  return `${gib.toFixed(2)} GiB`;
}

export function formatDurationSeconds(ms: number): string {
  const secs = Math.max(0, ms / 1000);
  if (secs < 60) return `${secs.toFixed(1)}s`;
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  return `${mins}m${String(rem).padStart(2, "0")}s`;
}

export interface ProgressSnapshot {
  stage: string;
  processedItems: number;
  totalItems: number;
  processedBytes: number;
  totalBytes: number;
  errors: number;
  elapsedMs: number;
}

export class ProgressReporter {
  private readonly stage: string;
  private readonly totalItems: number;
  private readonly totalBytes: number;
  private readonly throttleMs: number;
  private readonly startedAt: number;
  private lastPrintAt = 0;
  private processedItems = 0;
  private processedBytes = 0;
  private errors = 0;

  constructor(options: {
    stage: string;
    totalItems: number;
    totalBytes?: number;
    throttleMs?: number;
  }) {
    this.stage = options.stage;
    this.totalItems = Math.max(0, options.totalItems);
    this.totalBytes = Math.max(0, options.totalBytes ?? 0);
    this.throttleMs = options.throttleMs ?? 400;
    this.startedAt = performance.now();
  }

  tick(deltaItems = 1, deltaBytes = 0, deltaErrors = 0, forcePrint = false): void {
    this.processedItems += deltaItems;
    this.processedBytes += deltaBytes;
    this.errors += deltaErrors;

    const now = performance.now();
    const isComplete = this.totalItems > 0 && this.processedItems >= this.totalItems;
    if (!forcePrint && !isComplete && now - this.lastPrintAt < this.throttleMs) {
      return;
    }
    this.lastPrintAt = now;
    this.print(now);
  }

  snapshot(now = performance.now()): ProgressSnapshot {
    return {
      stage: this.stage,
      processedItems: this.processedItems,
      totalItems: this.totalItems,
      processedBytes: this.processedBytes,
      totalBytes: this.totalBytes,
      errors: this.errors,
      elapsedMs: now - this.startedAt,
    };
  }

  finish(extraNote?: string): ProgressSnapshot {
    const now = performance.now();
    this.print(now, extraNote);
    return this.snapshot(now);
  }

  private print(now: number, extraNote?: string): void {
    const elapsedMs = Math.max(1, now - this.startedAt);
    const pct =
      this.totalItems > 0
        ? Math.min(100, (this.processedItems / this.totalItems) * 100)
        : 100;
    const rateBytesPerSec = this.processedBytes / (elapsedMs / 1000);
    const rateMibPerSec = rateBytesPerSec / (1024 * 1024);

    let etaStr = "--";
    if (this.processedItems > 0 && this.totalItems > this.processedItems) {
      const msPerItem = elapsedMs / this.processedItems;
      etaStr = formatDurationSeconds(msPerItem * (this.totalItems - this.processedItems));
    } else if (this.processedItems >= this.totalItems) {
      etaStr = "0.0s";
    }

    const bytesPart =
      this.totalBytes > 0
        ? `${formatByteCount(this.processedBytes)}/${formatByteCount(this.totalBytes)}`
        : formatByteCount(this.processedBytes);

    const suffix = extraNote ? ` | ${extraNote}` : "";
    console.log(
      `[${this.stage}] ${this.processedItems}/${this.totalItems} (${pct.toFixed(1)}%) | ${bytesPart} | ${rateMibPerSec.toFixed(2)} MiB/s | elapsed ${formatDurationSeconds(elapsedMs)} | eta ${etaStr} | err=${this.errors}${suffix}`,
    );
  }
}
