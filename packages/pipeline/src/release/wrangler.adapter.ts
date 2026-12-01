import { runCommand } from "../adapters/process-runner.js";
import { buildToolEnv, DEFAULT_REPO_ROOT, resolveReleaseBinary } from "../adapters/tool-resolver.js";
import { redactSecrets } from "./config.js";

export function getWranglerPathOrThrow(repoRoot: string = DEFAULT_REPO_ROOT): string {
  const resolved = resolveReleaseBinary("wrangler", repoRoot);
  if (!resolved.path) {
    throw new Error(
      "wrangler CLI not found in workspace node_modules/.bin or PATH. Run 'pnpm install --frozen-lockfile'.",
    );
  }
  return resolved.path;
}

export async function wranglerDeployStaticAssets(options: {
  repoRoot?: string;
  configPath: string;
  cwd: string;
  dryRun?: boolean;
  tag?: string;
  message?: string;
}): Promise<{
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  deployedUrl?: string;
}> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const wrangler = getWranglerPathOrThrow(repoRoot);
  const args = ["deploy", "--config", options.configPath];
  if (options.dryRun) args.push("--dry-run");
  if (options.tag) args.push("--tag", options.tag);
  if (options.message) args.push("--message", options.message);

  const res = await runCommand(wrangler, args, {
    cwd: options.cwd,
    env: buildToolEnv(repoRoot),
    timeoutMs: 600_000,
  });

  const combined = `${res.stdout}\n${res.stderr}`;
  const urlMatch = combined.match(/https:\/\/[^\s]+/);

  return {
    command: redactSecrets(`${wrangler} ${args.join(" ")}`),
    exitCode: res.exitCode,
    stdout: redactSecrets(res.stdout),
    stderr: redactSecrets(res.stderr),
    durationMs: res.durationMs,
    deployedUrl: urlMatch?.[0],
  };
}
