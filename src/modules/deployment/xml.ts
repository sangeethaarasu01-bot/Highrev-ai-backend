export const METADATA_NS = "http://soap.sforce.com/2006/04/metadata";

export type XmlNode = {
  /** Tag name without its namespace prefix. */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
  /** Offsets of the whole element and of its inner content in the source. */
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
};

export class XmlError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(message);
  }
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const ENTITY = /&(?:(lt|gt|amp|quot|apos)|#(\d{1,7})|#x([0-9a-fA-F]{1,6}));/g;
const NAME = /^[A-Za-z_][\w.:-]*$/;

function decode(value: string) {
  return value.replace(ENTITY, (_, named?: string, dec?: string, hex?: string) => {
    if (named) return ENTITIES[named]!;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

export function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Parses well-formed XML. Document type declarations are rejected. */
export function parseXml(source: string): XmlNode {
  let i = 0;
  let root: XmlNode | undefined;
  const stack: Array<{ node: XmlNode; raw: string }> = [];
  const fail = (message: string, at = i): never => {
    throw new XmlError(message, source.slice(0, at).split("\n").length);
  };
  const until = (token: string, from: number, what: string) => {
    const index = source.indexOf(token, from);
    return index < 0 ? fail(`Unclosed ${what}`) : index;
  };
  const checkText = (value: string, at: number) => {
    const bad = value.replace(ENTITY, "").indexOf("&");
    if (bad >= 0) fail('Unescaped "&". Use &amp; instead.', at);
  };

  while (i < source.length) {
    const open = source.indexOf("<", i);
    const stop = open < 0 ? source.length : open;
    if (stop > i) {
      const chunk = source.slice(i, stop);
      const top = stack.at(-1);
      if (top) {
        checkText(chunk, i);
        top.node.text += decode(chunk);
      } else if (chunk.trim()) {
        fail(root ? "Unexpected text after the root element" : "Unexpected text before the root element");
      }
      i = stop;
      continue;
    }

    if (source.startsWith("<!--", i)) {
      i = until("-->", i + 4, "comment") + 3;
    } else if (source.startsWith("<![CDATA[", i)) {
      const top = stack.at(-1) ?? fail("Unexpected CDATA outside the root element");
      const close = until("]]>", i + 9, "CDATA section");
      top.node.text += source.slice(i + 9, close);
      i = close + 3;
    } else if (source.startsWith("<?", i)) {
      i = until("?>", i + 2, "XML declaration") + 2;
    } else if (source.startsWith("<!", i)) {
      fail("Document type declarations are not supported");
    } else if (source.startsWith("</", i)) {
      const close = until(">", i, "closing tag");
      const raw = source.slice(i + 2, close).trim();
      const top = stack.pop() ?? fail(`Unexpected closing tag </${raw}>`);
      if (top.raw !== raw) fail(`Expected </${top.raw}> but found </${raw}>`);
      top.node.innerEnd = i;
      top.node.end = i = close + 1;
    } else {
      let close = i + 1;
      let quote = "";
      for (; close < source.length; close += 1) {
        const char = source[close]!;
        if (quote) {
          if (char === quote) quote = "";
        } else if (char === '"' || char === "'") quote = char;
        else if (char === ">") break;
        else if (char === "<") fail("Unclosed tag");
      }
      if (close >= source.length) fail("Unclosed tag");
      let body = source.slice(i + 1, close);
      const selfClosing = body.endsWith("/");
      if (selfClosing) body = body.slice(0, -1);
      const raw = /^[^\s]+/.exec(body)?.[0] ?? "";
      if (!NAME.test(raw)) fail(`Invalid tag <${raw}>`);

      const attrs: Record<string, string> = {};
      let rest = body.slice(raw.length);
      const attr = /^\s+([^\s=]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/;
      while (rest.trim()) {
        const match = attr.exec(rest) ?? fail(`Invalid attributes in <${raw}>`);
        const value = match[2] ?? match[3] ?? "";
        checkText(value, i);
        attrs[match[1]!] = decode(value);
        rest = rest.slice(match[0].length);
      }

      const node: XmlNode = {
        name: raw.slice(raw.indexOf(":") + 1),
        attrs,
        children: [],
        text: "",
        start: i,
        end: close + 1,
        innerStart: close + 1,
        innerEnd: close + 1,
      };
      const parent = stack.at(-1);
      if (parent) parent.node.children.push(node);
      else if (root) fail(`Unexpected second root element <${raw}>`);
      else root = node;
      if (!selfClosing) {
        if (stack.length > 200) fail("XML is nested too deeply");
        stack.push({ node, raw });
      }
      i = close + 1;
    }
  }

  const unclosed = stack.at(-1);
  if (unclosed) fail(`<${unclosed.raw}> is never closed`, unclosed.node.start);
  return root ?? fail("No XML root element found", 0);
}

export const child = (node: XmlNode | undefined, name: string) =>
  node?.children.find((item) => item.name === name);
export const childrenNamed = (node: XmlNode | undefined, name: string) =>
  node?.children.filter((item) => item.name === name) ?? [];
export const childText = (node: XmlNode | undefined, name: string) => child(node, name)?.text.trim() ?? "";
