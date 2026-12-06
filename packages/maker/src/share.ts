// Sharing without a server or an account.
//
// A share link carries the whole tool after the "#". Browsers never send that
// part of an address to any server, so the tool goes from one device to another
// and nowhere else. Tools too big for a link travel as a file.

import { readTool, type ReadResult, type UserTool } from "./model";

/** Longer links than this get cut by some chat apps and email programs. */
export const MAX_LINK_PAYLOAD = 6000;
/** Refuse to unpack anything bigger: a tiny link must not expand into a huge page. */
const MAX_UNPACKED = 4_000_000;

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }, limit: number): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes).then(() => writer.close()).catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { void reader.cancel(); throw new Error("too big"); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

const canCompress = () => typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";

/** The tool packed for a link: "z." + compressed, or "j." + plain where the browser cannot compress. */
export async function packTool(tool: UserTool): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(tool));
  if (canCompress()) {
    try {
      const packed = await pipe(bytes, new CompressionStream("deflate-raw") as unknown as { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }, MAX_UNPACKED);
      return `z.${toBase64Url(packed)}`;
    } catch { /* fall through to plain */ }
  }
  return `j.${toBase64Url(bytes)}`;
}

/** Reads a packed tool. Never throws: a bad link comes back as tool null with the reason. */
export async function unpackTool(payload: string): Promise<ReadResult> {
  const bad = (why: string): ReadResult => ({ tool: null, problems: [why] });
  const kind = payload.slice(0, 2);
  const body = payload.slice(2);
  if ((kind !== "z." && kind !== "j.") || !/^[A-Za-z0-9_-]+$/.test(body)) return bad("This link does not hold a tool. It may have been cut short when it was copied.");
  let bytes: Uint8Array;
  try { bytes = fromBase64Url(body); } catch { return bad("This link is damaged. Ask for it to be sent again."); }
  if (kind === "z.") {
    if (!canCompress()) return bad("This browser cannot open compressed links. Ask for the tool as a file instead.");
    try { bytes = await pipe(bytes, new DecompressionStream("deflate-raw") as unknown as { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }, MAX_UNPACKED); }
    catch { return bad("This link is damaged or was cut short. Ask for it to be sent again."); }
  }
  let json: unknown;
  try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { return bad("This link is damaged. Ask for it to be sent again."); }
  return readTool(json);
}

/** The packed tool in an address's "#" part, or null. */
export function payloadFromHash(hash: string): string | null {
  const m = /[#&]tool=([A-Za-z0-9_.-]+)/.exec(hash);
  return m ? m[1] : null;
}

export function shareUrl(viewerUrl: string, payload: string): string {
  return `${viewerUrl.replace(/#.*$/, "")}#tool=${payload}`;
}

/** The tool as a file's text. */
export function toolFileText(tool: UserTool): string {
  return JSON.stringify(tool, null, 2) + "\n";
}

export function toolFileName(tool: UserTool): string {
  const slug = tool.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "my-tool";
  return `${slug}.loguebio-tool.json`;
}

/** Reads a tool file's text. Never throws. */
export function readToolFile(text: string): ReadResult {
  try { return readTool(JSON.parse(text)); } catch { return { tool: null, problems: ["This file could not be read as a LogueBio tool."] }; }
}
