import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

export const execFileAsync = promisify(execFile);
export const EXECUTION_TIMEOUT_MS = 5000;
export const COMPILE_TIMEOUT_MS = 10_000;
export const MAX_OUTPUT_CHARS = 32_000;
export const MAX_BUFFER_BYTES = 512 * 1024;

export interface JdkBinaries {
  javac: string;
  java: string;
}

let cachedJdk: JdkBinaries | null | undefined;
const cachedBinaries = new Map<string, string | null>();

export async function verifyBinary(bin: string, args: string[] = ["--version"]): Promise<boolean> {
  try {
    await execFileAsync(bin, args, { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function resolveBinary(
  cacheKey: string,
  candidates: string[],
  checkArgs: string[] = ["--version"],
): Promise<string | null> {
  if (cachedBinaries.has(cacheKey)) {
    return cachedBinaries.get(cacheKey) ?? null;
  }
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (await verifyBinary(candidate, checkArgs)) {
      cachedBinaries.set(cacheKey, candidate);
      return candidate;
    }
  }
  cachedBinaries.set(cacheKey, null);
  return null;
}

export async function resolveJdk(): Promise<JdkBinaries | null> {
  if (cachedJdk !== undefined) return cachedJdk;

  const candidates: JdkBinaries[] = [];
  if (process.env.JAVA_HOME) {
    candidates.push({
      javac: path.join(process.env.JAVA_HOME, "bin", "javac"),
      java: path.join(process.env.JAVA_HOME, "bin", "java"),
    });
  }
  candidates.push(
    {
      javac: "/opt/homebrew/opt/openjdk/bin/javac",
      java: "/opt/homebrew/opt/openjdk/bin/java",
    },
    {
      javac: "/usr/local/opt/openjdk/bin/javac",
      java: "/usr/local/opt/openjdk/bin/java",
    },
    {
      javac: "javac",
      java: "java",
    },
  );

  for (const candidate of candidates) {
    if (
      (await verifyBinary(candidate.javac, ["-version"])) &&
      (await verifyBinary(candidate.java, ["-version"]))
    ) {
      cachedJdk = candidate;
      return candidate;
    }
  }

  cachedJdk = null;
  return null;
}

export function truncateOutput(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n… [sortie tronquée à ${MAX_OUTPUT_CHARS} caractères]`;
}

export function cleanWorkspacePaths(output: string, workspaceDir: string): string {
  const escaped = workspaceDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return output
    .replace(new RegExp(`${escaped}/src/`, "g"), "")
    .replace(new RegExp(`${escaped}/`, "g"), "")
    .trim();
}

export async function execProcess(
  bin: string,
  args: string[],
  options: { timeoutMs?: number; stdin?: string; cwd?: string } = {},
): Promise<{ stdout: string; stderr: string; exitCode: number; durationMs: number }> {
  const timeoutMs = options.timeoutMs ?? EXECUTION_TIMEOUT_MS;
  const started = Date.now();
  return new Promise((resolve) => {
    const child = execFile(
      bin,
      args,
      { timeout: timeoutMs, maxBuffer: MAX_BUFFER_BYTES, cwd: options.cwd },
      (error, stdout, stderr) => {
        const durationMs = Date.now() - started;
        if (error) {
          const timedOut = Boolean((error as { killed?: boolean }).killed);
          const code =
            typeof (error as { code?: unknown }).code === "number"
              ? Number((error as { code: number }).code)
              : 1;
          const extra = timedOut
            ? `\nTemps d'exécution dépassé (limite ${timeoutMs / 1000}s).`
            : "";
          resolve({
            stdout: truncateOutput(stdout),
            stderr: truncateOutput(`${stderr}${extra}`.trim() || error.message),
            exitCode: code,
            durationMs,
          });
          return;
        }
        resolve({
          stdout: truncateOutput(stdout),
          stderr: truncateOutput(stderr.trim()),
          exitCode: 0,
          durationMs,
        });
      },
    );

    if (options.stdin && child.stdin) {
      child.stdin.write(options.stdin);
      child.stdin.end();
    } else {
      child.stdin?.end();
    }
  });
}

