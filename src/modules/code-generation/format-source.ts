import { parseXml, type XmlNode } from "../deployment/xml.js";
import type { GeneratedFile } from "./code-generation.types.js";

const INDENT = "    ";

function formatXml(source: string) {
  if (source.includes("<!--")) return source;
  const root = parseXml(source);
  const render = (node: XmlNode, depth: number): string => {
    const pad = INDENT.repeat(depth);
    if (node.children.length === 0 || node.text.trim()) return pad + source.slice(node.start, node.end);
    return [
      pad + source.slice(node.start, node.innerStart),
      ...node.children.map((child) => render(child, depth + 1)),
      pad + source.slice(node.innerEnd, node.end),
    ].join("\n");
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n${render(root, 0)}\n`;
}

/** Breaks brace-delimited code onto lines, leaving strings and comments alone. */
function formatBraces(source: string) {
  const tokens: string[] = source.match(/\/\*[\s\S]*?\*\/|\/\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[{}();]|[^{}();'"`/]+|[\s\S]/g) ?? [];
  if (tokens.includes("//")) return source;
  const lines: string[] = [];
  let line = "";
  let depth = 0;
  let parens = 0;
  const flush = () => {
    if (line.trim()) lines.push(INDENT.repeat(Math.max(depth, 0)) + line.trim());
    line = "";
  };
  tokens.forEach((token, index) => {
    if (token === "(") parens += 1;
    if (token === ")") parens = Math.max(0, parens - 1);
    if (token === "{") {
      line = `${line.trimEnd()} {`;
      flush();
      depth += 1;
    } else if (token === "}") {
      flush();
      depth -= 1;
      line = "}";
      const next = tokens.slice(index + 1).find((t) => t.trim())?.trimStart() ?? "";
      if (!/^(;|\)|,|else|catch|finally|while)/.test(next)) flush();
    } else if (token === ";" && parens === 0) {
      line += ";";
      flush();
    } else {
      line += token;
    }
  });
  flush();
  return `${lines.join("\n")}\n`;
}

/** Models sometimes return a whole file on one line. Lay those out so they can be read. */
export function formatSource(content: string, language: GeneratedFile["language"]) {
  const body = content.trim().replace(/^<\?xml[^>]*\?>\s*/, "");
  if (body.includes("\n") || body.length < 100) return content;
  try {
    if (language === "xml" || language === "html") {
      const formatted = formatXml(body);
      return language === "html" ? formatted.replace(/^<\?xml[^>]*\?>\n/, "") : formatted;
    }
    return formatBraces(body);
  } catch {
    return content;
  }
}
