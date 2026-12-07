import JSZip from "jszip";
import type { JavaTestCase, ProjectFile } from "@/types/integrity";

const IGNORED_SEGMENTS = new Set([
  ".idea",
  ".git",
  "__MACOSX",
  ".vscode",
  ".settings",
  "target",
  "out",
  "build",
  "bin",
  "node_modules",
]);

export interface ParsedJavaZip {
  projectName: string;
  files: ProjectFile[];
  mainClasses: Array<{ path: string; mainClass: string }>;
  suggestedTests: JavaTestCase[];
}

function shouldIgnoreEntry(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.endsWith("/")) return true;
  const parts = normalized.split("/");
  if (parts.some((part) => IGNORED_SEGMENTS.has(part) || part.startsWith("._"))) return true;
  const filename = parts[parts.length - 1] ?? "";
  if (filename === ".DS_Store") return true;
  return !filename.toLowerCase().endsWith(".java");
}

function stripCommonRoot(paths: string[]): { rootName: string; stripped: string[] } {
  if (paths.length === 0) return { rootName: "", stripped: [] };
  const split = paths.map((p) => p.split("/"));
  const firstSegments = new Set(split.map((parts) => (parts.length > 1 ? parts[0] : "")));
  if (firstSegments.size === 1) {
    const [root] = [...firstSegments];
    if (root && root !== "src") {
      return {
        rootName: root,
        stripped: split.map((parts) => parts.slice(1).join("/")),
      };
    }
  }
  return { rootName: "", stripped: paths };
}

export function extractJavaClassName(path: string, content: string): string {
  const pkgMatch = content.match(/^\s*package\s+([a-zA-Z_][\w.]*)\s*;/m);
  const fileBase = path.split("/").pop()?.replace(/\.java$/i, "") ?? "";
  return pkgMatch ? `${pkgMatch[1]}.${fileBase}` : fileBase;
}

export function hasJavaMainMethod(content: string): boolean {
  return /public\s+static\s+void\s+main\s*\(\s*String(\s*\[\s*\]|\s*\.\.\.)\s+\w+\s*\)/.test(
    content,
  );
}

export function hasTodoMarkers(content: string): boolean {
  return /(\/\*[\s\S]*?\bTO\s*DO\b|\/\/[^\n]*\bTODO\b)/i.test(content);
}

export function detectMainClasses(files: ProjectFile[]): Array<{ path: string; mainClass: string }> {
  const result: Array<{ path: string; mainClass: string }> = [];
  for (const file of files) {
    if (!file.path.toLowerCase().endsWith(".java")) continue;
    if (hasJavaMainMethod(file.content)) {
      result.push({
        path: file.path,
        mainClass: extractJavaClassName(file.path, file.content),
      });
    }
  }
  return result;
}

export async function parseJavaZipFile(
  input: File | ArrayBuffer,
  fallbackName = "Projet Java",
): Promise<ParsedJavaZip> {
  const buffer = input instanceof ArrayBuffer ? input : await input.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  const rawEntries: Array<{ path: string; content: string }> = [];
  const names = Object.keys(zip.files).sort();

  for (const name of names) {
    const entry = zip.files[name];
    if (!entry || entry.dir) continue;
    if (shouldIgnoreEntry(name)) continue;
    const normalized = name.replace(/\\/g, "/").replace(/^\/+/, "");
    const content = await entry.async("string");
    rawEntries.push({ path: normalized, content });
  }

  if (rawEntries.length === 0) {
    throw new Error("Aucun fichier .java trouvé dans l'archive ZIP.");
  }

  const { rootName, stripped } = stripCommonRoot(rawEntries.map((item) => item.path));
  const filesWithMeta = rawEntries.map((item, idx) => {
    const cleanPath = stripped[idx] || item.path;
    return {
      path: cleanPath,
      content: item.content.replace(/\r\n/g, "\n"),
      hasTodo: hasTodoMarkers(item.content),
      hasMain: hasJavaMainMethod(item.content),
    };
  });

  const anyTodos = filesWithMeta.some((f) => f.hasTodo);
  const files: ProjectFile[] = filesWithMeta
    .map((f) => ({
      path: f.path,
      content: f.content,
      editable: anyTodos ? f.hasTodo : true,
    }))
    .sort((a, b) => {
      if (a.editable !== b.editable) return a.editable ? -1 : 1;
      return a.path.localeCompare(b.path);
    });

  const mainClasses = detectMainClasses(files);
  const count = mainClasses.length;
  const basePoints = count > 0 ? Math.floor(20 / count) : 20;
  const remainder = count > 0 ? 20 % count : 0;
  const suggestedTests: JavaTestCase[] = mainClasses.map((item, idx) => {
    const sourceFile = files.find((f) => f.path === item.path);
    const hasTodo = sourceFile ? hasTodoMarkers(sourceFile.content) : false;
    return {
      id: `test-${idx + 1}`,
      name: `Exécution ${item.mainClass}`,
      mainClass: item.mainClass,
      expectedOutput: "",
      matchMode: "compile_only",
      stdin: "",
      points: basePoints + (idx < remainder ? 1 : 0),
      forbidTodo: hasTodo,
    };
  });

  const baseFileName =
    input instanceof File ? input.name.replace(/\.zip$/i, "") : fallbackName;

  return {
    projectName: rootName || baseFileName,
    files,
    mainClasses,
    suggestedTests,
  };
}

export function concatenateProjectCode(files: ProjectFile[] | Record<string, string>): string {
  if (Array.isArray(files)) {
    return files
      .map((file) => `// === ${file.path} ===\n${file.content}`)
      .join("\n\n");
  }
  return Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, content]) => `// === ${path} ===\n${content}`)
    .join("\n\n");
}

