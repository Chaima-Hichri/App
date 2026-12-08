import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  cleanWorkspacePaths,
  COMPILE_TIMEOUT_MS,
  execFileAsync,
  execProcess,
  MAX_BUFFER_BYTES,
  resolveBinary,
  resolveJdk,
} from "@/lib/server/compilerUtils";
import type {
  CodeLanguage,
  JavaGradeReport,
  JavaTestCase,
  JavaTestResult,
  ProjectFile,
} from "@/types/integrity";

export const SUPPORTED_LANGUAGES = new Set<CodeLanguage>([
  "java",
  "c",
  "cpp",
  "python",
  "javascript",
]);

export interface SingleRunPayload {
  ok: boolean;
  compiled: boolean;
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  durationMs?: number;
  output: string;
  mode: "local" | "remote";
}

function parseJavaSingleFile(code: string): {
  relativePath: string;
  fqcn: string;
  hasMain: boolean;
} {
  const pkgMatch = code.match(/^\s*package\s+([a-zA-Z_][\w.]*)\s*;/m);
  const publicTypeMatch = code.match(
    /\bpublic\s+(?:final\s+|abstract\s+)?(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/,
  );
  const anyTypeMatch = code.match(/\b(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/);
  const className = publicTypeMatch?.[1] ?? anyTypeMatch?.[1] ?? "Main";
  const pkg = pkgMatch?.[1];
  const fqcn = pkg ? `${pkg}.${className}` : className;
  const relativePath = pkg
    ? `${pkg.replace(/\./g, "/")}/${className}.java`
    : `${className}.java`;
  const hasStandardMain =
    /\bpublic\s+static\s+void\s+main\s*\(\s*String(?:\s*\[\s*\]|\s*\.\.\.)\s+\w+\s*\)/.test(
      code,
    );
  const hasCompactMain = !anyTypeMatch && /\bvoid\s+main\s*\(\s*\)/.test(code);
  return { relativePath, fqcn, hasMain: hasStandardMain || hasCompactMain };
}

function formatRunOutput(
  header: string,
  run: { stdout: string; stderr: string; exitCode: number },
  workspaceDir: string,
): string {
  const cleanStdout = run.stdout.trim();
  const cleanStderr = cleanWorkspacePaths(run.stderr, workspaceDir);
  return [
    header,
    cleanStdout ? `\n--- Sortie ---\n${cleanStdout}` : "",
    cleanStderr ? `\n--- Erreur ---\n${cleanStderr}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const PISTON_URL = (process.env.PISTON_URL ?? "https://emkc.org/api/v2/piston").replace(/\/$/, "");

const PISTON_LANGUAGE: Record<CodeLanguage, { language: string; fileName: string }> = {
  java: { language: "java", fileName: "Main.java" },
  c: { language: "c", fileName: "main.c" },
  cpp: { language: "c++", fileName: "main.cpp" },
  python: { language: "python", fileName: "main.py" },
  javascript: { language: "javascript", fileName: "main.js" },
};

async function runSingleWithPiston(
  language: CodeLanguage,
  code: string,
  stdin: string,
): Promise<SingleRunPayload | null> {
  const spec = PISTON_LANGUAGE[language];
  if (!spec) return null;
  const fileName =
    language === "java" ? (parseJavaSingleFile(code).relativePath.split("/").pop() || spec.fileName) : spec.fileName;
  try {
    const response = await fetch(`${PISTON_URL}/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: spec.language,
        version: "*",
        files: [{ name: fileName, content: code }],
        stdin,
        compile_timeout: 10000,
        run_timeout: 5000,
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const compile = data?.compile ?? {};
    const run = data?.run ?? {};
    const compiled = compile.code === 0 || compile.code === null || compile.code === undefined;
    if (!compiled) {
      const err = String(compile.stderr || compile.stdout || "Erreur de compilation.").trim();
      return { ok: false, compiled: false, output: `Erreur de compilation :\n${err}`, mode: "remote" };
    }
    const stdout = String(run.stdout ?? "");
    const stderr = String(run.stderr ?? "");
    const exitCode = typeof run.code === "number" ? run.code : 0;
    const parts = [
      "Exécution en ligne réussie (service Piston).",
      stdout.trim() ? `\n--- Sortie ---\n${stdout.trim()}` : "",
      stderr.trim() ? `\n--- Erreur ---\n${stderr.trim()}` : "",
    ].filter(Boolean);
    return {
      ok: exitCode === 0,
      compiled: true,
      stdout,
      stderr,
      exitCode,
      output: parts.join("\n"),
      mode: "remote",
    };
  } catch {
    return null;
  }
}

async function runSingleRemoteSandbox(
  language: CodeLanguage,
  code: string,
  stdin: string,
): Promise<SingleRunPayload | null> {
  const sandboxUrl = process.env.SANDBOX_URL;
  if (sandboxUrl) {
    try {
      const response = await fetch(`${sandboxUrl.replace(/\/$/, "")}/compile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env.SANDBOX_TOKEN
            ? { Authorization: `Bearer ${process.env.SANDBOX_TOKEN}` }
            : {}),
        },
        body: JSON.stringify({ language, code, stdin }),
      });
      if (response.ok) {
        const remote = await response.json();
        return {
          ok: Boolean(remote.ok),
          compiled: Boolean(remote.compiled ?? remote.ok),
          output: String(remote.output ?? ""),
          mode: "remote",
        };
      }
    } catch {
      // fall through to Piston
    }
  }
  return runSingleWithPiston(language, code, stdin);
}

export async function runSingleFileCode(
  language: CodeLanguage,
  code: string,
  stdin = "",
): Promise<{ status: number; payload: SingleRunPayload }> {
  if (!SUPPORTED_LANGUAGES.has(language)) {
    return {
      status: 400,
      payload: {
        ok: false,
        compiled: false,
        output: `Langage non pris en charge : ${language}`,
        mode: "local",
      },
    };
  }

  if (!code.trim()) {
    return {
      status: 200,
      payload: {
        ok: false,
        compiled: false,
        output: "Le code est vide. Ajoutez une implémentation avant de compiler.",
        mode: "local",
      },
    };
  }

  let workspaceDir = "";
  try {
    workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "esprit-compile-"));

    if (language === "java") {
      const jdk = await resolveJdk();
      if (!jdk) {
        const remote = await runSingleRemoteSandbox(language, code, stdin);
        if (remote) return { status: 200, payload: remote };
        return {
          status: 200,
          payload: {
            ok: false,
            compiled: false,
            output: "Aucun JDK Java (javac/java) détecté sur le serveur.",
            mode: "local",
          },
        };
      }

      const srcRoot = path.join(workspaceDir, "src");
      const outDir = path.join(workspaceDir, "out");
      await fs.mkdir(srcRoot, { recursive: true });
      await fs.mkdir(outDir, { recursive: true });

      const parsed = parseJavaSingleFile(code);
      const sourcePath = path.join(srcRoot, parsed.relativePath);
      await fs.mkdir(path.dirname(sourcePath), { recursive: true });
      await fs.writeFile(sourcePath, code, "utf8");

      try {
        await execFileAsync(jdk.javac, ["-encoding", "UTF-8", "-d", outDir, sourcePath], {
          timeout: COMPILE_TIMEOUT_MS,
          maxBuffer: MAX_BUFFER_BYTES,
        });
      } catch (error) {
        const stderr = (error as { stderr?: string }).stderr ?? "";
        const msg =
          cleanWorkspacePaths(stderr, workspaceDir) ||
          (error instanceof Error ? error.message : "Erreur de compilation Java.");
        return {
          status: 200,
          payload: {
            ok: false,
            compiled: false,
            output: `Erreur de compilation :\n${msg}`,
            mode: "local",
          },
        };
      }

      if (!parsed.hasMain) {
        return {
          status: 200,
          payload: {
            ok: true,
            compiled: true,
            output:
              "Compilation Java réussie (0 erreur).\n(Aucune méthode main détectée pour l'exécution.)",
            mode: "local",
          },
        };
      }

      const run = await execProcess(jdk.java, ["-Dfile.encoding=UTF-8", "-cp", outDir, parsed.fqcn], {
        stdin,
      });
      return {
        status: 200,
        payload: {
          ok: run.exitCode === 0,
          compiled: true,
          stdout: run.stdout,
          stderr: run.stderr,
          exitCode: run.exitCode,
          durationMs: run.durationMs,
          output: formatRunOutput(
            `Compilation Java réussie (${parsed.fqcn}).`,
            run,
            workspaceDir,
          ),
          mode: "local",
        },
      };
    }

    if (language === "c" || language === "cpp") {
      const isCpp = language === "cpp";
      const compiler = await resolveBinary(
        language,
        isCpp
          ? [process.env.CXX ?? "", "g++", "clang++", "/usr/bin/g++", "/usr/bin/clang++"]
          : [process.env.CC ?? "", "gcc", "clang", "/usr/bin/gcc", "/usr/bin/clang"],
      );
      if (!compiler) {
        const remote = await runSingleRemoteSandbox(language, code, stdin);
        if (remote) return { status: 200, payload: remote };
        return {
          status: 200,
          payload: {
            ok: false,
            compiled: false,
            output: `Aucun compilateur ${isCpp ? "C++ (g++/clang++)" : "C (gcc/clang)"} détecté sur le serveur.`,
            mode: "local",
          },
        };
      }

      const sourceFile = path.join(workspaceDir, isCpp ? "main.cpp" : "main.c");
      const binaryFile = path.join(workspaceDir, "program");
      const objectFile = path.join(workspaceDir, "main.o");
      await fs.writeFile(sourceFile, code, "utf8");

      const hasMain = /\b(?:int|void)\s+main\s*\(/.test(code);
      const stdFlag = isCpp ? "-std=c++17" : "-std=c11";
      const compileArgs = hasMain
        ? [stdFlag, "-Wall", "-Wextra", sourceFile, "-o", binaryFile, ...(isCpp ? [] : ["-lm"])]
        : [stdFlag, "-Wall", "-Wextra", "-c", sourceFile, "-o", objectFile];

      let warnings = "";
      try {
        const compiled = await execFileAsync(compiler, compileArgs, {
          timeout: COMPILE_TIMEOUT_MS,
          maxBuffer: MAX_BUFFER_BYTES,
        });
        warnings = cleanWorkspacePaths(compiled.stderr ?? "", workspaceDir);
      } catch (error) {
        const stderr = (error as { stderr?: string }).stderr ?? "";
        const msg =
          cleanWorkspacePaths(stderr, workspaceDir) ||
          (error instanceof Error ? error.message : `Erreur de compilation ${isCpp ? "C++" : "C"}.`);
        return {
          status: 200,
          payload: {
            ok: false,
            compiled: false,
            output: `Erreur de compilation :\n${msg}`,
            mode: "local",
          },
        };
      }

      const headerBase = `Compilation ${isCpp ? "C++" : "C"} réussie (0 erreur).`;
      const header = warnings ? `${headerBase}\nAvertissements :\n${warnings}` : headerBase;

      if (!hasMain) {
        return {
          status: 200,
          payload: {
            ok: true,
            compiled: true,
            output: `${header}\n(Aucune fonction main détectée pour l'exécution.)`,
            mode: "local",
          },
        };
      }

      const run = await execProcess(binaryFile, [], { stdin, cwd: workspaceDir });
      return {
        status: 200,
        payload: {
          ok: run.exitCode === 0,
          compiled: true,
          stdout: run.stdout,
          stderr: run.stderr,
          exitCode: run.exitCode,
          durationMs: run.durationMs,
          output: formatRunOutput(header, run, workspaceDir),
          mode: "local",
        },
      };
    }

    if (language === "python") {
      const pythonBin = await resolveBinary("python", [
        process.env.PYTHON_BIN ?? "",
        "python3",
        "/opt/homebrew/bin/python3",
        "/usr/local/bin/python3",
        "/usr/bin/python3",
      ]);
      if (!pythonBin) {
        const remote = await runSingleRemoteSandbox(language, code, stdin);
        if (remote) return { status: 200, payload: remote };
        return {
          status: 200,
          payload: {
            ok: false,
            compiled: false,
            output: "Interpréteur Python 3 introuvable sur le serveur.",
            mode: "local",
          },
        };
      }

      const scriptPath = path.join(workspaceDir, "main.py");
      await fs.writeFile(scriptPath, code, "utf8");

      try {
        await execFileAsync(pythonBin, ["-m", "py_compile", scriptPath], {
          timeout: COMPILE_TIMEOUT_MS,
          maxBuffer: MAX_BUFFER_BYTES,
        });
      } catch (error) {
        const stderr = (error as { stderr?: string }).stderr ?? "";
        const msg =
          cleanWorkspacePaths(stderr, workspaceDir) ||
          (error instanceof Error ? error.message : "Erreur de syntaxe Python.");
        return {
          status: 200,
          payload: {
            ok: false,
            compiled: false,
            output: `Erreur de syntaxe Python :\n${msg}`,
            mode: "local",
          },
        };
      }

      const run = await execProcess(pythonBin, [scriptPath], { stdin, cwd: workspaceDir });
      return {
        status: 200,
        payload: {
          ok: run.exitCode === 0,
          compiled: true,
          stdout: run.stdout,
          stderr: run.stderr,
          exitCode: run.exitCode,
          durationMs: run.durationMs,
          output: formatRunOutput("Vérification et exécution Python réussies.", run, workspaceDir),
          mode: "local",
        },
      };
    }

    const nodeBin = process.execPath;
    const jsPath = path.join(workspaceDir, "main.js");
    await fs.writeFile(jsPath, code, "utf8");

    try {
      await execFileAsync(nodeBin, ["--check", jsPath], {
        timeout: COMPILE_TIMEOUT_MS,
        maxBuffer: MAX_BUFFER_BYTES,
      });
    } catch (error) {
      const stderr = (error as { stderr?: string }).stderr ?? "";
      const msg =
        cleanWorkspacePaths(stderr, workspaceDir) ||
        (error instanceof Error ? error.message : "Erreur de syntaxe JavaScript.");
      return {
        status: 200,
        payload: {
          ok: false,
          compiled: false,
          output: `Erreur de syntaxe JavaScript :\n${msg}`,
          mode: "local",
        },
      };
    }

    const run = await execProcess(nodeBin, [jsPath], { stdin, cwd: workspaceDir });
    return {
      status: 200,
      payload: {
        ok: run.exitCode === 0,
        compiled: true,
        stdout: run.stdout,
        stderr: run.stderr,
        exitCode: run.exitCode,
        durationMs: run.durationMs,
        output: formatRunOutput("Vérification et exécution JavaScript réussies.", run, workspaceDir),
        mode: "local",
      },
    };
  } catch (error) {
    return {
      status: 500,
      payload: {
        ok: false,
        compiled: false,
        output: error instanceof Error ? error.message : String(error),
        mode: "local",
      },
    };
  } finally {
    if (workspaceDir) {
      await fs.rm(workspaceDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

const FINAL_GRADE_TOTAL = 20;

function sanitizeRelativeJavaPath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.includes("..") || !normalized.toLowerCase().endsWith(".java")) {
    return null;
  }
  return normalized;
}

function scaleScoreToTwenty(rawScore: number, rawMax: number): number {
  if (rawMax <= 0) return 0;
  const scaled = (rawScore / rawMax) * FINAL_GRADE_TOTAL;
  return Math.max(0, Math.min(FINAL_GRADE_TOTAL, Math.round(scaled * 100) / 100));
}

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

function hasRemainingTodo(content: string): boolean {
  return /(\/\*[\s\S]*?\bTO\s*DO\b|\/\/[^\n]*\bTODO\b)/i.test(content);
}

function findFileForMainClass(files: ProjectFile[], mainClass: string): ProjectFile | undefined {
  const simple = mainClass.split(".").pop() ?? mainClass;
  const suffix = `${mainClass.replace(/\./g, "/")}.java`;
  return (
    files.find((file) => file.path.replace(/\\/g, "/").endsWith(suffix)) ??
    files.find((file) => file.path.split("/").pop() === `${simple}.java`)
  );
}

function extractClassNameFromCode(code: string, fallback = "AutoTest"): string {
  const pkgMatch = code.match(/^\s*package\s+([a-zA-Z_][\w.]*)\s*;/m);
  const classMatch = code.match(/\b(?:public\s+)?class\s+([A-Za-z_]\w*)/);
  const cls = classMatch?.[1] ?? fallback;
  return pkgMatch ? `${pkgMatch[1]}.${cls}` : cls;
}

function evaluateJavaTestOutput(
  test: JavaTestCase,
  stdout: string,
  stderr: string,
  exitCode: number,
  targetFiles: ProjectFile[],
): { passed: boolean; error?: string } {
  if (exitCode !== 0) {
    return { passed: false, error: stderr || `Code de sortie non nul (${exitCode}).` };
  }

  if (test.forbidTodo) {
    const todoFile = targetFiles.find((file) => hasRemainingTodo(file.content));
    if (todoFile) {
      return {
        passed: false,
        error: `Marqueur TO DO encore présent dans ${todoFile.path}.`,
      };
    }
  }

  if (test.requiredPatterns && test.requiredPatterns.length > 0) {
    const combined = targetFiles.map((file) => file.content).join("\n");
    for (const pattern of test.requiredPatterns) {
      const clean = pattern.trim();
      if (clean && !combined.includes(clean)) {
        return {
          passed: false,
          error: `Motif requis manquant dans le code : "${clean}"`,
        };
      }
    }
  }

  const expected = normalizeText(test.expectedOutput ?? "");
  const actual = normalizeText(stdout);

  if (test.matchMode === "compile_only" || !expected) {
    return { passed: true };
  }

  if (test.matchMode === "exact") {
    return actual === expected
      ? { passed: true }
      : { passed: false, error: "La sortie exacte ne correspond pas à la sortie attendue." };
  }

  if (test.matchMode === "regex") {
    try {
      const regex = new RegExp(expected, "m");
      return regex.test(actual)
        ? { passed: true }
        : { passed: false, error: "La sortie ne correspond pas à l'expression régulière attendue." };
    } catch {
      return { passed: false, error: "Expression régulière de test invalide." };
    }
  }

  if (test.matchMode === "lines") {
    const expectedLines = expected.split("\n").map((l) => l.trim()).filter(Boolean);
    const actualLines = actual.split("\n").map((l) => l.trim()).filter(Boolean);
    const allMatch =
      expectedLines.length <= actualLines.length &&
      expectedLines.every((line, index) => actualLines[index] === line);
    return allMatch
      ? { passed: true }
      : { passed: false, error: "Les lignes de sortie ne correspondent pas ligne à ligne." };
  }

  const expectedChunks = expected.split("\n").map((l) => l.trim()).filter(Boolean);
  const missing = expectedChunks.find((chunk) => !actual.includes(chunk));
  return missing
    ? { passed: false, error: `Sortie attendue non trouvée : "${missing}"` }
    : { passed: true };
}

export async function runJavaProject(input: {
  mode: "run" | "grade";
  rawFiles: ProjectFile[];
  testCases?: JavaTestCase[];
  mainClass?: string;
  stdin?: string;
}): Promise<{ status: number; payload: Record<string, unknown> }> {
  let workspaceDir = "";

  try {
    const mode = input.mode;
    const mainClass = String(input.mainClass ?? "").trim();
    const stdin = String(input.stdin ?? "");
    const testCases = Array.isArray(input.testCases) ? input.testCases : [];

    const files: ProjectFile[] = [];
    for (const raw of input.rawFiles) {
      const safePath = sanitizeRelativeJavaPath(String(raw?.path ?? ""));
      if (!safePath) continue;
      files.push({
        path: safePath,
        content: String(raw?.content ?? ""),
        editable: Boolean(raw?.editable),
      });
    }

    if (files.length === 0) {
      return {
        status: 400,
        payload: {
          ok: false,
          compiled: false,
          output: "Aucun fichier Java valide fourni.",
          mode: "local",
        },
      };
    }

    const jdk = await resolveJdk();
    if (!jdk) {
      const sandboxUrl = process.env.SANDBOX_URL;
      if (sandboxUrl) {
        try {
          const response = await fetch(`${sandboxUrl.replace(/\/$/, "")}/compile-java`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(process.env.SANDBOX_TOKEN
                ? { Authorization: `Bearer ${process.env.SANDBOX_TOKEN}` }
                : {}),
            },
            body: JSON.stringify({ mode, mainClass, stdin, files, testCases }),
          });
          if (response.ok) {
            const remote = await response.json();
            return { status: 200, payload: remote as Record<string, unknown> };
          }
        } catch {
          // fall through to Piston
        }
      }

      // Fallback en ligne (Piston) : supporte run/compile d'un projet Java sans JDK local.
      if (mode === "run") {
        try {
          const pistonFiles = files.map((f) => ({
            name: f.path.replace(/^[\\/]+/, ""),
            content: f.content,
          }));
          // Piston needs a clear entrypoint name; ensure main class file is named plainly too.
          const response = await fetch(`${PISTON_URL}/execute`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              language: "java",
              version: "*",
              files: pistonFiles,
              stdin,
              compile_timeout: 10000,
              run_timeout: 5000,
            }),
          });
          if (response.ok) {
            const data = await response.json();
            const compile = data?.compile ?? {};
            const run = data?.run ?? {};
            const compiledOk = compile.code === 0 || compile.code === null || compile.code === undefined;
            if (!compiledOk) {
              const err = String(compile.stderr || compile.stdout || "Erreur de compilation.").trim();
              return { status: 200, payload: { ok: false, compiled: false, compileOutput: err, stdout: "", stderr: err, output: `Erreur de compilation :\n${err}`, exitCode: 1, durationMs: 0, mode: "remote" } };
            }
            const stdout = String(run.stdout ?? "");
            const stderr = String(run.stderr ?? "");
            const exitCode = typeof run.code === "number" ? run.code : 0;
            const combinedOutput = [
              "Compilation réussie (service en ligne Piston).",
              stdout ? `\n--- Sortie ---\n${stdout}` : "",
              stderr ? `\n--- Erreur ---\n${stderr}` : "",
            ].filter(Boolean).join("\n");
            return { status: 200, payload: { ok: exitCode === 0, compiled: true, compileOutput: "Compilation réussie (0 erreur).", stdout, stderr, output: combinedOutput, exitCode, durationMs: 0, mode: "remote" } };
          }
        } catch {
          // fall through to error
        }
      } else {
        // grade mode without JDK: attempt a remote compile check via Piston (best-effort).
        try {
          const pistonFiles = files.map((f) => ({ name: f.path.split("/").pop() || "Main.java", content: f.content }));
          const response = await fetch(`${PISTON_URL}/execute`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ language: "java", version: "*", files: pistonFiles, stdin: "", compile_timeout: 10000, run_timeout: 3000 }),
          });
          if (response.ok) {
            const data = await response.json();
            const compile = data?.compile ?? {};
            const compiledOk = compile.code === 0 || compile.code === null || compile.code === undefined;
            const compileOutput = compiledOk ? "Compilation réussie (service en ligne Piston)." : String(compile.stderr || compile.stdout || "Erreur de compilation.").trim();
            const effectiveTests = testCases.length > 0 ? testCases : [{ id: "compile-check", name: "Compilation du projet", mainClass, expectedOutput: "", matchMode: "compile_only" as const, points: 20 }];
            const rawMaxScore = effectiveTests.reduce((s, t) => s + Math.max(0, Number(t.points) || 0), 0);
            const results = effectiveTests.map((t) => {
              const pointsMax = Math.max(0, Number(t.points) || 0);
              const passed = compiledOk && (t.matchMode === "compile_only" || !t.expectedOutput);
              return { testId: t.id, name: t.name, mainClass: t.mainClass, passed, pointsEarned: passed ? pointsMax : 0, pointsMax, actualOutput: compiledOk ? String(data?.run?.stdout ?? "") : "", expectedOutput: t.expectedOutput ?? "", error: compiledOk ? (passed ? undefined : "Évaluation détaillée indisponible sans JDK serveur (mode en ligne).") : "Échec de compilation du projet.", durationMs: 0 };
            });
            const rawScore = results.reduce((s, r) => s + r.pointsEarned, 0);
            const score = rawMaxScore > 0 ? Math.max(0, Math.min(20, Math.round((rawScore / rawMaxScore) * 20 * 100) / 100)) : 0;
            return { status: 200, payload: { compiled: compiledOk, compileOutput, score, maxScore: 20, rawScore, rawMaxScore, passedCount: results.filter((r) => r.passed).length, totalCount: results.length, results, mode: "remote" } };
          }
        } catch {
          // fall through
        }
      }

      return {
        status: 200,
        payload: {
          ok: false,
          compiled: false,
          output:
            "Aucun JDK détecté sur le serveur et le service de compilation en ligne est indisponible. Réessayez plus tard ou contactez l'administrateur (SANDBOX_URL/PISTON_URL).",
          mode: "local",
        },
      };
    }

    workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "esprit-java-"));
    const srcRoot = path.join(workspaceDir, "src");
    const outDir = path.join(workspaceDir, "out");
    await fs.mkdir(srcRoot, { recursive: true });
    await fs.mkdir(outDir, { recursive: true });

    const writtenSources: string[] = [];
    for (const file of files) {
      const dest = path.join(srcRoot, file.path);
      if (!dest.startsWith(srcRoot + path.sep)) continue;
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, file.content, "utf8");
      writtenSources.push(dest);
    }

    let compiled = true;
    let compileOutput = "Compilation réussie (0 erreur).";
    try {
      await execFileAsync(jdk.javac, ["-encoding", "UTF-8", "-d", outDir, ...writtenSources], {
        timeout: COMPILE_TIMEOUT_MS,
        maxBuffer: MAX_BUFFER_BYTES,
      });
    } catch (error) {
      compiled = false;
      const stderr = (error as { stderr?: string }).stderr ?? "";
      compileOutput =
        cleanWorkspacePaths(stderr, workspaceDir) ||
        (error instanceof Error ? error.message : "Erreur de compilation Java.");
    }

    if (mode === "run") {
      if (!compiled) {
        return {
          status: 200,
          payload: {
            ok: false,
            compiled: false,
            compileOutput,
            stdout: "",
            stderr: compileOutput,
            output: `Erreur de compilation :\n${compileOutput}`,
            exitCode: 1,
            durationMs: 0,
            mode: "jdk",
          },
        };
      }

      if (!mainClass) {
        return {
          status: 200,
          payload: {
            ok: true,
            compiled: true,
            compileOutput,
            stdout: "",
            stderr: "",
            output: compileOutput,
            exitCode: 0,
            durationMs: 0,
            mode: "jdk",
          },
        };
      }

      const runResult = await execProcess(
        jdk.java,
        ["-Dfile.encoding=UTF-8", "-cp", outDir, mainClass],
        { stdin },
      );
      const combinedOutput = [
        compileOutput,
        runResult.stdout ? `\n--- Sortie (${mainClass}) ---\n${runResult.stdout}` : "",
        runResult.stderr ? `\n--- Erreur (${mainClass}) ---\n${runResult.stderr}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      return {
        status: 200,
        payload: {
          ok: runResult.exitCode === 0,
          compiled: true,
          compileOutput,
          stdout: runResult.stdout,
          stderr: runResult.stderr,
          output: combinedOutput,
          exitCode: runResult.exitCode,
          durationMs: runResult.durationMs,
          mode: "jdk",
        },
      };
    }

    const effectiveTests: JavaTestCase[] =
      testCases.length > 0
        ? testCases
        : [
            {
              id: "compile-check",
              name: "Compilation du projet",
              mainClass,
              expectedOutput: "",
              matchMode: "compile_only",
              points: 20,
            },
          ];

    const rawMaxScore = effectiveTests.reduce(
      (sum, test) => sum + Math.max(0, Number(test.points) || 0),
      0,
    );

    if (!compiled) {
      const report: JavaGradeReport = {
        compiled: false,
        compileOutput,
        score: 0,
        maxScore: FINAL_GRADE_TOTAL,
        rawScore: 0,
        rawMaxScore,
        passedCount: 0,
        totalCount: effectiveTests.length,
        mode: "jdk",
        results: effectiveTests.map((test) => ({
          testId: test.id,
          name: test.name,
          mainClass: test.mainClass,
          passed: false,
          pointsEarned: 0,
          pointsMax: Math.max(0, Number(test.points) || 0),
          actualOutput: "",
          expectedOutput: test.expectedOutput ?? "",
          error: "Échec de compilation du projet.",
          durationMs: 0,
        })),
      };
      return { status: 200, payload: report as unknown as Record<string, unknown> };
    }

    const results: JavaTestResult[] = [];

    for (let index = 0; index < effectiveTests.length; index += 1) {
      const test = effectiveTests[index];
      const pointsMax = Math.max(0, Number(test.points) || 0);
      let classpath = outDir;
      let targetMainClass = test.mainClass;

      if (test.testCode?.trim()) {
        const testDir = path.join(workspaceDir, `test-${index}`);
        const testOut = path.join(testDir, "out");
        await fs.mkdir(testDir, { recursive: true });
        await fs.mkdir(testOut, { recursive: true });

        const fqcn = extractClassNameFromCode(test.testCode, `AutoTest${index + 1}`);
        const relTestFile = `${fqcn.replace(/\./g, "/")}.java`;
        const testFilePath = path.join(testDir, relTestFile);
        await fs.mkdir(path.dirname(testFilePath), { recursive: true });
        await fs.writeFile(testFilePath, test.testCode, "utf8");

        try {
          await execFileAsync(
            jdk.javac,
            ["-encoding", "UTF-8", "-cp", outDir, "-d", testOut, testFilePath],
            { timeout: COMPILE_TIMEOUT_MS, maxBuffer: MAX_BUFFER_BYTES },
          );
          classpath = `${testOut}${path.delimiter}${outDir}`;
          targetMainClass = fqcn;
        } catch (error) {
          const stderr = cleanWorkspacePaths((error as { stderr?: string }).stderr ?? "", testDir);
          results.push({
            testId: test.id,
            name: test.name,
            mainClass: test.mainClass || fqcn,
            passed: false,
            pointsEarned: 0,
            pointsMax,
            actualOutput: "",
            expectedOutput: test.expectedOutput ?? "",
            error: `Erreur dans le code de test : ${stderr || "compilation échouée"}`,
            durationMs: 0,
          });
          continue;
        }
      }

      if (!targetMainClass) {
        results.push({
          testId: test.id,
          name: test.name,
          mainClass: "",
          passed: true,
          pointsEarned: pointsMax,
          pointsMax,
          actualOutput: compileOutput,
          expectedOutput: "",
          durationMs: 0,
        });
        continue;
      }

      const runResult = await execProcess(
        jdk.java,
        ["-Dfile.encoding=UTF-8", "-cp", classpath, targetMainClass],
        { stdin: test.stdin ?? "" },
      );
      const targetFile = findFileForMainClass(files, test.mainClass || targetMainClass);
      const filesToInspect = targetFile ? [targetFile] : files.filter((f) => f.editable);
      const verdict = evaluateJavaTestOutput(
        test,
        runResult.stdout,
        runResult.stderr,
        runResult.exitCode,
        filesToInspect.length > 0 ? filesToInspect : files,
      );

      results.push({
        testId: test.id,
        name: test.name,
        mainClass: targetMainClass,
        passed: verdict.passed,
        pointsEarned: verdict.passed ? pointsMax : 0,
        pointsMax,
        actualOutput: runResult.stdout,
        expectedOutput: test.expectedOutput ?? "",
        error: verdict.error,
        durationMs: runResult.durationMs,
      });
    }

    const rawScore = results.reduce((sum, item) => sum + item.pointsEarned, 0);
    const score = scaleScoreToTwenty(rawScore, rawMaxScore);
    const passedCount = results.filter((item) => item.passed).length;

    const report: JavaGradeReport = {
      compiled: true,
      compileOutput,
      score,
      maxScore: FINAL_GRADE_TOTAL,
      rawScore,
      rawMaxScore,
      passedCount,
      totalCount: results.length,
      results,
      mode: "jdk",
    };

    return { status: 200, payload: report as unknown as Record<string, unknown> };
  } catch (error) {
    return {
      status: 500,
      payload: {
        ok: false,
        compiled: false,
        output: error instanceof Error ? error.message : String(error),
        mode: "local",
      },
    };
  } finally {
    if (workspaceDir) {
      await fs.rm(workspaceDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

