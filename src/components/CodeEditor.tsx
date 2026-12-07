"use client";

import dynamic from "next/dynamic";
import type { OnMount } from "@monaco-editor/react";
import type { CodeLanguage } from "@/types/integrity";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-[#6b7280]">
      Chargement de l'éditeur…
    </div>
  ),
});

const MONACO_LANGUAGE: Record<CodeLanguage, string> = {
  java: "java",
  c: "c",
  cpp: "cpp",
  python: "python",
  javascript: "javascript",
};

interface CodeEditorProps {
  language: CodeLanguage;
  value: string;
  onChange: (value: string) => void;
  onPaste?: () => void;
  height?: string;
  readOnly?: boolean;
}

export function CodeEditor({
  language,
  value,
  onChange,
  onPaste,
  height = "100%",
  readOnly,
}: CodeEditorProps) {
  const handleMount: OnMount = (editor) => {
    editor.onDidPaste(() => onPaste?.());
  };

  return (
    <MonacoEditor
      height={height}
      language={MONACO_LANGUAGE[language]}
      theme="vs"
      value={value}
      onChange={(next) => onChange(next ?? "")}
      onMount={handleMount}
      options={{
        readOnly,
        minimap: { enabled: false },
        fontSize: 14,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        lineNumbers: "on",
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 4,
        padding: { top: 12 },
        renderLineHighlight: "line",
        wordWrap: "on",
        contextmenu: false,
      }}
    />
  );
}
