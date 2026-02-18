import type { ExtractionResult } from "./types.js";

export function extractText(filePath: string, content: string): ExtractionResult {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";

  switch (ext) {
    case "pdf":
      return {
        text: content,
        sourceType: "pdf",
        metadata: { note: "PDF extraction is a stub — integrate a PDF library for production use" },
      };

    case "doc":
    case "docx":
      return {
        text: content,
        sourceType: "doc",
        metadata: { note: "DOC extraction is a stub — integrate a DOC library for production use" },
      };

    case "md":
    case "markdown":
      return {
        text: content,
        sourceType: "markdown",
        metadata: {},
      };

    case "txt":
      return {
        text: content,
        sourceType: "text",
        metadata: {},
      };

    default:
      return {
        text: content,
        sourceType: "text",
        metadata: {},
      };
  }
}
