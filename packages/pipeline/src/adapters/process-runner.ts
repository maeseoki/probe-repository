import { spawn } from "node:child_process";

export interface RunCommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxOutputBytes?: number;
}

export interface RunCommandResult {
  command: string;
  args: string[];
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  maxRssKb: number | null;
}

export class CommandExecutionError extends Error {
  readonly result: RunCommandResult;

  constructor(message: string, result: RunCommandResult) {
    super(message);
    this.name = "CommandExecutionError";
    this.result = result;
  }
}

/**
 * Execute an external CLI binary safely with argument arrays (`shell: false`),
 * streaming capture, AbortSignal support, and bounded output buffering.
 */
export async function runCommand(
  command: string,
  args: string[],
  options: RunCommandOptions = {},
): Promise<RunCommandResult> {
  const startedAt = performance.now();
  const maxBytes = options.maxOutputBytes ?? 32 * 1024 * 1024;

  return new Promise<RunCommandResult>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      signal: options.signal,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutLen = 0;
    let stderrLen = 0;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    if (options.timeoutMs && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        if (!settled) {
          child.kill("SIGTERM");
          setTimeout(() => child.kill("SIGKILL"), 1500).unref();
        }
      }, options.timeoutMs);
    }

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdoutLen < maxBytes) {
        const slice = chunk.subarray(0, maxBytes - stdoutLen);
        stdoutChunks.push(slice);
        stdoutLen += slice.length;
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderrLen < maxBytes) {
        const slice = chunk.subarray(0, maxBytes - stderrLen);
        stderrChunks.push(slice);
        stderrLen += slice.length;
      }
    });

    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(err);
    });

    child.on("close", (code, signal) => {
      if (timer) clearTimeout(timer);
      if (settled) return;
      settled = true;

      const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      const exitCode = code ?? (signal ? 128 : 1);

      const result: RunCommandResult = {
        command,
        args,
        exitCode,
        durationMs,
        stdout,
        stderr,
        maxRssKb: null,
      };

      if (exitCode !== 0) {
        reject(
          new CommandExecutionError(
            `Command failed (${exitCode}): ${command} ${args.join(" ")}\n${stderr.slice(0, 1000)}`,
            result,
          ),
        );
        return;
      }

      resolve(result);
    });
  });
}

/**
 * Run a command wrapped with `/usr/bin/time -f "MAX_RSS_KB=%M"` when available
 * to capture real peak resident memory without affecting stdout/stderr of the child.
 */
export async function runCommandMeasured(
  command: string,
  args: string[],
  options: RunCommandOptions = {},
): Promise<RunCommandResult> {
  const gnuTime = "/usr/bin/time";
  const fs = await import("node:fs");
  if (!fs.existsSync(gnuTime)) {
    return runCommand(command, args, options);
  }
  const marker = "__PROBE_MAXRSS_KB=";
  const res = await runCommand(
    gnuTime,
    ["-f", `${marker}%M`, command, ...args],
    options,
  );
  const lines = res.stderr.split(/\r?\n/);
  let maxRssKb: number | null = null;
  const filteredStderr: string[] = [];
  for (const line of lines) {
    if (line.startsWith(marker)) {
      const parsed = Number.parseInt(line.slice(marker.length).trim(), 10);
      if (Number.isFinite(parsed)) maxRssKb = parsed;
    } else {
      filteredStderr.push(line);
    }
  }
  return {
    ...res,
    command,
    args,
    stderr: filteredStderr.join("\n").trim(),
    maxRssKb,
  };
}
