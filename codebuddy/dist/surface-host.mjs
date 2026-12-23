import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/surface-host.ts
import * as net from "node:net";
import { chmodSync, unlinkSync } from "node:fs";

// node_modules/@stencil-hq/tern/dist/wire.js
import { createHash } from "node:crypto";
var PROTOCOL_VERSION = 1;
var DEFAULT_APC = 65536;
var DEFAULT_CREDITS = 2;
var MAX_BLOB = 16 * 1024 * 1024;
var KINDS = [
  "col",
  "row",
  "card",
  "section",
  "rule",
  "spacer",
  "text",
  "md",
  "code",
  "diff",
  "ansi",
  "math",
  "image",
  "media",
  "web",
  "kv",
  "stats",
  "table",
  "tree",
  "json",
  "badge",
  "kbd",
  "icon",
  "spinner",
  "shimmer",
  "elapsed",
  "progress",
  "rate",
  "list",
  "item",
  "tabs",
  "editor",
  "input",
  "button",
  "status",
  "seg",
  "overlay",
  "toast",
  "rows",
  "picker",
  "prefs",
  "tool",
  "checklist",
  "agent",
  "chart",
  "meter",
  "block",
  "effort",
  "select",
  "switch",
  "slider",
  "field",
  "otp",
  "buttons",
  "avatar",
  "avatars",
  "breadcrumb",
  "pager",
  "empty",
  "skeleton",
  "calendar",
  "date",
  "menu",
  "menubar",
  "nav",
  "split",
  "scroll",
  "carousel",
  "message",
  "attachment",
  "trace",
  "stacktrace",
  "shell",
  "suggestions",
  "questions",
  "doc",
  "el"
];
var TEXT_KINDS = [
  "text",
  "md",
  "code",
  "ansi",
  "math",
  "editor",
  "input",
  "shimmer",
  "doc",
  "el"
];
var textKinds = Object.fromEntries(TEXT_KINDS.map((kind) => [kind, true]));
function isTextKind(kind) {
  return textKinds[kind] === true;
}
var encoder = new TextEncoder();
var APC_START = encoder.encode("\x1B_tsp;");
var ST = encoder.encode("\x1B\\");
function keyByte(b) {
  return b >= 48 && b <= 57 || b >= 65 && b <= 90 || b >= 97 && b <= 122 || b === 95 || b === 45;
}
function valueByte(b) {
  return b >= 33 && b <= 126 && b !== 59;
}
function leadsWithParameter(bytes, at) {
  let i = at;
  while (i < bytes.length && keyByte(bytes[i] ?? 0))
    i++;
  if (i === at || bytes[i] !== 61)
    return false;
  i++;
  while (i < bytes.length && valueByte(bytes[i] ?? 0))
    i++;
  return bytes[i] === 59;
}
function chunkEnd(body, start, limit) {
  const target = start + Math.max(1, limit);
  if (target >= body.length)
    return body.length;
  const safe = (at) => ((body[at] ?? 0) & 192) !== 128 && !leadsWithParameter(body, at);
  for (let at = target; at > start; at--)
    if (safe(at))
      return at;
  for (let at = target + 1; at < body.length; at++)
    if (safe(at))
      return at;
  return body.length;
}
function chunks(body, limit) {
  const out = [];
  let start = 0;
  while (start < body.length) {
    const end = chunkEnd(body, start, limit);
    out.push(body.subarray(start, end));
    start = end;
  }
  return out;
}
function concatBytes(parts) {
  let size = 0;
  for (const part of parts)
    size += part.length;
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
function apc(verb, params, body) {
  let head = `${verb};`;
  for (const [key2, value] of params)
    head += `${key2}=${value};`;
  return concatBytes([APC_START, encoder.encode(head), body, ST]);
}
function encodeMessage(verb, body, options = {}) {
  const bytes = typeof body === "string" ? encoder.encode(body) : body;
  const params = options.params ?? [];
  const limit = options.limit ?? DEFAULT_APC;
  if (bytes.length <= limit)
    return apc(verb, params, bytes);
  const id = options.chunk ? options.chunk() : "0";
  const pieces = chunks(bytes, limit);
  const out = [];
  pieces.forEach((piece, i) => {
    const last = i === pieces.length - 1;
    const head = i === 0 ? [...params, ["c", id]] : [["c", id]];
    if (!last)
      head.push(["m", "1"]);
    out.push(apc(verb, head, piece));
  });
  return concatBytes(out);
}
function encodeJson(message, options = {}) {
  return encodeMessage(message.verb, JSON.stringify(message.body), options);
}
function blobId(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
function encodeBlob(bytes, mime, options = {}) {
  if (bytes.length > MAX_BLOB) {
    throw new RangeError(`a blob is at most ${MAX_BLOB} bytes, got ${bytes.length}`);
  }
  const id = blobId(bytes);
  const params = mime === void 0 ? [] : [["mime", mime]];
  const body = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString("base64");
  return { id, params, body, bytes: encodeMessage("b", body, { ...options, params }) };
}
function isJsonObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function str(raw, key2) {
  const v = raw[key2];
  return typeof v === "string" ? v : void 0;
}
function num(raw, key2) {
  const v = raw[key2];
  return typeof v === "number" ? v : void 0;
}
function bool(raw, key2) {
  const v = raw[key2];
  return typeof v === "boolean" ? v : void 0;
}
function strings(raw, key2) {
  const v = raw[key2];
  if (!Array.isArray(v))
    return void 0;
  const out = [];
  for (const item of v)
    if (typeof item === "string")
      out.push(item);
  return out;
}
function cell(raw) {
  const v = raw["cell"];
  if (!isJsonObject(v))
    return void 0;
  const w = num(v, "w");
  const h = num(v, "h");
  return w !== void 0 && h !== void 0 ? { w, h } : void 0;
}
function formValues(raw) {
  const v = raw["values"];
  if (!isJsonObject(v))
    return void 0;
  const out = {};
  for (const key2 in v) {
    const value = v[key2];
    if (value === void 0)
      continue;
    if (typeof value === "string" || typeof value === "boolean" || value === null) {
      out[key2] = value;
    } else if (Array.isArray(value)) {
      out[key2] = value.filter((x) => typeof x === "string");
    }
  }
  return out;
}
function mods(raw) {
  const list2 = strings(raw, "mods");
  if (!list2)
    return void 0;
  return list2.filter((m) => m === "shift" || m === "ctrl" || m === "alt" || m === "meta");
}
function defined(target, fields) {
  for (const key2 in fields) {
    const value = fields[key2];
    if (value !== void 0)
      Reflect.set(target, key2, value);
  }
  return target;
}
function decodeEvent(raw) {
  const ev = str(raw, "ev");
  const sf = str(raw, "sf");
  const id = str(raw, "id");
  const unknown = () => defined({ ev: "unknown", raw }, { sf });
  switch (ev) {
    case "ack": {
      const s = num(raw, "s");
      return sf !== void 0 && s !== void 0 ? { ev, sf, s, raw } : unknown();
    }
    case "resize": {
      const cols = num(raw, "cols");
      if (cols === void 0)
        return unknown();
      return defined({ ev, cols, raw }, { sf, cell: cell(raw), visible: bool(raw, "visible") });
    }
    case "theme": {
      const dark = bool(raw, "dark");
      return dark !== void 0 ? { ev, dark, raw } : unknown();
    }
    case "motion": {
      const reduce = bool(raw, "reduce");
      return reduce !== void 0 ? { ev, reduce, raw } : unknown();
    }
    case "features": {
      const features = strings(raw, "features");
      return features !== void 0 ? { ev, features, raw } : unknown();
    }
    case "visible": {
      const visible = bool(raw, "visible");
      return visible !== void 0 ? defined({ ev, visible, raw }, { sf }) : unknown();
    }
    case "checkout": {
      const shown = bool(raw, "shown");
      return shown !== void 0 ? defined({ ev, shown, raw }, { sf }) : unknown();
    }
    case "toggle": {
      const collapsed = bool(raw, "collapsed");
      const open = bool(raw, "open");
      if (sf === void 0 || id === void 0)
        return unknown();
      if (collapsed === void 0 && open === void 0)
        return unknown();
      return defined({ ev, sf, id, raw }, { collapsed, open, item: str(raw, "item"), key: str(raw, "key") });
    }
    case "select":
    case "activate": {
      const index = num(raw, "item");
      const item = index === void 0 ? str(raw, "item") ?? id : String(index);
      if (sf === void 0 || id === void 0 || item === void 0)
        return unknown();
      return defined({ ev, sf, id, item, raw }, { values: formValues(raw) });
    }
    case "range": {
      const from = num(raw, "from");
      const to = num(raw, "to");
      if (sf === void 0 || id === void 0 || from === void 0 || to === void 0) {
        return unknown();
      }
      return { ev, sf, id, from, to, raw };
    }
    case "action": {
      const act = str(raw, "act");
      if (sf === void 0 || id === void 0 || act === void 0)
        return unknown();
      return defined({ ev, sf, id, act, raw }, {
        item: str(raw, "item"),
        value: raw["value"],
        checked: bool(raw, "checked"),
        mods: mods(raw),
        values: formValues(raw)
      });
    }
    case "change": {
      if (sf === void 0 || id === void 0)
        return unknown();
      return defined({ ev, sf, id, raw }, {
        value: raw["value"],
        text: str(raw, "text"),
        checked: bool(raw, "checked"),
        name: str(raw, "name"),
        item: str(raw, "item"),
        on: bool(raw, "on"),
        values: formValues(raw)
      });
    }
    case "input": {
      if (sf === void 0 || id === void 0)
        return unknown();
      return defined({ ev, sf, id, raw }, { value: raw["value"] });
    }
    case "comment": {
      const note = str(raw, "note");
      if (sf === void 0 || id === void 0 || note === void 0)
        return unknown();
      return defined({ ev, sf, id, note, raw }, { comment: str(raw, "comment"), quote: str(raw, "quote"), at: num(raw, "at") });
    }
    case "uncomment": {
      const comment = str(raw, "comment");
      return sf !== void 0 && id !== void 0 && comment !== void 0 ? { ev, sf, id, comment, raw } : unknown();
    }
    case "editing": {
      const on = bool(raw, "on");
      return sf !== void 0 && id !== void 0 && on !== void 0 ? { ev, sf, id, on, raw } : unknown();
    }
    case "focus":
    case "undo":
      return sf !== void 0 && id !== void 0 ? { ev, sf, id, raw } : unknown();
    case "edit": {
      const from = num(raw, "from");
      const to = num(raw, "to");
      const text = str(raw, "text");
      const cursor = num(raw, "cursor");
      const len = num(raw, "len");
      if (sf === void 0 || id === void 0 || from === void 0 || to === void 0 || text === void 0 || cursor === void 0 || len === void 0) {
        return unknown();
      }
      return { ev, sf, id, from, to, text, cursor, len, raw };
    }
    case "send": {
      const text = str(raw, "text");
      return sf !== void 0 && id !== void 0 && text !== void 0 ? { ev, sf, id, text, raw } : unknown();
    }
    case "error":
      return defined({ ev, msg: str(raw, "msg") ?? "", raw }, { sf, s: num(raw, "s"), op: num(raw, "op"), sheet: str(raw, "sheet"), id });
    case "gone":
      return defined({ ev, ids: strings(raw, "ids") ?? [], raw }, { sf });
    default:
      return unknown();
  }
}
function decodeReply(raw) {
  switch (str(raw, "r")) {
    case "hello":
      return {
        r: "hello",
        v: num(raw, "v") ?? PROTOCOL_VERSION,
        term: str(raw, "term") ?? "",
        ver: str(raw, "ver") ?? "",
        kinds: strings(raw, "kinds") ?? [...KINDS],
        features: strings(raw, "features") ?? [],
        apc: num(raw, "apc") ?? DEFAULT_APC,
        credits: num(raw, "credits") ?? DEFAULT_CREDITS,
        cols: num(raw, "cols") ?? 80,
        cell: cell(raw) ?? { w: 8, h: 16 },
        dark: bool(raw, "dark") ?? true,
        reduceMotion: bool(raw, "reduceMotion") ?? false,
        hour12: bool(raw, "hour12") ?? false,
        raw
      };
    case "blobs":
      return { r: "blobs", have: strings(raw, "have") ?? [], raw };
    default:
      return { r: "unknown", raw };
  }
}
var decoder = new TextDecoder();
function splitMessage(inner) {
  const semi = inner.indexOf(59);
  if (semi < 0) {
    return inner.length > 0 ? { verb: decoder.decode(inner), params: [], body: new Uint8Array() } : null;
  }
  if (semi === 0)
    return null;
  const verb = decoder.decode(inner.subarray(0, semi));
  const params = [];
  let pos = semi + 1;
  for (; ; ) {
    const len = inner.subarray(pos).indexOf(59);
    if (len < 0)
      break;
    const segment = inner.subarray(pos, pos + len);
    const eq = segment.indexOf(61);
    if (eq <= 0)
      break;
    const key2 = segment.subarray(0, eq);
    const value = segment.subarray(eq + 1);
    if (!key2.every(keyByte) || !value.every(valueByte))
      break;
    params.push([decoder.decode(key2), decoder.decode(value)]);
    pos += len + 1;
  }
  return { verb, params, body: inner.subarray(pos) };
}

// node_modules/@stencil-hq/tern/dist/input.js
var MAX_INPUT_MESSAGE = 32 * 1024 * 1024;
var ESC = 27;
var BEL = 7;
var APC_TSP = [116, 115, 112, 59];
var OSC_TSP = [56, 55, 55, 59, 116, 115, 112, 59];
var PASTE_START = [ESC, 91, 50, 48, 48, 126];
var PASTE_END = [ESC, 91, 50, 48, 49, 126];
var EMPTY = new Uint8Array();
var decoder2 = new TextDecoder();
function indexOfSeq(bytes, needle, from) {
  const first = needle[0];
  for (let i = bytes.indexOf(first ?? 0, from); i >= 0; i = bytes.indexOf(first ?? 0, i + 1)) {
    if (i + needle.length > bytes.length)
      return -1;
    let match = true;
    for (let k = 1; k < needle.length; k++) {
      if (bytes[i + k] !== needle[k]) {
        match = false;
        break;
      }
    }
    if (match)
      return i;
  }
  return -1;
}
function partialSuffix(bytes, needle, from) {
  const max = Math.min(needle.length - 1, bytes.length - from);
  for (let len = max; len > 0; len--) {
    let match = true;
    for (let k = 0; k < len; k++) {
      if (bytes[bytes.length - len + k] !== needle[k]) {
        match = false;
        break;
      }
    }
    if (match)
      return len;
  }
  return 0;
}
function matchPrefix(bytes, at, prefix) {
  for (let k = 0; k < prefix.length; k++) {
    const b = bytes[at + k];
    if (b === void 0)
      return "need";
    if (b !== prefix[k])
      return -1;
  }
  return at + prefix.length;
}
function escapeAt(bytes, i) {
  const next = bytes[i + 1];
  if (next === void 0)
    return { kind: "need" };
  if (next === 95 || next === 93) {
    const end2 = matchPrefix(bytes, i + 2, next === 95 ? APC_TSP : OSC_TSP);
    if (end2 === "need")
      return { kind: "need" };
    return end2 < 0 ? { kind: "pass", end: i + 2 } : { kind: "tsp", start: end2 };
  }
  if (next !== 91)
    return { kind: "pass", end: i + 1 };
  let j = i + 2;
  while (j < bytes.length && (bytes[j] ?? 0) >= 48 && (bytes[j] ?? 0) <= 63)
    j++;
  while (j < bytes.length && (bytes[j] ?? 0) >= 32 && (bytes[j] ?? 0) <= 47)
    j++;
  const final = bytes[j];
  if (final === void 0)
    return j - i > 64 ? { kind: "pass", end: j } : { kind: "need" };
  if (final < 64 || final > 126)
    return { kind: "pass", end: j };
  const end = j + 1;
  if (final === 99 && bytes[i + 2] === 63) {
    let da1 = true;
    for (let k = i + 3; k < j; k++) {
      const b = bytes[k] ?? 0;
      if (!(b >= 48 && b <= 57 || b === 59))
        da1 = false;
    }
    if (da1)
      return { kind: "da1", end };
  }
  if (matchPrefix(bytes, i, PASTE_START) === end)
    return { kind: "paste", end };
  return { kind: "pass", end };
}
var InputParser = class {
  /** Bytes held until more input decides them. */
  #held = EMPTY;
  /** A TSP message being collected, and whether it came as OSC 877. */
  #message = null;
  /** Inside a bracketed paste: bytes pass through until its end. */
  #paste = false;
  /** Whether bytes are held back (a flush would release some, or a message is open). */
  get pending() {
    return this.#held.length > 0 || this.#message !== null;
  }
  /** Parses the next bytes of input. */
  feed(data) {
    const bytes = this.#held.length > 0 ? concatBytes([this.#held, data]) : data;
    this.#held = EMPTY;
    const out = [];
    let keys = 0;
    let i = 0;
    const pass = (end) => {
      if (end > keys)
        out.push({ type: "keys", bytes: bytes.slice(keys, end) });
    };
    while (i < bytes.length) {
      if (this.#message) {
        const end = this.#collect(bytes, i, out);
        i = end;
        keys = end;
        continue;
      }
      if (this.#paste) {
        const at = indexOfSeq(bytes, PASTE_END, i);
        if (at >= 0) {
          i = at + PASTE_END.length;
          this.#paste = false;
          continue;
        }
        const hold = partialSuffix(bytes, PASTE_END, i);
        pass(bytes.length - hold);
        this.#held = bytes.slice(bytes.length - hold);
        return out;
      }
      const esc = bytes.indexOf(ESC, i);
      if (esc < 0)
        break;
      const found = escapeAt(bytes, esc);
      switch (found.kind) {
        case "need":
          pass(esc);
          this.#held = bytes.slice(esc);
          return out;
        case "pass":
          i = found.end;
          break;
        case "paste":
          i = found.end;
          this.#paste = true;
          break;
        case "da1":
          pass(esc);
          out.push({ type: "da1" });
          i = found.end;
          keys = i;
          break;
        case "tsp":
          pass(esc);
          this.#message = { parts: [], size: 0, esc: false };
          i = found.start;
          keys = i;
          break;
      }
    }
    pass(bytes.length);
    return out;
  }
  /** Releases held undecided bytes as keys; a TSP message already recognized stays. */
  flush() {
    if (this.#paste || this.#held.length === 0)
      return [];
    const bytes = this.#held;
    this.#held = EMPTY;
    return [{ type: "keys", bytes }];
  }
  /** Collects message bytes from `i`; returns where scanning resumes. */
  #collect(bytes, i, out) {
    const msg = this.#message;
    if (!msg)
      return i;
    if (msg.esc) {
      msg.esc = false;
      if (bytes[i] === 92) {
        this.#finish(out);
        return i + 1;
      }
      this.#message = null;
      return i;
    }
    for (let j = i; j < bytes.length; j++) {
      const b = bytes[j];
      if (b !== BEL && b !== ESC)
        continue;
      this.#append(bytes.subarray(i, j));
      if (b === BEL) {
        this.#finish(out);
        return j + 1;
      }
      const after = bytes[j + 1];
      if (after === void 0) {
        msg.esc = true;
        return j + 1;
      }
      if (after === 92) {
        this.#finish(out);
        return j + 2;
      }
      this.#message = null;
      return j;
    }
    this.#append(bytes.subarray(i));
    return bytes.length;
  }
  /** Adds body bytes to the open message, dropping it past the limit. */
  #append(part) {
    const msg = this.#message;
    if (!msg || part.length === 0)
      return;
    msg.size += part.length;
    if (msg.size > MAX_INPUT_MESSAGE) {
      msg.parts = [];
      return;
    }
    msg.parts.push(part.slice());
  }
  /** Ends the open message and delivers it when it is an `r` or `e` with a JSON object. */
  #finish(out) {
    const msg = this.#message;
    this.#message = null;
    if (!msg || msg.size > MAX_INPUT_MESSAGE)
      return;
    const split = splitMessage(concatBytes(msg.parts));
    if (!split || split.verb !== "r" && split.verb !== "e")
      return;
    let body;
    try {
      body = JSON.parse(decoder2.decode(split.body));
    } catch {
      return;
    }
    if (!isJsonObject(body))
      return;
    out.push(split.verb === "r" ? { type: "reply", reply: decodeReply(body) } : { type: "event", event: decodeEvent(body) });
  }
};

// node_modules/@stencil-hq/tern/dist/keys.js
var ESC2 = 27;
var PASTE_END2 = [ESC2, 91, 50, 48, 49, 126];
var EMPTY2 = new Uint8Array();
var decoder3 = new TextDecoder();
var NO_MODS = { ctrl: false, alt: false, shift: false, meta: false };
function modsOf(param) {
  const bits = Math.max(0, (param ?? 1) - 1);
  return {
    shift: (bits & 1) !== 0,
    alt: (bits & 2) !== 0,
    ctrl: (bits & 4) !== 0,
    meta: (bits & 8) !== 0
  };
}
function key(name, mods2, text) {
  return text === void 0 ? { name, ...mods2 } : { name, text, ...mods2 };
}
var LETTER_KEYS = {
  A: "up",
  B: "down",
  C: "right",
  D: "left",
  H: "home",
  F: "end",
  E: "begin",
  P: "f1",
  Q: "f2",
  R: "f3",
  S: "f4"
};
var TILDE_KEYS = {
  1: "home",
  2: "insert",
  3: "delete",
  4: "end",
  5: "page_up",
  6: "page_down",
  7: "home",
  8: "end",
  11: "f1",
  12: "f2",
  13: "f3",
  14: "f4",
  15: "f5",
  17: "f6",
  18: "f7",
  19: "f8",
  20: "f9",
  21: "f10",
  23: "f11",
  24: "f12",
  25: "f13",
  26: "f14",
  28: "f15",
  29: "menu",
  31: "f17",
  32: "f18",
  33: "f19",
  34: "f20"
};
var KITTY_KEYS = {
  57358: "caps_lock",
  57359: "scroll_lock",
  57360: "num_lock",
  57361: "print_screen",
  57362: "pause",
  57363: "menu",
  57414: "enter",
  57417: "left",
  57418: "right",
  57419: "up",
  57420: "down",
  57421: "page_up",
  57422: "page_down",
  57423: "home",
  57424: "end",
  57425: "insert",
  57426: "delete",
  57427: "begin"
};
var KEYPAD_CHARS = {
  57409: ".",
  57410: "/",
  57411: "*",
  57412: "-",
  57413: "+",
  57415: "=",
  57416: ","
};
function codeKey(code, mods2, functional = true) {
  if (!Number.isInteger(code) || code < 0 || code > 1114111 || code >= 55296 && code <= 57343)
    return null;
  const typing = !mods2.ctrl && !mods2.alt && !mods2.meta;
  switch (code) {
    case 13:
      return key("enter", mods2);
    case 9:
      return key("tab", mods2);
    case 8:
    case 127:
      return key("backspace", mods2);
    case 27:
      return key("escape", mods2);
    case 32:
      return key("space", mods2, typing ? " " : void 0);
  }
  if (functional) {
    const named = KITTY_KEYS[code];
    if (named !== void 0)
      return key(named, mods2);
    if (code >= 57376 && code <= 57398)
      return key(`f${code - 57376 + 13}`, mods2);
    if (code >= 57399 && code <= 57408) {
      const digit = String(code - 57399);
      return key(digit, mods2, typing ? digit : void 0);
    }
    const pad = KEYPAD_CHARS[code];
    if (pad !== void 0)
      return key(pad, mods2, typing ? pad : void 0);
    if (code >= 57344 && code <= 63743)
      return null;
  }
  if (code < 32 || code >= 127 && code < 160)
    return null;
  const char = String.fromCodePoint(code);
  const lower = char.toLowerCase();
  const shift = mods2.shift || lower !== char;
  const typed = shift && lower === char ? char.toUpperCase() : char;
  return key(lower, { ...mods2, shift }, typing ? typed : void 0);
}
function controlKey(b, alt) {
  const mods2 = { ...NO_MODS, alt };
  switch (b) {
    case 13:
    case 10:
      return key("enter", mods2);
    case 9:
      return key("tab", mods2);
    case 8:
      return key("backspace", { ...mods2, ctrl: true });
    case 127:
      return key("backspace", mods2);
    case 0:
      return key("space", { ...mods2, ctrl: true });
    case 27:
      return key("escape", mods2);
  }
  if (b >= 1 && b <= 26)
    return key(String.fromCharCode(b + 96), { ...mods2, ctrl: true });
  if (b >= 28 && b <= 31)
    return key("\\]^_".charAt(b - 28), { ...mods2, ctrl: true });
  return null;
}
function utf8Length(b) {
  if (b >= 240 && b <= 247)
    return 4;
  if (b >= 224)
    return 3;
  if (b >= 192)
    return 2;
  return 1;
}
function csiParams(params) {
  if (params === "")
    return [];
  return params.split(";").map((part) => {
    const head = part.split(":")[0] ?? "";
    return head === "" ? void 0 : Number(head);
  });
}
function csiKey(params, final) {
  if (!/^[0-9:;]*$/.test(params))
    return null;
  if (/^[0-9:]*;[0-9]*:3(?:;|$)/.test(params))
    return null;
  const nums = csiParams(params);
  const mods2 = modsOf(nums[1]);
  if (final === "u") {
    const code = nums[0];
    return code === void 0 ? null : codeKey(code, mods2);
  }
  if (final === "~") {
    if (nums[0] === 27 && nums[2] !== void 0)
      return codeKey(nums[2], mods2);
    const name2 = TILDE_KEYS[nums[0] ?? 0];
    return name2 === void 0 ? null : key(name2, mods2);
  }
  if (final === "Z")
    return key("tab", { ...mods2, shift: true });
  const name = LETTER_KEYS[final];
  return name === void 0 ? null : key(name, mods2);
}
var KeyDecoder = class {
  #held = EMPTY2;
  /** The text of a bracketed paste so far, when inside one. */
  #paste = null;
  /** Whether bytes wait for more input or a flush. */
  get pending() {
    return this.#held.length > 0 || this.#paste !== null;
  }
  /** Decodes the next key bytes. */
  feed(data) {
    const bytes = this.#held.length > 0 ? concatBytes([this.#held, data]) : data;
    this.#held = EMPTY2;
    const out = [];
    const end = this.#decode(bytes, out, false);
    this.#held = bytes.slice(end);
    return out;
  }
  /** Decodes what is held as if no more bytes were coming (a lone ESC is Escape). */
  flush() {
    if (this.#paste)
      return [];
    const out = [];
    const bytes = this.#held;
    this.#held = EMPTY2;
    this.#decode(bytes, out, true);
    return out;
  }
  /** Decodes keys from `bytes` into `out`; returns how many bytes it used. */
  #decode(bytes, out, final) {
    let i = 0;
    while (i < bytes.length) {
      if (this.#paste) {
        const at = indexOfSeq(bytes, PASTE_END2, i);
        if (at < 0) {
          const hold = partialSuffix(bytes, PASTE_END2, i);
          this.#paste.push(bytes.slice(i, bytes.length - hold));
          return bytes.length - hold;
        }
        this.#paste.push(bytes.slice(i, at));
        out.push({ ...key("paste", NO_MODS), text: decoder3.decode(concatBytes(this.#paste)) });
        this.#paste = null;
        i = at + PASTE_END2.length;
        continue;
      }
      const used = this.#one(bytes, i, out, final);
      if (used === 0)
        return i;
      i += used;
    }
    return i;
  }
  /** Decodes one key at `i`; returns the bytes it took, 0 when it needs more. */
  #one(bytes, i, out, final) {
    const b = bytes[i] ?? 0;
    if (b !== ESC2)
      return this.#plain(bytes, i, out, false, final);
    const next = bytes[i + 1];
    if (next === void 0) {
      if (!final)
        return 0;
      out.push(key("escape", NO_MODS));
      return 1;
    }
    if (next === 91 || next === 79) {
      return this.#sequence(bytes, i, i, out, false, final);
    }
    if (next === ESC2) {
      const after = bytes[i + 2];
      if (after === void 0 && !final)
        return 0;
      if (after === 91 || after === 79) {
        const used2 = this.#sequence(bytes, i + 1, i, out, true, final);
        return used2;
      }
      out.push(key("escape", { ...NO_MODS, alt: true }));
      return 2;
    }
    if (next === 93 || next === 95) {
      for (let j = i + 2; j < bytes.length; j++) {
        if (bytes[j] === 7)
          return j + 1 - i;
        if (bytes[j] === ESC2 && bytes[j + 1] === 92)
          return j + 2 - i;
      }
      return final ? bytes.length - i : 0;
    }
    const used = this.#plain(bytes, i + 1, out, true, final);
    return used === 0 ? 0 : used + 1;
  }
  /** Decodes a CSI or SS3 sequence whose ESC is at `at` (`start` is where the key began). */
  #sequence(bytes, at, start, out, alt, final) {
    const intro = bytes[at + 1];
    let j = at + 2;
    while (j < bytes.length && (bytes[j] ?? 0) >= 48 && (bytes[j] ?? 0) <= 63)
      j++;
    while (j < bytes.length && (bytes[j] ?? 0) >= 32 && (bytes[j] ?? 0) <= 47)
      j++;
    const f = bytes[j];
    if (f === void 0) {
      if (!final)
        return 0;
      return bytes.length - start;
    }
    if (f < 64 || f > 126)
      return j - start;
    const params = decoder3.decode(bytes.subarray(at + 2, j));
    if (intro === 91 && params === "200" && f === 126) {
      this.#paste = [];
      return j + 1 - start;
    }
    const found = csiKey(params, String.fromCharCode(f));
    if (found && alt) {
      out.push(key(found.name, { ctrl: found.ctrl, alt: true, shift: found.shift, meta: found.meta }));
    } else if (found)
      out.push(found);
    return j + 1 - start;
  }
  /** Decodes one typed character or control byte at `i`. */
  #plain(bytes, i, out, alt, final) {
    const b = bytes[i] ?? 0;
    if (b < 32 || b === 127) {
      const found2 = controlKey(b, alt);
      if (found2)
        out.push(found2);
      return 1;
    }
    const len = utf8Length(b);
    if (i + len > bytes.length)
      return final ? bytes.length - i : 0;
    const char = decoder3.decode(bytes.subarray(i, i + len));
    const code = char.codePointAt(0) ?? 65533;
    const found = codeKey(code, { ...NO_MODS, alt }, false);
    if (found)
      out.push(found);
    return len;
  }
};

// node_modules/@stencil-hq/tern/dist/nodes.js
var Node = class {
  /** The TSP kind. */
  kind;
  /** Props as they go on the wire (handler-derived `actions` included). */
  props;
  /** Children in order. */
  children;
  /** Handlers routed to by the node's id. */
  handlers;
  /**
   * Slot props (`head`, `end`, `foot`) given a node: that node is the child
   * keyed by the slot name, and the prop goes out as the child's id.
   */
  slots;
  constructor(kind, props = {}, children2 = [], handlers, slots2 = []) {
    this.kind = kind;
    this.props = props;
    this.children = children2;
    this.handlers = handlers;
    this.slots = slots2;
  }
  /** The node as JSON without ids (`{k, p?, c?}`). */
  toJSON() {
    const out = { k: this.kind };
    if (Object.keys(this.props).length > 0)
      out.p = this.props;
    if (this.children.length > 0)
      out.c = this.children.map((child) => child.toJSON());
    return out;
  }
};
var FragmentNode = class extends Node {
  /** The children, strings and spans kept for text kinds. */
  parts;
  constructor(parts, props = {}) {
    super("#fragment", props, []);
    this.parts = parts;
  }
};
var Span = class {
  t;
  s;
  fx;
  href;
  cite;
  constructor(t, s, options = {}) {
    this.t = t;
    if (s !== void 0 && s !== "")
      this.s = s;
    if (options.fx !== void 0)
      this.fx = options.fx;
    if (options.href !== void 0)
      this.href = options.href;
    if (options.cite !== void 0)
      this.cite = options.cite;
  }
};
function flatten(input, out = []) {
  if (input === null || input === void 0 || typeof input === "boolean")
    return out;
  if (typeof input === "string")
    out.push(input);
  else if (typeof input === "number")
    out.push(String(input));
  else if (Array.isArray(input))
    for (const item of input)
      flatten(item, out);
  else if (input instanceof FragmentNode)
    for (const part of input.parts)
      out.push(part);
  else if (input instanceof Node || input instanceof Span)
    out.push(input);
  else
    throw new TypeError(`not a node, span or string: ${JSON.stringify(input)}`);
  return out;
}
function toJson(value) {
  switch (typeof value) {
    case "string":
    case "boolean":
      return value;
    case "number":
      return Number.isFinite(value) ? value : null;
    case "object": {
      if (value === null)
        return null;
      if (value instanceof Node)
        throw new TypeError(`a ${value.kind} node can't be a prop value`);
      if (Array.isArray(value))
        return value.map((item) => toJson(item) ?? null);
      const out = {};
      for (const key2 in value) {
        const item = Reflect.get(value, key2);
        const json = toJson(key2 === "hovercard" && item instanceof Node ? item.toJSON() : item);
        if (json !== void 0)
          out[key2] = json;
      }
      return out;
    }
    default:
      return void 0;
  }
}
function isHandler(value) {
  return typeof value === "function";
}
function handlerMap(value) {
  if (typeof value !== "object" || value === null)
    return void 0;
  const out = {};
  for (const name in value) {
    const fn = Reflect.get(value, name);
    if (isHandler(fn))
      out[name] = fn;
  }
  return out;
}
function takeHandler(handlers, key2, value) {
  switch (key2) {
    case "onClick":
      if (isHandler(value))
        handlers.onClick = value;
      return true;
    case "onDblClick":
      if (isHandler(value))
        handlers.onDblClick = value;
      return true;
    case "onMenu": {
      const map = handlerMap(value);
      if (map)
        handlers.onMenu = map;
      return true;
    }
    case "onHold": {
      const map = handlerMap(value);
      if (map)
        handlers.onHold = map;
      return true;
    }
    case "onAction": {
      const map = handlerMap(value);
      if (map)
        handlers.onAction = map;
      return true;
    }
    case "onToggle":
      if (isHandler(value))
        handlers.onToggle = value;
      return true;
    case "onSelect":
      if (isHandler(value))
        handlers.onSelect = value;
      return true;
    case "onActivate":
      if (isHandler(value))
        handlers.onActivate = value;
      return true;
    case "onRange":
      if (isHandler(value))
        handlers.onRange = value;
      return true;
    case "onChange":
      if (isHandler(value))
        handlers.onChange = value;
      return true;
    case "onInput":
      if (isHandler(value))
        handlers.onInput = value;
      return true;
    case "onComment":
      if (isHandler(value))
        handlers.onComment = value;
      return true;
    case "onUncomment":
      if (isHandler(value))
        handlers.onUncomment = value;
      return true;
    case "onEditing":
      if (isHandler(value))
        handlers.onEditing = value;
      return true;
    case "onFocus":
      if (isHandler(value))
        handlers.onFocus = value;
      return true;
    case "onEdit":
      if (isHandler(value))
        handlers.onEdit = value;
      return true;
    case "onUndo":
      if (isHandler(value))
        handlers.onUndo = value;
      return true;
    case "onSend":
      if (isHandler(value))
        handlers.onSend = value;
      return true;
    default:
      return false;
  }
}
function withActions(props, handlers) {
  const current = props["actions"];
  if (Array.isArray(current))
    return;
  const actions = {};
  if (isJsonObject(current)) {
    for (const key2 in current) {
      const value = current[key2];
      if (value !== void 0)
        actions[key2] = value;
    }
  }
  if (handlers.onClick && actions["click"] === void 0)
    actions["click"] = "click";
  if (handlers.onDblClick && actions["dblclick"] === void 0)
    actions["dblclick"] = "dblclick";
  for (const key2 of ["menu", "hold"]) {
    const named = key2 === "menu" ? handlers.onMenu : handlers.onHold;
    if (!named)
      continue;
    const old = actions[key2];
    const list2 = Array.isArray(old) ? [...old] : [];
    for (const name in named) {
      const listed = list2.some((entry) => entry === name || isJsonObject(entry) && entry["id"] === name);
      if (!listed)
        list2.push(name);
    }
    actions[key2] = list2;
  }
  if (Object.keys(actions).length > 0)
    props["actions"] = actions;
}
var SPAN_TEXT = { text: true, shimmer: true, seg: true };
var SLOTS = {
  card: ["head", "end"],
  section: ["head"],
  overlay: ["end", "foot"],
  rule: ["end"],
  message: ["avatar"]
};
var PLAIN_TEXT = {
  md: true,
  code: true,
  ansi: true,
  math: true,
  editor: true,
  input: true,
  doc: true,
  badge: true,
  button: true,
  toast: true
};
function textProps(run) {
  if (run.every((part) => typeof part === "string"))
    return { text: run.join("") };
  return { spans: run.map((part) => typeof part === "string" ? part : toJson(part) ?? null) };
}
function containerChildren(parts) {
  const out = [];
  let run = [];
  const end = () => {
    if (run.length > 0)
      out.push(new Node("text", textProps(run)));
    run = [];
  };
  for (const part of parts) {
    if (part instanceof Node) {
      end();
      out.push(part);
    } else {
      run.push(part);
    }
  }
  end();
  return out;
}
function createNode(kind, input, children2) {
  const props = {};
  const handlers = {};
  const slotted = [];
  let fromProps;
  if (input) {
    for (const key2 in input) {
      const value = Reflect.get(input, key2);
      if (key2 === "children") {
        fromProps = value;
        continue;
      }
      if (takeHandler(handlers, key2, value))
        continue;
      if ((value instanceof Node || value instanceof Span) && SLOTS[kind]?.includes(key2)) {
        if (value instanceof Span) {
          slotted.push(new Node("text", { spans: [toJson(value) ?? null], key: key2 }));
        } else {
          const { kind: k, props: p, children: c, handlers: h, slots: s } = value;
          slotted.push(new Node(k, { ...p, key: key2 }, c, h, s));
        }
        continue;
      }
      const json = toJson(key2 === "hovercard" && value instanceof Node ? value.toJSON() : value);
      if (json !== void 0)
        props[key2] = json;
    }
  }
  const parts = flatten([fromProps, children2]);
  let nodes = [];
  if (SPAN_TEXT[kind] || PLAIN_TEXT[kind]) {
    const run = [];
    for (const part of parts) {
      if (part instanceof Node && kind === "seg")
        nodes.push(part);
      else if (part instanceof Node || part instanceof Span && PLAIN_TEXT[kind]) {
        throw new TypeError(`${kind} takes text children, got ${describe(part)}`);
      } else
        run.push(part);
    }
    if (run.length > 0)
      Object.assign(props, textProps(run));
  } else if (kind === "el") {
    let text = "";
    for (const part of parts) {
      if (part instanceof Span)
        throw new TypeError("el takes no spans; use html.span");
      if (typeof part === "string") {
        if (nodes.length === 0)
          text += part;
        else
          nodes.push(new Node("el", { tag: "span", text: part }));
      } else {
        nodes.push(part);
      }
    }
    if (text !== "")
      props["text"] = text;
  } else {
    nodes = containerChildren(parts);
  }
  const any = Object.keys(handlers).length > 0;
  if (any)
    withActions(props, handlers);
  if (handlers.onInput && props["input"] === void 0)
    props["input"] = true;
  const slots2 = slotted.map((child) => String(child.props["key"]));
  return new Node(kind, props, [...nodes, ...slotted], any ? handlers : void 0, slots2);
}
function describe(part) {
  if (part instanceof Node)
    return `a ${part.kind} node`;
  if (part instanceof Span)
    return "a span";
  return JSON.stringify(part);
}
function node(kind, props, children2) {
  return createNode(kind, props ?? null, children2);
}

// node_modules/@stencil-hq/tern/dist/reconcile.js
var REGIONS = ["main", "dock", "layer"];
var ViewError = class extends Error {
  name = "ViewError";
};
var Tree = class _Tree {
  id;
  node;
  children;
  /** The props as sent: slot props (`head`, `end`, `foot`) given a node set to its id. */
  props;
  constructor(id, node2) {
    this.id = id;
    this.node = node2;
    if (node2.slots.length === 0)
      this.props = node2.props;
    else {
      const props = { ...node2.props };
      for (const slot of node2.slots)
        props[slot] = `${id}.${slot}`;
      this.props = props;
    }
    const seen = /* @__PURE__ */ new Set();
    const children2 = [];
    node2.children.forEach((child, i) => {
      const key2 = child.props["key"];
      const name = typeof key2 === "string" ? key2 : typeof key2 === "number" ? String(key2) : String(i);
      const childId = `${id}.${name}`;
      if (seen.has(childId))
        throw new ViewError(`${id}: duplicate child key ${JSON.stringify(name)}`);
      seen.add(childId);
      children2.push(new _Tree(childId, child));
    });
    this.children = children2;
  }
  /** The kind. */
  get kind() {
    return this.node.kind;
  }
  /** The node as a wire subtree with every id. */
  wire() {
    const out = {
      id: this.id,
      k: this.kind
    };
    if (Object.keys(this.props).length > 0)
      out.p = this.props;
    if (this.children.length > 0)
      out.c = this.children.map((child) => child.wire());
    return out;
  }
};
function column(children2) {
  const nodes = [];
  for (const part of flatten(children2)) {
    if (!(part instanceof Node)) {
      throw new ViewError("a region lists nodes; wrap text in a text node");
    }
    nodes.push(part);
  }
  return new Node("col", {}, nodes);
}
function regionRoot(region) {
  if (region === null || region === void 0 || typeof region === "boolean")
    return void 0;
  if (region instanceof Node && !(region instanceof FragmentNode))
    return region;
  return column([region]);
}
function isViewInput(view) {
  return typeof view === "object" && view !== null && !Array.isArray(view) && !(view instanceof Node) && !(view instanceof Span);
}
function jsonEqual(a, b) {
  if (a === b)
    return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null)
    return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    for (let i = 0; i < a.length; i++)
      if (!jsonEqual(a[i], b[i]))
        return false;
    return true;
  }
  const ak = Object.keys(a);
  if (ak.length !== Object.keys(b).length)
    return false;
  for (const key2 of ak) {
    if (!(key2 in b) || !jsonEqual(Reflect.get(a, key2), Reflect.get(b, key2)))
      return false;
  }
  return true;
}
var View = class _View {
  /** `main`, `dock`, `layer`. */
  regions;
  #index;
  constructor(regions = [void 0, void 0, void 0]) {
    this.regions = regions;
  }
  /** The view of what `render` takes; throws a `ViewError` when two siblings share an id. */
  static from(view) {
    if (view === null)
      return new _View();
    const input = isViewInput(view) ? view : { main: column([view]) };
    return new _View(REGIONS.map((name) => {
      const root = regionRoot(input[name]);
      return root ? new Tree(name, root) : void 0;
    }));
  }
  /** The node with id `id`, if the view has it. */
  find(id) {
    if (!this.#index) {
      const index = /* @__PURE__ */ new Map();
      const visit = (tree) => {
        index.set(tree.id, tree);
        for (const child of tree.children)
          visit(child);
      };
      for (const region of this.regions)
        if (region)
          visit(region);
      this.#index = index;
    }
    return this.#index.get(id);
  }
  /** The ops turning this view into `next` in surface `surface`. */
  ops(next, surface) {
    const ops = [];
    REGIONS.forEach((_, i) => {
      const old = this.regions[i];
      const now = next.regions[i];
      if (old && !now)
        ops.push(["del", old.id]);
      else if (!old && now)
        ops.push(["add", now.id, surface, null, now.wire()]);
      else if (old && now && old.kind !== now.kind) {
        ops.push(["del", old.id]);
        ops.push(["add", now.id, surface, null, now.wire()]);
      } else if (old && now)
        diff(old, now, ops);
    });
    return ops;
  }
};
function diff(old, now, ops) {
  const text = isTextKind(now.kind);
  const set = {};
  let changed = false;
  for (const key2 in now.props) {
    if (text && key2 === "text")
      continue;
    const value = now.props[key2];
    if (value === void 0 || jsonEqual(old.props[key2], value))
      continue;
    set[key2] = value;
    changed = true;
  }
  for (const key2 in old.props) {
    if (!(text && key2 === "text") && !(key2 in now.props)) {
      set[key2] = null;
      changed = true;
    }
  }
  if (changed)
    ops.push(["set", now.id, set]);
  if (text) {
    const before = old.props["text"];
    const after = now.props["text"];
    if (!jsonEqual(before, after)) {
      if (typeof after === "string") {
        if (typeof before === "string" && before !== "" && after.startsWith(before)) {
          ops.push(["text", now.id, "append", after.slice(before.length)]);
        } else {
          ops.push(["text", now.id, "replace", after]);
        }
      } else {
        ops.push(["set", now.id, { text: null }]);
      }
    }
  }
  children(old, now, ops);
}
function rising(seq) {
  const tails = [];
  const prev = new Array(seq.length);
  seq.forEach((v, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if ((seq[tails[mid] ?? 0] ?? 0) < v)
        lo = mid + 1;
      else
        hi = mid;
    }
    prev[i] = lo > 0 ? tails[lo - 1] : void 0;
    tails[lo] = i;
  });
  const out = [];
  let cur = tails[tails.length - 1];
  while (cur !== void 0) {
    out.push(cur);
    cur = prev[cur];
  }
  return out.reverse();
}
function children(old, now, ops) {
  const before = /* @__PURE__ */ new Map();
  old.children.forEach((tree, at) => before.set(tree.id, { at, tree }));
  const kept = new Set(now.children.map((child) => child.id));
  for (const child of old.children)
    if (!kept.has(child.id))
      ops.push(["del", child.id]);
  const same = [];
  now.children.forEach((child, at) => {
    const o = before.get(child.id);
    if (o && o.tree.kind === child.kind)
      same.push({ at, was: o.at });
  });
  const stay = new Set(rising(same.map((s) => s.was)).map((k) => same[k]?.at));
  let next = null;
  for (let at = now.children.length - 1; at >= 0; at--) {
    const child = now.children[at];
    if (!child)
      continue;
    const o = before.get(child.id);
    if (!o) {
      ops.push(["add", child.id, now.id, next, child.wire()]);
    } else if (o.tree.kind !== child.kind) {
      ops.push(["del", child.id]);
      ops.push(["add", child.id, now.id, next, child.wire()]);
    } else {
      if (!stay.has(at))
        ops.push(["move", child.id, now.id, next]);
      diff(o.tree, child, ops);
    }
    next = child.id;
  }
}

// node_modules/@stencil-hq/tern/dist/surface.js
var Surface = class {
  /** The surface id (`sf` on frames and events). */
  id;
  mode;
  /** Whether Tern sends acks and events for it. */
  listen;
  #link;
  /** The last frame number sent. */
  #seq = 0;
  /** The highest frame number acked. */
  #acked = 0;
  /** The view last sent. */
  #sent = new View();
  /** A view rendered while blocked. */
  #pending;
  /** The view last rendered: events route to its nodes. */
  #latest = new View();
  /** View and raw ops waiting for credit. */
  #queue = [];
  #closed = false;
  #resetMain = false;
  forwardActions;
  constructor(link, id, options, previous) {
    this.#link = link;
    this.id = id;
    this.mode = options.mode ?? "inline";
    this.listen = options.listen ?? true;
    this.forwardActions = options.forwardActions ?? [];
    if (options.adopt) {
      if (previous) {
        this.#sent = previous.#sent;
        this.#latest = this.#sent;
        this.#seq = previous.#seq;
        this.#acked = this.#seq;
      } else
        this.#resetMain = true;
    }
  }
  /** Whether the surface is closed (by `close`, or a `gone` from Tern). */
  get closed() {
    return this.#closed;
  }
  /** Whether frames wait for an ack. */
  get blocked() {
    return this.listen && this.#seq - this.#acked >= this.#link.credits();
  }
  /** The last frame number sent. */
  get seq() {
    return this.#seq;
  }
  /** Shows `view`: a view by region, or nodes for `main`. Throws a `ViewError` for a bad view. */
  render(view) {
    if (this.#closed)
      return;
    const next = View.from(view);
    this.#latest = next;
    this.#pending = next;
    this.#pump();
  }
  /** Installs (or with `null` removes) stylesheet `name`. */
  stylesheet(name, css) {
    if (this.#closed)
      return;
    this.#link.send({
      verb: "s",
      body: css === null || css === "" ? { sf: this.id, name } : { sf: this.id, name, css }
    });
  }
  /** Gives the caret to an `editor` or `input`, or to none. */
  focus(id) {
    this.#queue = this.#queue.filter((op) => op[0] !== "focus");
    this.send([["focus", id]]);
  }
  /** Scrolls a node into view. */
  reveal(id, at = "nearest") {
    this.send([["reveal", id, at]]);
  }
  /** Scrolls the scroll container at or above a node. */
  scroll(id, to) {
    this.send([["scroll", id, to]]);
  }
  /** Hints that a subtree is unlikely to change soon. */
  settle(id) {
    this.send([["settle", id]]);
  }
  /** Hands the pane back to the grid. */
  suspend() {
    this.send([["suspend"]]);
  }
  /** Takes the pane again after `suspend`. */
  resume() {
    this.send([["resume"]]);
  }
  /** Queues raw ops for the next frame (after the view's difference). */
  send(ops) {
    if (this.#closed)
      return;
    this.#queue.push(...ops);
    this.#pump();
  }
  /**
   * Closes the surface: what is still pending goes as a last frame (credit
   * or not, so the kept surface shows the final view), then `x`.
   */
  close(options = {}) {
    if (this.#closed)
      return Promise.resolve();
    let failure;
    try {
      this.#flush();
    } catch (error) {
      failure = { error };
    }
    try {
      const keep = options.keep ?? true;
      this.#link.send({ verb: "x", body: { id: this.id, keep } });
      this.#sent = keep ? new View([this.#sent.regions[0], void 0, void 0]) : new View();
      this.#closed = true;
      this.#link.dropped(this);
    } catch (error) {
      failure ??= { error };
    }
    if (failure)
      throw failure.error;
    return Promise.resolve();
  }
  /** Closes with `keep`, for `await using`. */
  [Symbol.asyncDispose]() {
    return this.close();
  }
  /** Takes an `ack` for frame `s`: credit for it and every frame before. */
  acknowledge(s) {
    if (s <= this.#acked)
      return;
    this.#acked = Math.min(s, this.#seq);
    this.#pump();
  }
  /** Tern dropped the surface: it takes no more frames. */
  gone() {
    if (this.#closed)
      return;
    this.#closed = true;
    this.#link.dropped(this);
  }
  /** The handler call of a node in the view last rendered for a user event, if it has one. */
  dispatch(event) {
    if (!("id" in event) || event.id === void 0)
      return void 0;
    const handlers = this.#latest.find(event.id)?.node.handlers;
    if (!handlers)
      return void 0;
    switch (event.ev) {
      case "action": {
        const actions = this.#latest.find(event.id)?.props["actions"];
        const full = typeof event.value === "string" ? `${event.act}=${event.value}` : event.act;
        const named = (gesture) => typeof actions === "object" && actions !== null && !Array.isArray(actions) && Reflect.get(actions, gesture) === full;
        const fn = handlers.onAction?.[full] ?? handlers.onAction?.[event.act] ?? handlers.onMenu?.[full] ?? handlers.onMenu?.[event.act] ?? handlers.onHold?.[full] ?? handlers.onHold?.[event.act] ?? (named("click") ? handlers.onClick : void 0) ?? (named("dblclick") ? handlers.onDblClick : void 0);
        return fn && (() => fn(event));
      }
      case "toggle": {
        const fn = handlers.onToggle;
        return fn && (() => fn(event));
      }
      case "select": {
        const fn = handlers.onSelect;
        return fn && (() => fn(event));
      }
      case "activate": {
        const fn = handlers.onActivate;
        return fn && (() => fn(event));
      }
      case "range": {
        const fn = handlers.onRange;
        return fn && (() => fn(event));
      }
      case "change": {
        const fn = handlers.onChange;
        return fn && (() => fn(event));
      }
      case "input": {
        const fn = handlers.onInput;
        return fn && (() => fn(event));
      }
      case "comment": {
        const fn = handlers.onComment;
        return fn && (() => fn(event));
      }
      case "uncomment": {
        const fn = handlers.onUncomment;
        return fn && (() => fn(event));
      }
      case "editing": {
        const fn = handlers.onEditing;
        return fn && (() => fn(event));
      }
      case "focus": {
        const fn = handlers.onFocus;
        return fn && (() => fn(event));
      }
      case "edit": {
        const fn = handlers.onEdit;
        return fn && (() => fn(event));
      }
      case "undo": {
        const fn = handlers.onUndo;
        return fn && (() => fn(event));
      }
      case "send": {
        const fn = handlers.onSend;
        return fn && (() => fn(event));
      }
      default:
        return void 0;
    }
  }
  /** Sends one frame when credit allows and there is anything to send. */
  #pump() {
    if (this.#closed || this.blocked)
      return;
    this.#flush();
  }
  /** Sends the pending difference and queued ops as one frame, when there are any. */
  #flush() {
    const ops = [];
    const next = this.#pending;
    if (this.#resetMain && (next || this.#queue.length > 0))
      ops.push(["del", "main"]);
    if (next)
      ops.push(...this.#sent.ops(next, this.id));
    ops.push(...this.#queue);
    if (ops.length > 0) {
      const seq = this.#seq + 1;
      this.#link.send({ verb: "f", body: { sf: this.id, s: seq, ops } });
      this.#seq = seq;
      this.#resetMain = false;
    }
    this.#queue = [];
    if (next) {
      this.#sent = next;
      this.#pending = void 0;
    }
  }
};

// node_modules/@stencil-hq/tern/dist/session.js
import { execFile } from "node:child_process";
import { appendFileSync } from "node:fs";
import { basename, extname } from "node:path";
var encoder2 = new TextEncoder();
var DA1_QUERY = "\x1B[c";
var PASTE_ON = "\x1B[?2004h";
var PASTE_OFF = "\x1B[?2004l";
var KITTY_PUSH = "\x1B[>1u";
var KITTY_POP = "\x1B[<u";
var FLUSH_MS = 30;
var DRAIN_MS = 50;
var TMUX_TIMEOUT_MS = 500;
var ownedInputs = /* @__PURE__ */ new WeakSet();
var Session = class {
  #input;
  #output;
  #options;
  #parser = new InputParser();
  #keys = new KeyDecoder();
  #caps;
  #wasRaw = false;
  #ownsInput = false;
  #modesArmed = false;
  #attached = false;
  #handshake;
  #flushTimer;
  #surfaces = /* @__PURE__ */ new Map();
  #retired = /* @__PURE__ */ new Map();
  #surfaceCount = 0;
  #chunkCount = 0;
  #blobsSent = /* @__PURE__ */ new Set();
  #blobWaiters = [];
  #queue = [];
  #waiters = [];
  #failure;
  #chain = Promise.resolve();
  #draining = false;
  #closed = false;
  #closing;
  #record;
  #tmuxPane;
  #titlesOff = false;
  #hooks;
  #listener = (chunk) => this.#onData(chunk);
  /**
   * Use `connect`, which detects Tern and shakes hands first. In the tmux
   * pane `tmuxPane` (`TMUX_PANE`), `hello` goes out without DA1 and the
   * pane's `allow-set-title` is off until the session closes.
   */
  constructor(input, output, options, tmuxPane) {
    this.#input = input;
    this.#output = output;
    this.#options = options;
    this.#tmuxPane = tmuxPane;
    const record = options.record ?? (options.env ?? process.env)["TERN_TSP_RECORD"];
    this.#record = record === "" ? void 0 : record;
    this.#caps = {
      term: "",
      ver: "",
      kinds: [...KINDS],
      features: [],
      apc: DEFAULT_APC,
      credits: DEFAULT_CREDITS,
      cols: output.columns ?? 80,
      cell: { w: 8, h: 16 },
      dark: true,
      reduceMotion: false,
      hour12: false
    };
  }
  /** What the terminal supports, kept current by `resize`, `theme`, `motion` and `features`. */
  get caps() {
    return this.#caps;
  }
  /** Whether the session is closed. */
  get closed() {
    return this.#closed;
  }
  /** The open surfaces. */
  get surfaces() {
    return [...this.#surfaces.values()];
  }
  /**
   * Switches the tty to raw mode, sends `hello` and a DA1 request (`hello`
   * alone in tmux, where only the reply or the timeout decides), and waits
   * for the reply; restores the tty when there is none.
   */
  async handshake() {
    const options = this.#options;
    if (ownedInputs.has(this.#input))
      throw new Error("the tty already has a session");
    ownedInputs.add(this.#input);
    this.#ownsInput = true;
    this.#wasRaw = this.#input.isRaw === true;
    const { promise, resolve } = Promise.withResolvers();
    let timer;
    this.#handshake = resolve;
    let connected = false;
    try {
      if (options.exitHooks ?? (options.input === void 0 && options.output === void 0))
        this.#installHooks();
      this.#input.setRawMode?.(true);
      this.#attach();
      if (this.#tmuxPane !== void 0) {
        const off = ["set-option", "-p", "-t", this.#tmuxPane, "allow-set-title", "off"];
        this.#titlesOff = await this.#runTmux(off) !== null;
        if (!this.#titlesOff || this.#draining || this.#closed)
          return false;
      }
      const script = process.argv[1] ?? process.argv0;
      const hello = {
        q: "hello",
        v: [PROTOCOL_VERSION],
        app: options.app ?? basename(script, extname(script)),
        ...options.version === void 0 ? {} : { ver: options.version },
        ...options.features === void 0 ? {} : { features: options.features }
      };
      this.#send({ verb: "q", body: hello });
      if (this.#tmuxPane === void 0)
        this.#output.write(DA1_QUERY);
      timer = setTimeout(() => resolve(false), options.timeout ?? 1e3);
      if (!await promise || this.#draining || this.#closed)
        return false;
      this.#modesArmed = true;
      let modes = "";
      if (options.bracketedPaste !== false)
        modes += PASTE_ON;
      if (options.kittyKeyboard !== false)
        modes += KITTY_PUSH;
      if (modes !== "")
        this.#output.write(modes);
      connected = true;
      return true;
    } finally {
      clearTimeout(timer);
      this.#handshake = void 0;
      if (!connected)
        await this.close();
    }
  }
  /** Opens a surface (`o`); ids default to `s1`, `s2`, … */
  open(options = {}) {
    if (this.#closed)
      throw new Error("the session is closed");
    this.#surfaceCount += 1;
    const id = options.id ?? `s${this.#surfaceCount}`;
    const surface = new Surface({
      send: (message) => this.#send(message),
      credits: () => this.#caps.credits,
      dropped: (closed) => {
        if (this.#surfaces.get(closed.id) === closed) {
          this.#surfaces.delete(closed.id);
          this.#retired.set(closed.id, closed);
        }
      }
    }, id, options, options.adopt ? this.#retired.get(id) : void 0);
    this.#send({
      verb: "o",
      body: {
        id,
        mode: surface.mode,
        ...options.title === void 0 ? {} : { title: options.title },
        ...options.role === void 0 ? {} : { role: options.role },
        ...surface.listen ? {} : { listen: false },
        ...options.adopt ? { adopt: true } : {},
        ...options.closable ? { closable: true } : {},
        ...options.chat ? { chat: true } : {},
        ...options.inPlace ? { inline: true } : {},
        ...options.font === void 0 ? {} : { font: options.font }
      }
    });
    this.#surfaces.set(id, surface);
    this.#retired.delete(id);
    return surface;
  }
  /** The open surface with id `id`. */
  surface(id) {
    return this.#surfaces.get(id);
  }
  /** Sends a blob once per session (`b`) and returns its id for `image` nodes. */
  blob(bytes, mime) {
    const id = blobId(bytes);
    if (this.#blobsSent.has(id) || this.#closed)
      return id;
    const encoded = encodeBlob(bytes, mime, {
      limit: this.#caps.apc,
      chunk: () => this.#chunkId()
    });
    const params = {};
    for (const [key2, value] of encoded.params)
      params[key2] = value;
    this.#recordLine("out", "b", params, encoded.body);
    this.#output.write(encoded.bytes);
    this.#blobsSent.add(id);
    return id;
  }
  /** Asks which of these blobs Tern still holds. */
  blobs(ids) {
    if (this.#closed)
      return Promise.resolve([]);
    const { promise, resolve } = Promise.withResolvers();
    this.#blobWaiters.push(resolve);
    try {
      this.#send({ verb: "q", body: { q: "blobs", ids } });
    } catch (error) {
      const index = this.#blobWaiters.indexOf(resolve);
      if (index !== -1)
        this.#blobWaiters.splice(index, 1);
      throw error;
    }
    return promise;
  }
  /** The next key or unhandled event; `null` once the session is closed. */
  next() {
    const input = this.#queue.shift();
    if (input)
      return Promise.resolve(input);
    if (this.#failure) {
      const { error } = this.#failure;
      this.#failure = void 0;
      return Promise.reject(error);
    }
    if (this.#closed || this.#closing)
      return Promise.resolve(null);
    const { promise, resolve, reject } = Promise.withResolvers();
    this.#waiters.push({ resolve, reject });
    return promise;
  }
  /** Keys and unhandled events until the session closes. */
  async *[Symbol.asyncIterator]() {
    for (; ; ) {
      const input = await this.next();
      if (input === null)
        return;
      yield input;
    }
  }
  /**
   * Closes the open surfaces (each with `keep`), undoes the modes, drains
   * input for 50 ms and restores the tty.
   */
  close() {
    this.#closing ??= this.#close();
    return this.#closing;
  }
  /** Closes the session, for `await using`. */
  [Symbol.asyncDispose]() {
    return this.close();
  }
  async #close() {
    if (this.#closed)
      return;
    this.#handshake?.(false);
    this.#draining = true;
    for (const waiter of this.#waiters.splice(0))
      waiter.resolve(null);
    try {
      this.#leave();
    } finally {
      const drained = Promise.withResolvers();
      setTimeout(drained.resolve, DRAIN_MS);
      try {
        await drained.promise;
        await this.#restoreTitles();
      } finally {
        this.#finish();
      }
    }
  }
  /** Runs a tmux command; a rejected runner counts as failed. */
  #runTmux(args) {
    return (this.#options.runTmux ?? runTmux)(args).catch(() => null);
  }
  /** Gives the tmux pane its title updates back, once TSP is over. */
  async #restoreTitles() {
    if (!this.#titlesOff || this.#tmuxPane === void 0)
      return;
    this.#titlesOff = false;
    await this.#runTmux(["set-option", "-pu", "-t", this.#tmuxPane, "allow-set-title"]);
  }
  /** Attempts every close and mode reset, even after an output failure. */
  #leave() {
    let failure;
    const attempt = (fn) => {
      try {
        fn();
      } catch (error) {
        failure ??= { error };
      }
    };
    for (const surface of this.#surfaces.values())
      attempt(() => {
        void surface.close();
      });
    if (this.#modesArmed) {
      if (this.#options.kittyKeyboard !== false)
        attempt(() => {
          this.#output.write(KITTY_POP);
        });
      if (this.#options.bracketedPaste !== false)
        attempt(() => {
          this.#output.write(PASTE_OFF);
        });
      this.#modesArmed = false;
    }
    if (failure)
      throw failure.error;
  }
  /** Stops reading, restores the tty and ends the input loop. */
  #finish() {
    try {
      this.#detach();
    } finally {
      try {
        if (this.#ownsInput)
          this.#input.setRawMode?.(this.#wasRaw);
      } finally {
        if (this.#ownsInput)
          ownedInputs.delete(this.#input);
        this.#ownsInput = false;
        this.#closed = true;
        this.#removeHooks();
        for (const waiter of this.#waiters.splice(0))
          waiter.resolve(null);
        for (const waiter of this.#blobWaiters.splice(0))
          waiter([]);
      }
    }
  }
  #installHooks() {
    const exit = () => {
      if (this.#closed)
        return;
      try {
        this.#leave();
      } finally {
        this.#finish();
      }
    };
    const signal = (name) => {
      const reraise = () => {
        process.kill(process.pid, name);
      };
      void this.close().then(reraise, reraise);
    };
    this.#hooks = { exit, signal };
    process.once("exit", exit);
    process.once("SIGINT", signal);
    process.once("SIGTERM", signal);
    process.once("SIGHUP", signal);
  }
  #removeHooks() {
    const hooks = this.#hooks;
    if (!hooks)
      return;
    this.#hooks = void 0;
    process.off("exit", hooks.exit);
    process.off("SIGINT", hooks.signal);
    process.off("SIGTERM", hooks.signal);
    process.off("SIGHUP", hooks.signal);
  }
  #attach() {
    if (this.#attached)
      return;
    this.#attached = true;
    this.#input.on("data", this.#listener);
    this.#input.resume?.();
  }
  #detach() {
    if (!this.#attached)
      return;
    this.#attached = false;
    clearTimeout(this.#flushTimer);
    this.#input.off("data", this.#listener);
    this.#input.pause?.();
  }
  #chunkId() {
    this.#chunkCount += 1;
    return this.#chunkCount.toString(36);
  }
  /** Writes (and records) one message. */
  #send(message) {
    this.#recordLine("out", message.verb, {}, message.body);
    this.#output.write(encodeJson(message, { limit: this.#caps.apc, chunk: () => this.#chunkId() }));
  }
  /** Appends one JSONL line to the recording, when recording. */
  #recordLine(dir, verb, params, body) {
    const path = this.#record;
    if (path === void 0)
      return;
    try {
      appendFileSync(path, `${JSON.stringify({ t: Date.now(), dir, verb, params, body })}
`);
    } catch {
      this.#record = void 0;
    }
  }
  #onData(chunk) {
    const bytes = typeof chunk === "string" ? encoder2.encode(chunk) : chunk;
    clearTimeout(this.#flushTimer);
    if (this.#draining)
      return;
    this.#items(this.#parser.feed(bytes));
    if (this.#parser.pending || this.#keys.pending) {
      this.#flushTimer = setTimeout(() => this.#flush(), FLUSH_MS);
    }
  }
  /** Releases undecided input after a pause. */
  #flush() {
    if (this.#draining)
      return;
    this.#items(this.#parser.flush());
    for (const key2 of this.#keys.flush())
      this.#deliver({ type: "key", key: key2 });
  }
  #items(items) {
    for (const item of items) {
      switch (item.type) {
        case "keys":
          for (const key2 of this.#keys.feed(item.bytes))
            this.#deliver({ type: "key", key: key2 });
          break;
        case "da1":
          if (this.#tmuxPane !== void 0)
            break;
          this.#handshake?.(false);
          this.#handshake = void 0;
          break;
        case "reply":
          this.#recordLine("in", "r", {}, item.reply.raw);
          if (item.reply.r === "hello")
            this.#hello(item.reply);
          else if (item.reply.r === "blobs")
            this.#blobWaiters.shift()?.([...item.reply.have]);
          break;
        case "event":
          this.#recordLine("in", "e", {}, item.event.raw);
          this.#event(item.event);
          break;
      }
    }
  }
  #hello(reply) {
    this.#caps = {
      term: reply.term,
      ver: reply.ver,
      kinds: reply.kinds,
      features: reply.features,
      apc: reply.apc,
      credits: reply.credits,
      cols: reply.cols,
      cell: reply.cell,
      dark: reply.dark,
      reduceMotion: reply.reduceMotion,
      hour12: reply.hour12
    };
    this.#handshake?.(true);
    this.#handshake = void 0;
  }
  /** Updates state from an event, then routes it to a handler or the program. */
  #event(event) {
    switch (event.ev) {
      case "ack":
        try {
          this.#surfaces.get(event.sf)?.acknowledge(event.s);
        } catch (error) {
          this.#chain = this.#chain.then(() => this.#fail(error));
        }
        return;
      case "resize":
        this.#caps = { ...this.#caps, cols: event.cols, cell: event.cell ?? this.#caps.cell };
        break;
      case "theme":
        this.#caps = { ...this.#caps, dark: event.dark };
        break;
      case "motion":
        this.#caps = { ...this.#caps, reduceMotion: event.reduce };
        break;
      case "features":
        this.#caps = { ...this.#caps, features: event.features };
        break;
      case "gone":
        for (const id of event.ids)
          this.#surfaces.get(id)?.gone();
        break;
      default: {
        const sf = "sf" in event ? event.sf : void 0;
        const surface = sf === void 0 ? void 0 : this.#surfaces.get(sf);
        const dispatch = surface?.dispatch(event);
        if (dispatch) {
          this.#chain = this.#chain.then(dispatch).catch((error) => this.#fail(error));
          if (event.ev !== "action" || !surface?.forwardActions.includes(event.act))
            return;
        }
      }
    }
    this.#deliver({ type: "event", event });
  }
  /** Hands an input to the program, after every handler queued before it. */
  #deliver(input) {
    this.#chain = this.#chain.then(() => {
      const waiter = this.#waiters.shift();
      if (waiter)
        waiter.resolve(input);
      else
        this.#queue.push(input);
    });
  }
  /** A handler threw: the program's next read rejects with the error. */
  #fail(error) {
    const waiter = this.#waiters.shift();
    if (waiter)
      waiter.reject(error);
    else
      this.#failure = { error };
  }
};
function runTmux(args) {
  const { promise, resolve } = Promise.withResolvers();
  execFile("tmux", [...args], { timeout: TMUX_TIMEOUT_MS, encoding: "utf8" }, (error, stdout) => resolve(error ? null : stdout));
  return promise;
}
async function connect(options = {}) {
  const env = options.env ?? process.env;
  if (env["TERN_TSP"] === "0" || env["STY"] || env["ZELLIJ"])
    return null;
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  if (!input.isTTY || !output.isTTY)
    return null;
  const tmuxPane = env["TMUX"] ? env["TMUX_PANE"] : void 0;
  if (env["TMUX"]) {
    if (!tmuxPane)
      return null;
    const run = options.runTmux ?? runTmux;
    const watched = await run(["show-options", "-qv", "@tern-tsp"]).catch(() => null);
    if (!watched?.trim())
      return null;
  }
  const session = new Session(input, output, options, tmuxPane);
  return await session.handshake() ? session : null;
}

// node_modules/@stencil-hq/tern/dist/plain.js
var BLOCK_TAGS = {
  div: true,
  p: true,
  section: true,
  header: true,
  footer: true,
  nav: true,
  aside: true,
  main: true,
  article: true,
  figure: true,
  blockquote: true,
  ul: true,
  ol: true,
  li: true,
  dl: true,
  dt: true,
  dd: true,
  h1: true,
  h2: true,
  h3: true,
  h4: true,
  pre: true,
  hr: true,
  table: true,
  thead: true,
  tbody: true,
  tr: true,
  form: true
};
var INDENT = "  ";
var CHECK_MARKS = {
  done: "x",
  active: ">",
  dropped: "-",
  blocked: "!"
};
var ATTACHED_UNITS = ["%", "\u2030", "\xB0", "\xD7", "x", "\u2032", "\u2033", "'", '"'];
var ESCAPES = (
  // oxlint-disable-next-line no-control-regex
  /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[PX^_][^\x1b]*\x1b\\|[@-Z\\-_])/g
);
function spansText(value) {
  if (typeof value === "string")
    return value;
  if (typeof value === "number")
    return String(value);
  if (!Array.isArray(value))
    return "";
  let out = "";
  for (const part of value) {
    if (typeof part === "string")
      out += part;
    else if (isJsonObject(part) && typeof part["t"] === "string")
      out += part["t"];
  }
  return out;
}
function prop(props, key2) {
  return spansText(props[key2]);
}
function chartValue(value, unit) {
  if (["$", "\u20AC", "\xA3", "\xA5"].includes(unit))
    return `${value < 0 ? "\u2212" : ""}${unit}${Math.abs(value)}`;
  return `${value}${unit === "" || /^[%×°]/.test(unit) ? "" : " "}${unit}`;
}
function numProp(props, key2) {
  const value = props[key2];
  return typeof value === "number" ? value : void 0;
}
function list(props, key2) {
  const value = props[key2];
  return Array.isArray(value) ? value.filter(isJsonObject) : [];
}
function shellLines(p) {
  const presentation = p["presentation"];
  if (!isJsonObject(presentation))
    return [];
  const preferences = presentation["preferences"];
  const view = isJsonObject(preferences) ? preferences["view"] ?? "pseudo" : "pseudo";
  const row = (value) => {
    const failed = /* @__PURE__ */ new Set();
    let command = "";
    const own = typeof value["node"] === "string" ? value["node"] : void 0;
    let gutter = false;
    let marked = false;
    for (const segment of list(value, "segments")) {
      const node2 = typeof segment["executionNode"] === "string" ? segment["executionNode"] : typeof segment["node"] === "string" ? segment["node"] : own;
      if (segment["state"] === "fail" && (node2 === void 0 || !failed.has(node2))) {
        marked = true;
        if (!command && value["state"] === "fail")
          gutter = true;
        else
          command += "\xD7 ";
        if (node2 !== void 0)
          failed.add(node2);
      }
      command += prop(segment, "text");
    }
    if (command.endsWith("\n")) {
      command = command.slice(0, -1);
      if (command.endsWith("\r"))
        command = command.slice(0, -1);
    }
    const prefix = gutter || value["state"] === "fail" && !marked ? "\xD7 " : "";
    const annotations = list(value, "annotations").map((watch) => `  \u2039${prop(watch, "name")} = ${prop(watch, "value")}\u203A`).join("");
    if (view === "raw")
      return prefix + command + annotations;
    const meta = prop(value, "meta");
    return prefix + INDENT.repeat(Math.max(0, numProp(value, "depth") ?? 0)) + command + annotations + (meta ? `  ${meta}` : "");
  };
  const out = list(presentation, "rows").map(row);
  const output = prop(presentation, "output");
  if (output)
    out.push(...output.split("\n"));
  const message = prop(presentation, "message");
  if (message)
    out.push(message);
  return out;
}
function bar(value, width = 20) {
  if (value === void 0)
    return `[${"-".repeat(width)}]`;
  const v = Math.min(1, Math.max(0, value));
  const fill = Math.round(v * width);
  return `[${"#".repeat(fill)}${"-".repeat(width - fill)}] ${Math.round(v * 100)}%`;
}
function duration(ms, format) {
  const total = Math.floor(Math.abs(ms) / 1e3);
  const h = Math.floor(total / 3600);
  const m = Math.floor(total % 3600 / 60);
  const s = total % 60;
  const two = (n) => String(n).padStart(2, "0");
  if (format === "clock")
    return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
  if (h > 0)
    return `${h}h ${two(m)}m`;
  if (m > 0)
    return `${m}m ${two(s)}s`;
  return `${s}s`;
}
function columns(rows, right = []) {
  const widths = [];
  for (const row of rows) {
    row.forEach((cell2, i) => {
      widths[i] = Math.max(widths[i] ?? 0, cell2.length);
    });
  }
  return rows.map((row) => row.map((cell2, i) => {
    const w = widths[i] ?? 0;
    if (right[i])
      return cell2.padStart(w);
    return i === row.length - 1 ? cell2 : cell2.padEnd(w);
  }).join("  ").trimEnd());
}
var SPARKS = "\u2581\u2582\u2583\u2584\u2585\u2586\u2587\u2588";
function sparkline(values, min, max) {
  if (values.length === 0)
    return "";
  const lo = min ?? Math.min(...values);
  const hi = max ?? Math.max(...values);
  const span2 = hi - lo;
  let out = "";
  for (const v of values) {
    const at = span2 > 0 ? Math.round((v - lo) / span2 * (SPARKS.length - 1)) : 0;
    out += SPARKS[Math.min(SPARKS.length - 1, Math.max(0, at))];
  }
  return out;
}
function cellText(value) {
  if (!isJsonObject(value))
    return spansText(value);
  const meter = value["meter"];
  if (isJsonObject(meter)) {
    const v = numProp(meter, "value");
    let sum = 0;
    for (const part of list(meter, "parts"))
      sum += numProp(part, "value") ?? 0;
    return bar(v ?? (meter["parts"] === void 0 ? void 0 : sum), 8);
  }
  const badge = value["badge"];
  if (isJsonObject(badge))
    return prop(badge, "text");
  const button = value["button"];
  if (isJsonObject(button))
    return `[${prop(button, "text")}]`;
  const spark = value["spark"];
  if (isJsonObject(spark)) {
    const raw = spark["values"];
    const values = Array.isArray(raw) ? raw.filter((v) => typeof v === "number") : [];
    return sparkline(values, numProp(spark, "min"), numProp(spark, "max"));
  }
  const text = prop(value, "text");
  return value["dot"] === void 0 ? text : `\u25CF ${text}`;
}
function citedText(value) {
  if (!Array.isArray(value))
    return spansText(value);
  const cites = (part) => {
    if (!isJsonObject(part))
      return [];
    const cite = part["cite"];
    const all = Array.isArray(cite) ? cite : [cite];
    return all.filter(isJsonObject).filter((c) => typeof c["href"] === "string");
  };
  const numbers = /* @__PURE__ */ new Map();
  for (const part of value) {
    for (const c of cites(part)) {
      const n = numProp(c, "n");
      const href = prop(c, "href");
      if (n !== void 0 && n >= 1 && !numbers.has(href))
        numbers.set(href, Math.floor(n));
    }
  }
  const taken = new Set(numbers.values());
  let next = 1;
  let out = "";
  for (const part of value) {
    out += spansText([part]);
    const marks = [];
    for (const c of cites(part)) {
      const href = prop(c, "href");
      let n = numbers.get(href);
      if (n === void 0) {
        while (taken.has(next))
          next++;
        n = next;
        taken.add(n);
        numbers.set(href, n);
      }
      if (!marks.includes(n))
        marks.push(n);
    }
    out += marks.map((n) => `[${n}]`).join("");
  }
  return out;
}
function dateText(value) {
  if (typeof value === "string")
    return value;
  if (!Array.isArray(value))
    return "";
  const [from, to] = value;
  const start = typeof from === "string" ? from : "";
  return typeof to === "string" ? `${start} \u2013 ${to}` : start;
}
function chartValues(entries, log) {
  if (!Array.isArray(entries))
    return [];
  const out = [];
  for (const entry of entries) {
    const value = isJsonObject(entry) ? entry["value"] : entry;
    if (typeof value === "number" && (!log || value > 0))
      out.push(log ? Math.log10(value) : value);
  }
  return out;
}
function slots(tree, names = ["head", "end", "foot"]) {
  const slot = {};
  const body = [];
  for (const child of tree.children) {
    let name;
    for (const key2 of names)
      if (tree.props[key2] === child.id)
        name = key2;
    if (name === void 0)
      body.push(child);
    else
      slot[name] = child;
  }
  return { slot, body };
}
var Plain = class {
  cols;
  constructor(cols) {
    this.cols = cols;
  }
  /** The lines of a list of trees, one after another. */
  all(trees) {
    return trees.flatMap((tree) => this.lines(tree));
  }
  /** One line of a tree, for rows. */
  inline(tree) {
    return this.lines(tree).map((line) => line.trim()).filter((line) => line !== "").join(" ");
  }
  /** A head line over an indented body. */
  headed(head, body) {
    if (head === "")
      return [...body];
    return [head, ...body.map((line) => line === "" ? "" : INDENT + line)];
  }
  lines(tree) {
    const p = tree.props;
    if (p["hidden"] === true)
      return [];
    switch (tree.kind) {
      case "col":
      case "list":
        return this.headed(prop(p, "head"), this.all(tree.children));
      case "overlay":
      case "card":
      case "section": {
        const { slot, body } = slots(tree);
        const status = prop(p, "status");
        const head = [
          slot["head"] ? this.inline(slot["head"]) : prop(p, "head"),
          prop(p, "meta")
        ].filter(Boolean).join("  ");
        const end = slot["end"] ? this.inline(slot["end"]) : "";
        const state = status === "" ? "" : `(${status})`;
        const titled = [[head, state].filter(Boolean).join(" "), end].filter(Boolean).join("  ");
        const foot = slot["foot"] ? this.lines(slot["foot"]) : [];
        return this.headed(titled, [...this.all(body), ...foot]);
      }
      case "row":
        return [
          tree.children.map((child) => this.inline(child)).filter(Boolean).join(" ")
        ];
      case "status":
        return [
          tree.children.map((child) => this.inline(child)).filter(Boolean).join(" | ")
        ];
      case "rule": {
        const label = [prop(p, "label"), prop(p, "time")].filter(Boolean).join(" \xB7 ");
        const width = Math.min(this.cols, 40);
        if (label === "")
          return ["-".repeat(width)];
        const side = Math.max(2, Math.floor((width - label.length - 2) / 2));
        return [`${"-".repeat(side)} ${label} ${"-".repeat(side)}`];
      }
      case "spacer":
        return [""];
      case "text":
      case "shimmer":
      case "seg": {
        const own = p["spans"] === void 0 ? prop(p, "text") : citedText(p["spans"]);
        const kids = tree.children.map((child) => this.inline(child)).filter(Boolean);
        return [[...kids, own].filter(Boolean).join(" ")].flatMap((line) => line.split("\n"));
      }
      case "md":
      case "doc":
      case "code":
      case "math":
        return prop(p, "text").split("\n");
      case "ansi":
        return prop(p, "text").replace(ESCAPES, "").split(/\r?\n/);
      case "rows": {
        const lines = p["lines"];
        return Array.isArray(lines) ? lines.filter((line) => typeof line === "string").map((line) => line.replace(ESCAPES, "")) : [];
      }
      case "diff": {
        const hunks = list(p, "hunks");
        if (hunks.length === 0)
          return prop(p, "text").split("\n");
        return hunks.flatMap((hunk) => {
          const lines = hunk["lines"];
          return Array.isArray(lines) ? lines.filter((line) => typeof line === "string") : [];
        });
      }
      case "editor":
      case "input": {
        const text = prop(p, "text");
        const masked = p["secret"] === true;
        return (prop(p, "prompt") + (masked ? "\u2022".repeat(text.length) : text)).split("\n");
      }
      case "kv": {
        const items = list(p, "items");
        if (p["layout"] === "inline") {
          return [items.map((item) => `${prop(item, "k")}: ${prop(item, "v")}`).join("  ")];
        }
        return columns(items.map((item) => [prop(item, "k"), prop(item, "v")]));
      }
      case "table": {
        const cols = list(p, "cols").filter((col) => typeof col["id"] === "string");
        const right = cols.map((col) => col["align"] === "end");
        const rows = [];
        if (cols.some((col) => prop(col, "head") !== ""))
          rows.push(cols.map((col) => prop(col, "head")));
        for (const row of list(p, "rows")) {
          const cells = isJsonObject(row["cells"]) ? row["cells"] : {};
          rows.push(cols.map((col) => cellText(cells[spansText(col["id"])])));
        }
        const empty = list(p, "rows").length === 0 ? prop(p, "empty") : "";
        return [...columns(rows, right), ...empty === "" ? [] : [empty]];
      }
      case "json":
        return JSON.stringify(p["value"] ?? null, null, 2).split("\n");
      case "tree": {
        const out = [];
        const walk = (items, depth) => {
          for (const item of items) {
            out.push(`${INDENT.repeat(depth)}- ${prop(item, "label")}`);
            walk(list(item, "children"), depth + 1);
          }
        };
        walk(list(p, "nodes"), 0);
        return out;
      }
      case "badge":
        return [`[${prop(p, "text")}]`];
      case "button":
        return [`[${prop(p, "text") || prop(p, "title") || prop(p, "aria")}]`];
      case "stats":
        return [
          list(p, "items").map((item) => {
            const sub = prop(item, "sub");
            const line = `${prop(item, "label")}: ${prop(item, "value")}`;
            return sub === "" ? line : `${line} (${sub})`;
          }).join("  \xB7  ")
        ];
      case "kbd": {
        const keys = p["keys"];
        return [Array.isArray(keys) ? keys.filter((k) => typeof k === "string").join("+") : ""];
      }
      case "icon":
        return [];
      case "image":
        return [`[${prop(p, "alt") || "image"}]`];
      case "media": {
        const rev = prop(p, "rev");
        const path = prop(p, "path") || "media";
        return [rev ? `[${path} @ ${rev}]` : `[${path}]`];
      }
      case "item": {
        const parts = [prop(p, "label"), prop(p, "detail"), prop(p, "value")].filter(Boolean);
        return [`- ${parts.join("  ")}`];
      }
      case "tabs": {
        const active = p["active"];
        return [
          list(p, "items").map((tab) => tab["id"] === active ? `[${prop(tab, "label")}]` : prop(tab, "label")).join(" | ")
        ];
      }
      case "picker": {
        const title = [prop(p, "title"), prop(p, "subtitle")].filter(Boolean).join(" ");
        const items = list(p, "items").map((item) => `- ${prop(item, "label") || prop(item, "id")}`);
        return this.headed(title, [...items, ...this.all(tree.children)]);
      }
      case "spinner":
        return [prop(p, "label")];
      case "elapsed": {
        const ms = numProp(p, "stopped") ?? numProp(p, "age") ?? 0;
        return [duration(ms, prop(p, "format"))];
      }
      case "rate":
        return [[String(numProp(p, "value") ?? 0), prop(p, "unit")].filter(Boolean).join(" ")];
      case "progress":
        return [[bar(numProp(p, "value")), prop(p, "label")].filter(Boolean).join(" ")];
      case "meter": {
        let value = numProp(p, "value");
        const parts = list(p, "parts");
        if (parts.length > 0)
          value = parts.reduce((sum, part) => sum + (numProp(part, "value") ?? 0), 0);
        return [[bar(value), prop(p, "label"), prop(p, "total")].filter(Boolean).join(" ")];
      }
      case "chart": {
        const summary = prop(p, "summary");
        if (summary !== "")
          return [summary];
        const kind = p["kind"];
        if (kind === "line" || kind === "area" || kind === "bars") {
          const log = p["yLog"] === true;
          const series = list(p, "series").filter((s) => Array.isArray(s["values"]));
          if (series.length > 0) {
            return series.map((s) => [prop(s, "label"), sparkline(chartValues(s["values"], log))].filter(Boolean).join(" "));
          }
          if (kind !== "bars" || log)
            return [sparkline(chartValues(p["series"], log))];
        }
        if (kind === "donut") {
          const entries = Array.isArray(p["series"]) ? p["series"] : [];
          const unit = prop(p, "unit");
          return [
            entries.map((entry) => {
              const value = isJsonObject(entry) ? numProp(entry, "value") : entry;
              const label = isJsonObject(entry) ? prop(entry, "label") : "";
              const shown = typeof value !== "number" ? "" : chartValue(value, unit);
              return [label, shown].filter(Boolean).join(" ");
            }).filter(Boolean).join("  ")
          ];
        }
        if (kind === "scatter") {
          const xUnit = prop(p, "xUnit");
          const yUnit = prop(p, "yUnit");
          const log = p["xLog"] === true;
          return list(p, "points").flatMap((point) => {
            const x = numProp(point, "x");
            const y = numProp(point, "y");
            if (x === void 0 || y === void 0 || !Number.isFinite(x) || !Number.isFinite(y))
              return [];
            if (log && x <= 0)
              return [];
            return [
              [prop(point, "label"), chartValue(x, xUnit), chartValue(y, yUnit)].filter(Boolean).join(" ")
            ];
          });
        }
        return [
          list(p, "series").map((point) => prop(point, "label") || String(numProp(point, "value") ?? "")).join(" ")
        ];
      }
      case "effort":
        return [prop(p, "level")];
      case "toast":
        return [[prop(p, "text"), prop(p, "sub")].filter(Boolean).join(" - ")];
      case "tool": {
        const status = prop(p, "status");
        const meta = Array.isArray(p["meta"]) ? p["meta"].map(spansText) : [];
        const head = [prop(p, "title") || prop(p, "name"), prop(p, "target"), ...meta].filter(Boolean).join(" ");
        return this.headed(head + (status === "" ? "" : ` (${status})`), this.all(tree.children));
      }
      case "agent": {
        const status = prop(p, "status");
        const head = [prop(p, "name"), prop(p, "task")].filter(Boolean).join(": ");
        return this.headed(head + (status === "" ? "" : ` (${status})`), this.all(tree.children));
      }
      case "checklist":
        return list(p, "phases").flatMap((phase) => this.headed(prop(phase, "title"), list(phase, "items").map((item) => {
          return `[${CHECK_MARKS[prop(item, "status")] ?? " "}] ${prop(item, "text")}`;
        })));
      case "prefs":
        return this.headed(prop(p, "title") || "Settings", list(p, "sections").flatMap((section) => this.headed(prop(section, "title"), list(section, "rows").map((row) => {
          const control = isJsonObject(row["control"]) ? row["control"] : {};
          const value = control["on"] ?? control["value"] ?? control["values"];
          const shown = Array.isArray(value) ? value.join(", ") : spansText(value ?? "");
          const label = prop(row, "label") || prop(row, "id");
          return shown === "" ? label : `${label}: ${shown}`;
        }))));
      case "select": {
        const value = p["value"];
        const options = Array.isArray(p["options"]) ? p["options"] : [];
        const option = options.find((o) => o === value || isJsonObject(o) && o["value"] === value);
        const shown = value === void 0 ? prop(p, "placeholder") : isJsonObject(option) ? prop(option, "label") || prop(option, "value") : spansText(value);
        const label = prop(p, "label");
        return [label === "" ? shown : `${label}: ${shown}`];
      }
      case "switch":
        return [`[${p["on"] === true ? "x" : " "}] ${prop(p, "label")}`];
      case "slider": {
        const value = p["value"];
        const label = prop(p, "label");
        if (value === void 0)
          return [label];
        const shown = Array.isArray(value) ? value.filter((v) => typeof v === "number").join("\u2013") : typeof value === "number" ? String(value) : spansText(value);
        const unit = prop(p, "unit");
        const sep = unit === "" || ATTACHED_UNITS.includes(unit) ? "" : " ";
        const text = `${shown}${sep}${unit}`;
        return [label === "" ? text : `${label}: ${text}`];
      }
      case "field": {
        const label = prop(p, "label");
        const head = label !== "" && p["required"] === true ? `${label} *` : label;
        const flagged = [p["error"], p["warning"]].find((v) => v !== void 0 && v !== null && v !== false && v !== "");
        const note = flagged === void 0 ? prop(p, "hint") : flagged === true ? "" : spansText(flagged);
        return [
          ...head === "" ? [] : [head],
          ...this.all(tree.children),
          ...note === "" ? [] : [note]
        ];
      }
      case "otp": {
        const length = Math.min(12, Math.max(1, numProp(p, "length") ?? 6));
        const typed = Array.from(prop(p, "text")).slice(0, length);
        const mask = p["mask"];
        const dot = mask === true ? "\u2022" : typeof mask === "string" ? Array.from(mask)[0] : void 0;
        const cells = dot === void 0 ? typed : typed.map(() => dot);
        return [cells.join("").padEnd(length, "_")];
      }
      case "buttons":
        return [
          tree.children.map((child) => this.inline(child)).filter(Boolean).join(" ")
        ];
      case "avatar":
        return [prop(p, "text")];
      case "avatars": {
        const names = list(p, "items").map((item) => prop(item, "text")).filter(Boolean).join(", ");
        return [[names, prop(p, "label")].filter(Boolean).join(" ")];
      }
      case "breadcrumb": {
        const crumbs = list(p, "items").filter((item) => typeof item["id"] === "string" || typeof item["id"] === "number");
        return [
          crumbs.map((item) => prop(item, "label") || String(item["id"])).join(p["variant"] === "path" ? " / " : " \u203A ")
        ];
      }
      case "pager": {
        const total = numProp(p, "total");
        const size = numProp(p, "size");
        const pages = numProp(p, "pages") || (total !== void 0 && size ? Math.max(1, Math.ceil(total / size)) : void 0);
        const page = Math.max(1, Math.min(numProp(p, "page") ?? 1, pages ?? Infinity));
        return [pages === void 0 ? `Page ${page}` : `Page ${page} of ${pages}`];
      }
      case "empty":
        return [prop(p, "title"), prop(p, "text"), ...this.all(tree.children)].filter((line) => line !== "");
      case "skeleton":
        return [];
      case "calendar":
        return p["value"] === void 0 ? [] : [dateText(p["value"])];
      case "date": {
        if (p["value"] !== void 0)
          return [dateText(p["value"])];
        const placeholder = prop(p, "placeholder");
        return placeholder === "" ? [] : [placeholder];
      }
      case "menu":
        return [`[${prop(p, "text") || prop(p, "title")}]`];
      case "menubar":
        return [
          list(p, "menus").filter((menu) => typeof menu["id"] === "string").map((menu) => prop(menu, "label") || prop(menu, "id")).join("  ")
        ];
      case "nav": {
        const active = p["active"];
        return [
          list(p, "items").filter((item) => typeof item["id"] === "string").map((item) => {
            const label = prop(item, "label") || prop(item, "id");
            const subs = list(item, "items");
            const on = item["id"] === active || subs.some((sub) => sub["id"] === active);
            return on ? `[${label}]` : label;
          }).join(" | ")
        ];
      }
      case "carousel": {
        const last = tree.children.length - 1;
        const slide = tree.children[Math.max(0, Math.min(numProp(p, "index") ?? 0, last))];
        return slide ? this.lines(slide) : [];
      }
      case "message": {
        const { body } = slots(tree, ["avatar"]);
        const head = [prop(p, "author"), prop(p, "time")].filter(Boolean).join(" ");
        const reactions = list(p, "reactions").filter((r) => prop(r, "text") !== "").map((r) => {
          const count = numProp(r, "count") ?? 0;
          return count > 0 ? `${prop(r, "text")} ${count}` : prop(r, "text");
        }).join("  ");
        const status = prop(p, "status");
        const rest = [
          ...this.all(body),
          ...reactions === "" ? [] : [reactions],
          ...status === "" ? [] : [status]
        ];
        return [
          ...head === "" ? [] : [head],
          ...rest.map((line) => line === "" ? "" : INDENT + line)
        ];
      }
      case "attachment":
        return [`[attachment: ${prop(p, "name")}]`];
      case "trace": {
        const status = prop(p, "status");
        const title = prop(p, "title") || prop(p, "summary");
        const head = [title, status === "" ? "" : `(${status})`].filter(Boolean).join(" ");
        const placed = /* @__PURE__ */ new Set();
        const lines = list(p, "lines").flatMap((line, i) => {
          const id = prop(line, "id") || String(i);
          const state = prop(line, "status");
          const text = [prop(line, "title"), prop(line, "target")].filter(Boolean).join(" ");
          const content = tree.children.find((child) => String(child.props["key"]) === id);
          if (content)
            placed.add(content);
          const under = content ? this.lines(content) : [];
          return [
            `- ${text}${state === "" ? "" : ` (${state})`}`,
            ...under.map((l) => l === "" ? "" : INDENT.repeat(2) + l)
          ];
        });
        const body = this.all(tree.children.filter((child) => !placed.has(child)));
        return [...head === "" ? [] : [head], ...lines, ...body];
      }
      case "stacktrace": {
        const error = isJsonObject(p["error"]) ? p["error"] : {};
        const head = [prop(error, "type"), prop(error, "message")].filter(Boolean).join(": ");
        const frames = list(p, "frames").map((frame) => {
          const fn = prop(frame, "fn") || "<anonymous>";
          const file = prop(frame, "file");
          if (file === "")
            return `at ${fn}`;
          const at = [file, numProp(frame, "line"), numProp(frame, "col")];
          return `at ${fn} (${at.filter((v) => v !== void 0).join(":")})`;
        });
        return [...head === "" ? [] : [head], ...frames.map((frame) => INDENT + frame)];
      }
      case "shell":
        return shellLines(p);
      case "suggestions":
        return list(p, "items").filter((item) => prop(item, "text") !== "").map((item) => `- ${prop(item, "text")}`);
      case "questions":
        return list(p, "items").filter((item) => typeof item["id"] === "string").flatMap((item) => {
          const choices = Array.isArray(item["choices"]) ? item["choices"] : [];
          return this.headed(prop(item, "prompt"), choices.map((choice) => isJsonObject(choice) ? `- ${prop(choice, "label") || prop(choice, "value")}` : `- ${spansText(choice)}`));
        });
      case "el":
        return this.el(tree);
      default:
        return this.all(tree.children);
    }
  }
  /** An `el` subtree: inline tags on one line, block tags on lines of their own. */
  el(tree) {
    const out = [];
    let line = "";
    const end = () => {
      if (line.trim() !== "")
        out.push(line.trimEnd());
      line = "";
    };
    const visit = (node2, depth, marker) => {
      if (node2.kind !== "el") {
        end();
        out.push(...this.lines(node2));
        return;
      }
      const tag = prop(node2.props, "tag") || "div";
      if (tag === "table") {
        end();
        const rows = [];
        const walk = (row) => {
          if (prop(row.props, "tag") === "tr")
            rows.push(row.children.map((cell2) => this.inline(cell2)));
          else
            row.children.forEach(walk);
        };
        node2.children.forEach(walk);
        out.push(...columns(rows));
        return;
      }
      if (tag === "hr") {
        end();
        out.push("-".repeat(Math.min(this.cols, 40)));
        return;
      }
      const block = BLOCK_TAGS[tag] === true;
      if (block)
        end();
      let text = prop(node2.props, "text");
      if (tag === "input") {
        const checked = node2.props["checked"] === true;
        text = prop(node2.props, "type") === "radio" ? checked ? "(*)" : "( )" : checked ? "[x]" : "[ ]";
      }
      if (tag === "li")
        line += INDENT.repeat(Math.max(0, depth - 1)) + marker;
      if (tag === "button")
        line += `[ ${text}`;
      else if (text !== "")
        line += (line === "" || line.endsWith(" ") ? "" : " ") + text;
      const listy = tag === "ul" || tag === "ol";
      node2.children.forEach((child, i) => {
        const mark = tag === "ol" ? `${i + 1}. ` : tag === "ul" ? "- " : marker;
        visit(child, listy ? depth + 1 : depth, mark);
      });
      if (tag === "button")
        line += " ]";
      if (block)
        end();
    };
    visit(tree, 0, "- ");
    end();
    return out;
  }
};
function plain(view, cols = 80) {
  const renderer = new Plain(cols);
  const regions = View.from(view).regions.filter((tree) => tree !== void 0);
  return regions.flatMap((region) => renderer.all(region.children)).join("\n").replace(/[ \t]+$/gm, "");
}

// node_modules/zod/v3/external.js
var external_exports = {};
__export(external_exports, {
  BRAND: () => BRAND,
  DIRTY: () => DIRTY,
  EMPTY_PATH: () => EMPTY_PATH,
  INVALID: () => INVALID,
  NEVER: () => NEVER,
  OK: () => OK,
  ParseStatus: () => ParseStatus,
  Schema: () => ZodType,
  ZodAny: () => ZodAny,
  ZodArray: () => ZodArray,
  ZodBigInt: () => ZodBigInt,
  ZodBoolean: () => ZodBoolean,
  ZodBranded: () => ZodBranded,
  ZodCatch: () => ZodCatch,
  ZodDate: () => ZodDate,
  ZodDefault: () => ZodDefault,
  ZodDiscriminatedUnion: () => ZodDiscriminatedUnion,
  ZodEffects: () => ZodEffects,
  ZodEnum: () => ZodEnum,
  ZodError: () => ZodError,
  ZodFirstPartyTypeKind: () => ZodFirstPartyTypeKind,
  ZodFunction: () => ZodFunction,
  ZodIntersection: () => ZodIntersection,
  ZodIssueCode: () => ZodIssueCode,
  ZodLazy: () => ZodLazy,
  ZodLiteral: () => ZodLiteral,
  ZodMap: () => ZodMap,
  ZodNaN: () => ZodNaN,
  ZodNativeEnum: () => ZodNativeEnum,
  ZodNever: () => ZodNever,
  ZodNull: () => ZodNull,
  ZodNullable: () => ZodNullable,
  ZodNumber: () => ZodNumber,
  ZodObject: () => ZodObject,
  ZodOptional: () => ZodOptional,
  ZodParsedType: () => ZodParsedType,
  ZodPipeline: () => ZodPipeline,
  ZodPromise: () => ZodPromise,
  ZodReadonly: () => ZodReadonly,
  ZodRecord: () => ZodRecord,
  ZodSchema: () => ZodType,
  ZodSet: () => ZodSet,
  ZodString: () => ZodString,
  ZodSymbol: () => ZodSymbol,
  ZodTransformer: () => ZodEffects,
  ZodTuple: () => ZodTuple,
  ZodType: () => ZodType,
  ZodUndefined: () => ZodUndefined,
  ZodUnion: () => ZodUnion,
  ZodUnknown: () => ZodUnknown,
  ZodVoid: () => ZodVoid,
  addIssueToContext: () => addIssueToContext,
  any: () => anyType,
  array: () => arrayType,
  bigint: () => bigIntType,
  boolean: () => booleanType,
  coerce: () => coerce,
  custom: () => custom,
  date: () => dateType,
  datetimeRegex: () => datetimeRegex,
  defaultErrorMap: () => en_default,
  discriminatedUnion: () => discriminatedUnionType,
  effect: () => effectsType,
  enum: () => enumType,
  function: () => functionType,
  getErrorMap: () => getErrorMap,
  getParsedType: () => getParsedType,
  instanceof: () => instanceOfType,
  intersection: () => intersectionType,
  isAborted: () => isAborted,
  isAsync: () => isAsync,
  isDirty: () => isDirty,
  isValid: () => isValid,
  late: () => late,
  lazy: () => lazyType,
  literal: () => literalType,
  makeIssue: () => makeIssue,
  map: () => mapType,
  nan: () => nanType,
  nativeEnum: () => nativeEnumType,
  never: () => neverType,
  null: () => nullType,
  nullable: () => nullableType,
  number: () => numberType,
  object: () => objectType,
  objectUtil: () => objectUtil,
  oboolean: () => oboolean,
  onumber: () => onumber,
  optional: () => optionalType,
  ostring: () => ostring,
  pipeline: () => pipelineType,
  preprocess: () => preprocessType,
  promise: () => promiseType,
  quotelessJson: () => quotelessJson,
  record: () => recordType,
  set: () => setType,
  setErrorMap: () => setErrorMap,
  strictObject: () => strictObjectType,
  string: () => stringType,
  symbol: () => symbolType,
  transformer: () => effectsType,
  tuple: () => tupleType,
  undefined: () => undefinedType,
  union: () => unionType,
  unknown: () => unknownType,
  util: () => util,
  void: () => voidType
});

// node_modules/zod/v3/helpers/util.js
var util;
(function(util2) {
  util2.assertEqual = (_) => {
  };
  function assertIs(_arg) {
  }
  util2.assertIs = assertIs;
  function assertNever(_x) {
    throw new Error();
  }
  util2.assertNever = assertNever;
  util2.arrayToEnum = (items) => {
    const obj = {};
    for (const item of items) {
      obj[item] = item;
    }
    return obj;
  };
  util2.getValidEnumValues = (obj) => {
    const validKeys = util2.objectKeys(obj).filter((k) => typeof obj[obj[k]] !== "number");
    const filtered = {};
    for (const k of validKeys) {
      filtered[k] = obj[k];
    }
    return util2.objectValues(filtered);
  };
  util2.objectValues = (obj) => {
    return util2.objectKeys(obj).map(function(e) {
      return obj[e];
    });
  };
  util2.objectKeys = typeof Object.keys === "function" ? (obj) => Object.keys(obj) : (object) => {
    const keys = [];
    for (const key2 in object) {
      if (Object.prototype.hasOwnProperty.call(object, key2)) {
        keys.push(key2);
      }
    }
    return keys;
  };
  util2.find = (arr, checker) => {
    for (const item of arr) {
      if (checker(item))
        return item;
    }
    return void 0;
  };
  util2.isInteger = typeof Number.isInteger === "function" ? (val) => Number.isInteger(val) : (val) => typeof val === "number" && Number.isFinite(val) && Math.floor(val) === val;
  function joinValues(array, separator = " | ") {
    return array.map((val) => typeof val === "string" ? `'${val}'` : val).join(separator);
  }
  util2.joinValues = joinValues;
  util2.jsonStringifyReplacer = (_, value) => {
    if (typeof value === "bigint") {
      return value.toString();
    }
    return value;
  };
})(util || (util = {}));
var objectUtil;
(function(objectUtil2) {
  objectUtil2.mergeShapes = (first, second) => {
    return {
      ...first,
      ...second
      // second overwrites first
    };
  };
})(objectUtil || (objectUtil = {}));
var ZodParsedType = util.arrayToEnum([
  "string",
  "nan",
  "number",
  "integer",
  "float",
  "boolean",
  "date",
  "bigint",
  "symbol",
  "function",
  "undefined",
  "null",
  "array",
  "object",
  "unknown",
  "promise",
  "void",
  "never",
  "map",
  "set"
]);
var getParsedType = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return ZodParsedType.undefined;
    case "string":
      return ZodParsedType.string;
    case "number":
      return Number.isNaN(data) ? ZodParsedType.nan : ZodParsedType.number;
    case "boolean":
      return ZodParsedType.boolean;
    case "function":
      return ZodParsedType.function;
    case "bigint":
      return ZodParsedType.bigint;
    case "symbol":
      return ZodParsedType.symbol;
    case "object":
      if (Array.isArray(data)) {
        return ZodParsedType.array;
      }
      if (data === null) {
        return ZodParsedType.null;
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return ZodParsedType.promise;
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return ZodParsedType.map;
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return ZodParsedType.set;
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return ZodParsedType.date;
      }
      return ZodParsedType.object;
    default:
      return ZodParsedType.unknown;
  }
};

// node_modules/zod/v3/ZodError.js
var ZodIssueCode = util.arrayToEnum([
  "invalid_type",
  "invalid_literal",
  "custom",
  "invalid_union",
  "invalid_union_discriminator",
  "invalid_enum_value",
  "unrecognized_keys",
  "invalid_arguments",
  "invalid_return_type",
  "invalid_date",
  "invalid_string",
  "too_small",
  "too_big",
  "invalid_intersection_types",
  "not_multiple_of",
  "not_finite"
]);
var quotelessJson = (obj) => {
  const json = JSON.stringify(obj, null, 2);
  return json.replace(/"([^"]+)":/g, "$1:");
};
var ZodError = class _ZodError extends Error {
  get errors() {
    return this.issues;
  }
  constructor(issues) {
    super();
    this.issues = [];
    this.addIssue = (sub) => {
      this.issues = [...this.issues, sub];
    };
    this.addIssues = (subs = []) => {
      this.issues = [...this.issues, ...subs];
    };
    const actualProto = new.target.prototype;
    if (Object.setPrototypeOf) {
      Object.setPrototypeOf(this, actualProto);
    } else {
      this.__proto__ = actualProto;
    }
    this.name = "ZodError";
    this.issues = issues;
  }
  format(_mapper) {
    const mapper = _mapper || function(issue) {
      return issue.message;
    };
    const fieldErrors = { _errors: [] };
    const processError = (error) => {
      for (const issue of error.issues) {
        if (issue.code === "invalid_union") {
          issue.unionErrors.map(processError);
        } else if (issue.code === "invalid_return_type") {
          processError(issue.returnTypeError);
        } else if (issue.code === "invalid_arguments") {
          processError(issue.argumentsError);
        } else if (issue.path.length === 0) {
          fieldErrors._errors.push(mapper(issue));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < issue.path.length) {
            const el = issue.path[i];
            const terminal = i === issue.path.length - 1;
            if (!terminal) {
              curr[el] = curr[el] || { _errors: [] };
            } else {
              curr[el] = curr[el] || { _errors: [] };
              curr[el]._errors.push(mapper(issue));
            }
            curr = curr[el];
            i++;
          }
        }
      }
    };
    processError(this);
    return fieldErrors;
  }
  static assert(value) {
    if (!(value instanceof _ZodError)) {
      throw new Error(`Not a ZodError: ${value}`);
    }
  }
  toString() {
    return this.message;
  }
  get message() {
    return JSON.stringify(this.issues, util.jsonStringifyReplacer, 2);
  }
  get isEmpty() {
    return this.issues.length === 0;
  }
  flatten(mapper = (issue) => issue.message) {
    const fieldErrors = {};
    const formErrors = [];
    for (const sub of this.issues) {
      if (sub.path.length > 0) {
        const firstEl = sub.path[0];
        fieldErrors[firstEl] = fieldErrors[firstEl] || [];
        fieldErrors[firstEl].push(mapper(sub));
      } else {
        formErrors.push(mapper(sub));
      }
    }
    return { formErrors, fieldErrors };
  }
  get formErrors() {
    return this.flatten();
  }
};
ZodError.create = (issues) => {
  const error = new ZodError(issues);
  return error;
};

// node_modules/zod/v3/locales/en.js
var errorMap = (issue, _ctx) => {
  let message;
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.received === ZodParsedType.undefined) {
        message = "Required";
      } else {
        message = `Expected ${issue.expected}, received ${issue.received}`;
      }
      break;
    case ZodIssueCode.invalid_literal:
      message = `Invalid literal value, expected ${JSON.stringify(issue.expected, util.jsonStringifyReplacer)}`;
      break;
    case ZodIssueCode.unrecognized_keys:
      message = `Unrecognized key(s) in object: ${util.joinValues(issue.keys, ", ")}`;
      break;
    case ZodIssueCode.invalid_union:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_union_discriminator:
      message = `Invalid discriminator value. Expected ${util.joinValues(issue.options)}`;
      break;
    case ZodIssueCode.invalid_enum_value:
      message = `Invalid enum value. Expected ${util.joinValues(issue.options)}, received '${issue.received}'`;
      break;
    case ZodIssueCode.invalid_arguments:
      message = `Invalid function arguments`;
      break;
    case ZodIssueCode.invalid_return_type:
      message = `Invalid function return type`;
      break;
    case ZodIssueCode.invalid_date:
      message = `Invalid date`;
      break;
    case ZodIssueCode.invalid_string:
      if (typeof issue.validation === "object") {
        if ("includes" in issue.validation) {
          message = `Invalid input: must include "${issue.validation.includes}"`;
          if (typeof issue.validation.position === "number") {
            message = `${message} at one or more positions greater than or equal to ${issue.validation.position}`;
          }
        } else if ("startsWith" in issue.validation) {
          message = `Invalid input: must start with "${issue.validation.startsWith}"`;
        } else if ("endsWith" in issue.validation) {
          message = `Invalid input: must end with "${issue.validation.endsWith}"`;
        } else {
          util.assertNever(issue.validation);
        }
      } else if (issue.validation !== "regex") {
        message = `Invalid ${issue.validation}`;
      } else {
        message = "Invalid";
      }
      break;
    case ZodIssueCode.too_small:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `more than`} ${issue.minimum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `over`} ${issue.minimum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "bigint")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${new Date(Number(issue.minimum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.too_big:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `less than`} ${issue.maximum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `under`} ${issue.maximum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "bigint")
        message = `BigInt must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly` : issue.inclusive ? `smaller than or equal to` : `smaller than`} ${new Date(Number(issue.maximum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.custom:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_intersection_types:
      message = `Intersection results could not be merged`;
      break;
    case ZodIssueCode.not_multiple_of:
      message = `Number must be a multiple of ${issue.multipleOf}`;
      break;
    case ZodIssueCode.not_finite:
      message = "Number must be finite";
      break;
    default:
      message = _ctx.defaultError;
      util.assertNever(issue);
  }
  return { message };
};
var en_default = errorMap;

// node_modules/zod/v3/errors.js
var overrideErrorMap = en_default;
function setErrorMap(map) {
  overrideErrorMap = map;
}
function getErrorMap() {
  return overrideErrorMap;
}

// node_modules/zod/v3/helpers/parseUtil.js
var makeIssue = (params) => {
  const { data, path, errorMaps, issueData } = params;
  const fullPath = [...path, ...issueData.path || []];
  const fullIssue = {
    ...issueData,
    path: fullPath
  };
  if (issueData.message !== void 0) {
    return {
      ...issueData,
      path: fullPath,
      message: issueData.message
    };
  }
  let errorMessage = "";
  const maps = errorMaps.filter((m) => !!m).slice().reverse();
  for (const map of maps) {
    errorMessage = map(fullIssue, { data, defaultError: errorMessage }).message;
  }
  return {
    ...issueData,
    path: fullPath,
    message: errorMessage
  };
};
var EMPTY_PATH = [];
function addIssueToContext(ctx, issueData) {
  const overrideMap = getErrorMap();
  const issue = makeIssue({
    issueData,
    data: ctx.data,
    path: ctx.path,
    errorMaps: [
      ctx.common.contextualErrorMap,
      // contextual error map is first priority
      ctx.schemaErrorMap,
      // then schema-bound map if available
      overrideMap,
      // then global override map
      overrideMap === en_default ? void 0 : en_default
      // then global default map
    ].filter((x) => !!x)
  });
  ctx.common.issues.push(issue);
}
var ParseStatus = class _ParseStatus {
  constructor() {
    this.value = "valid";
  }
  dirty() {
    if (this.value === "valid")
      this.value = "dirty";
  }
  abort() {
    if (this.value !== "aborted")
      this.value = "aborted";
  }
  static mergeArray(status, results) {
    const arrayValue = [];
    for (const s of results) {
      if (s.status === "aborted")
        return INVALID;
      if (s.status === "dirty")
        status.dirty();
      arrayValue.push(s.value);
    }
    return { status: status.value, value: arrayValue };
  }
  static async mergeObjectAsync(status, pairs) {
    const syncPairs = [];
    for (const pair of pairs) {
      const key2 = await pair.key;
      const value = await pair.value;
      syncPairs.push({
        key: key2,
        value
      });
    }
    return _ParseStatus.mergeObjectSync(status, syncPairs);
  }
  static mergeObjectSync(status, pairs) {
    const finalObject = {};
    for (const pair of pairs) {
      const { key: key2, value } = pair;
      if (key2.status === "aborted")
        return INVALID;
      if (value.status === "aborted")
        return INVALID;
      if (key2.status === "dirty")
        status.dirty();
      if (value.status === "dirty")
        status.dirty();
      if (key2.value !== "__proto__" && (typeof value.value !== "undefined" || pair.alwaysSet)) {
        finalObject[key2.value] = value.value;
      }
    }
    return { status: status.value, value: finalObject };
  }
};
var INVALID = Object.freeze({
  status: "aborted"
});
var DIRTY = (value) => ({ status: "dirty", value });
var OK = (value) => ({ status: "valid", value });
var isAborted = (x) => x.status === "aborted";
var isDirty = (x) => x.status === "dirty";
var isValid = (x) => x.status === "valid";
var isAsync = (x) => typeof Promise !== "undefined" && x instanceof Promise;

// node_modules/zod/v3/helpers/errorUtil.js
var errorUtil;
(function(errorUtil2) {
  errorUtil2.errToObj = (message) => typeof message === "string" ? { message } : message || {};
  errorUtil2.toString = (message) => typeof message === "string" ? message : message?.message;
})(errorUtil || (errorUtil = {}));

// node_modules/zod/v3/types.js
var ParseInputLazyPath = class {
  constructor(parent, value, path, key2) {
    this._cachedPath = [];
    this.parent = parent;
    this.data = value;
    this._path = path;
    this._key = key2;
  }
  get path() {
    if (!this._cachedPath.length) {
      if (Array.isArray(this._key)) {
        this._cachedPath.push(...this._path, ...this._key);
      } else {
        this._cachedPath.push(...this._path, this._key);
      }
    }
    return this._cachedPath;
  }
};
var handleResult = (ctx, result) => {
  if (isValid(result)) {
    return { success: true, data: result.value };
  } else {
    if (!ctx.common.issues.length) {
      throw new Error("Validation failed but no issues detected.");
    }
    return {
      success: false,
      get error() {
        if (this._error)
          return this._error;
        const error = new ZodError(ctx.common.issues);
        this._error = error;
        return this._error;
      }
    };
  }
};
function processCreateParams(params) {
  if (!params)
    return {};
  const { errorMap: errorMap2, invalid_type_error, required_error, description } = params;
  if (errorMap2 && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap2)
    return { errorMap: errorMap2, description };
  const customMap = (iss, ctx) => {
    const { message } = params;
    if (iss.code === "invalid_enum_value") {
      return { message: message ?? ctx.defaultError };
    }
    if (typeof ctx.data === "undefined") {
      return { message: message ?? required_error ?? ctx.defaultError };
    }
    if (iss.code !== "invalid_type")
      return { message: ctx.defaultError };
    return { message: message ?? invalid_type_error ?? ctx.defaultError };
  };
  return { errorMap: customMap, description };
}
var ZodType = class {
  get description() {
    return this._def.description;
  }
  _getType(input) {
    return getParsedType(input.data);
  }
  _getOrReturnCtx(input, ctx) {
    return ctx || {
      common: input.parent.common,
      data: input.data,
      parsedType: getParsedType(input.data),
      schemaErrorMap: this._def.errorMap,
      path: input.path,
      parent: input.parent
    };
  }
  _processInputParams(input) {
    return {
      status: new ParseStatus(),
      ctx: {
        common: input.parent.common,
        data: input.data,
        parsedType: getParsedType(input.data),
        schemaErrorMap: this._def.errorMap,
        path: input.path,
        parent: input.parent
      }
    };
  }
  _parseSync(input) {
    const result = this._parse(input);
    if (isAsync(result)) {
      throw new Error("Synchronous parse encountered promise.");
    }
    return result;
  }
  _parseAsync(input) {
    const result = this._parse(input);
    return Promise.resolve(result);
  }
  parse(data, params) {
    const result = this.safeParse(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  safeParse(data, params) {
    const ctx = {
      common: {
        issues: [],
        async: params?.async ?? false,
        contextualErrorMap: params?.errorMap
      },
      path: params?.path || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const result = this._parseSync({ data, path: ctx.path, parent: ctx });
    return handleResult(ctx, result);
  }
  "~validate"(data) {
    const ctx = {
      common: {
        issues: [],
        async: !!this["~standard"].async
      },
      path: [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    if (!this["~standard"].async) {
      try {
        const result = this._parseSync({ data, path: [], parent: ctx });
        return isValid(result) ? {
          value: result.value
        } : {
          issues: ctx.common.issues
        };
      } catch (err) {
        if (err?.message?.toLowerCase()?.includes("encountered")) {
          this["~standard"].async = true;
        }
        ctx.common = {
          issues: [],
          async: true
        };
      }
    }
    return this._parseAsync({ data, path: [], parent: ctx }).then((result) => isValid(result) ? {
      value: result.value
    } : {
      issues: ctx.common.issues
    });
  }
  async parseAsync(data, params) {
    const result = await this.safeParseAsync(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  async safeParseAsync(data, params) {
    const ctx = {
      common: {
        issues: [],
        contextualErrorMap: params?.errorMap,
        async: true
      },
      path: params?.path || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const maybeAsyncResult = this._parse({ data, path: ctx.path, parent: ctx });
    const result = await (isAsync(maybeAsyncResult) ? maybeAsyncResult : Promise.resolve(maybeAsyncResult));
    return handleResult(ctx, result);
  }
  refine(check, message) {
    const getIssueProperties = (val) => {
      if (typeof message === "string" || typeof message === "undefined") {
        return { message };
      } else if (typeof message === "function") {
        return message(val);
      } else {
        return message;
      }
    };
    return this._refinement((val, ctx) => {
      const result = check(val);
      const setError = () => ctx.addIssue({
        code: ZodIssueCode.custom,
        ...getIssueProperties(val)
      });
      if (typeof Promise !== "undefined" && result instanceof Promise) {
        return result.then((data) => {
          if (!data) {
            setError();
            return false;
          } else {
            return true;
          }
        });
      }
      if (!result) {
        setError();
        return false;
      } else {
        return true;
      }
    });
  }
  refinement(check, refinementData) {
    return this._refinement((val, ctx) => {
      if (!check(val)) {
        ctx.addIssue(typeof refinementData === "function" ? refinementData(val, ctx) : refinementData);
        return false;
      } else {
        return true;
      }
    });
  }
  _refinement(refinement) {
    return new ZodEffects({
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "refinement", refinement }
    });
  }
  superRefine(refinement) {
    return this._refinement(refinement);
  }
  constructor(def) {
    this.spa = this.safeParseAsync;
    this._def = def;
    this.parse = this.parse.bind(this);
    this.safeParse = this.safeParse.bind(this);
    this.parseAsync = this.parseAsync.bind(this);
    this.safeParseAsync = this.safeParseAsync.bind(this);
    this.spa = this.spa.bind(this);
    this.refine = this.refine.bind(this);
    this.refinement = this.refinement.bind(this);
    this.superRefine = this.superRefine.bind(this);
    this.optional = this.optional.bind(this);
    this.nullable = this.nullable.bind(this);
    this.nullish = this.nullish.bind(this);
    this.array = this.array.bind(this);
    this.promise = this.promise.bind(this);
    this.or = this.or.bind(this);
    this.and = this.and.bind(this);
    this.transform = this.transform.bind(this);
    this.brand = this.brand.bind(this);
    this.default = this.default.bind(this);
    this.catch = this.catch.bind(this);
    this.describe = this.describe.bind(this);
    this.pipe = this.pipe.bind(this);
    this.readonly = this.readonly.bind(this);
    this.isNullable = this.isNullable.bind(this);
    this.isOptional = this.isOptional.bind(this);
    this["~standard"] = {
      version: 1,
      vendor: "zod",
      validate: (data) => this["~validate"](data)
    };
  }
  optional() {
    return ZodOptional.create(this, this._def);
  }
  nullable() {
    return ZodNullable.create(this, this._def);
  }
  nullish() {
    return this.nullable().optional();
  }
  array() {
    return ZodArray.create(this);
  }
  promise() {
    return ZodPromise.create(this, this._def);
  }
  or(option) {
    return ZodUnion.create([this, option], this._def);
  }
  and(incoming) {
    return ZodIntersection.create(this, incoming, this._def);
  }
  transform(transform) {
    return new ZodEffects({
      ...processCreateParams(this._def),
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "transform", transform }
    });
  }
  default(def) {
    const defaultValueFunc = typeof def === "function" ? def : () => def;
    return new ZodDefault({
      ...processCreateParams(this._def),
      innerType: this,
      defaultValue: defaultValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodDefault
    });
  }
  brand() {
    return new ZodBranded({
      typeName: ZodFirstPartyTypeKind.ZodBranded,
      type: this,
      ...processCreateParams(this._def)
    });
  }
  catch(def) {
    const catchValueFunc = typeof def === "function" ? def : () => def;
    return new ZodCatch({
      ...processCreateParams(this._def),
      innerType: this,
      catchValue: catchValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodCatch
    });
  }
  describe(description) {
    const This = this.constructor;
    return new This({
      ...this._def,
      description
    });
  }
  pipe(target) {
    return ZodPipeline.create(this, target);
  }
  readonly() {
    return ZodReadonly.create(this);
  }
  isOptional() {
    return this.safeParse(void 0).success;
  }
  isNullable() {
    return this.safeParse(null).success;
  }
};
var cuidRegex = /^c[^\s-]{8,}$/i;
var cuid2Regex = /^[0-9a-z]+$/;
var ulidRegex = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
var uuidRegex = /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/i;
var nanoidRegex = /^[a-z0-9_-]{21}$/i;
var jwtRegex = /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]*$/;
var durationRegex = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
var emailRegex = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;
var _emojiRegex = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
var emojiRegex;
var ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv4CidrRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/(3[0-2]|[12]?[0-9])$/;
var ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
var ipv6CidrRegex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64Regex = /^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$/;
var base64urlRegex = /^([0-9a-zA-Z-_]{4})*(([0-9a-zA-Z-_]{2}(==)?)|([0-9a-zA-Z-_]{3}(=)?))?$/;
var dateRegexSource = `((\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-((0[13578]|1[02])-(0[1-9]|[12]\\d|3[01])|(0[469]|11)-(0[1-9]|[12]\\d|30)|(02)-(0[1-9]|1\\d|2[0-8])))`;
var dateRegex = new RegExp(`^${dateRegexSource}$`);
function timeRegexSource(args) {
  let secondsRegexSource = `[0-5]\\d`;
  if (args.precision) {
    secondsRegexSource = `${secondsRegexSource}\\.\\d{${args.precision}}`;
  } else if (args.precision == null) {
    secondsRegexSource = `${secondsRegexSource}(\\.\\d+)?`;
  }
  const secondsQuantifier = args.precision ? "+" : "?";
  return `([01]\\d|2[0-3]):[0-5]\\d(:${secondsRegexSource})${secondsQuantifier}`;
}
function timeRegex(args) {
  return new RegExp(`^${timeRegexSource(args)}$`);
}
function datetimeRegex(args) {
  let regex = `${dateRegexSource}T${timeRegexSource(args)}`;
  const opts = [];
  opts.push(args.local ? `Z?` : `Z`);
  if (args.offset)
    opts.push(`([+-]\\d{2}:?\\d{2})`);
  regex = `${regex}(${opts.join("|")})`;
  return new RegExp(`^${regex}$`);
}
function isValidIP(ip, version) {
  if ((version === "v4" || !version) && ipv4Regex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6Regex.test(ip)) {
    return true;
  }
  return false;
}
function isValidJWT(jwt, alg) {
  if (!jwtRegex.test(jwt))
    return false;
  try {
    const [header] = jwt.split(".");
    if (!header)
      return false;
    const base64 = header.replace(/-/g, "+").replace(/_/g, "/").padEnd(header.length + (4 - header.length % 4) % 4, "=");
    const decoded = JSON.parse(atob(base64));
    if (typeof decoded !== "object" || decoded === null)
      return false;
    if ("typ" in decoded && decoded?.typ !== "JWT")
      return false;
    if (!decoded.alg)
      return false;
    if (alg && decoded.alg !== alg)
      return false;
    return true;
  } catch {
    return false;
  }
}
function isValidCidr(ip, version) {
  if ((version === "v4" || !version) && ipv4CidrRegex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6CidrRegex.test(ip)) {
    return true;
  }
  return false;
}
var ZodString = class _ZodString extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = String(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.string) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.string,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    const status = new ParseStatus();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.length < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: check.value,
            type: "string",
            inclusive: true,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        if (input.data.length > check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: check.value,
            type: "string",
            inclusive: true,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "length") {
        const tooBig = input.data.length > check.value;
        const tooSmall = input.data.length < check.value;
        if (tooBig || tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          if (tooBig) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              maximum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          } else if (tooSmall) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              minimum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          }
          status.dirty();
        }
      } else if (check.kind === "email") {
        if (!emailRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "email",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "emoji") {
        if (!emojiRegex) {
          emojiRegex = new RegExp(_emojiRegex, "u");
        }
        if (!emojiRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "emoji",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "uuid") {
        if (!uuidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "uuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "nanoid") {
        if (!nanoidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "nanoid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid") {
        if (!cuidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid2") {
        if (!cuid2Regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cuid2",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ulid") {
        if (!ulidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "ulid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "url") {
        try {
          new URL(input.data);
        } catch {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "regex") {
        check.regex.lastIndex = 0;
        const testResult = check.regex.test(input.data);
        if (!testResult) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "regex",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "trim") {
        input.data = input.data.trim();
      } else if (check.kind === "includes") {
        if (!input.data.includes(check.value, check.position)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { includes: check.value, position: check.position },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "toLowerCase") {
        input.data = input.data.toLowerCase();
      } else if (check.kind === "toUpperCase") {
        input.data = input.data.toUpperCase();
      } else if (check.kind === "startsWith") {
        if (!input.data.startsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { startsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "endsWith") {
        if (!input.data.endsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { endsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "datetime") {
        const regex = datetimeRegex(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "datetime",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "date") {
        const regex = dateRegex;
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "date",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "time") {
        const regex = timeRegex(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "time",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "duration") {
        if (!durationRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "duration",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ip") {
        if (!isValidIP(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "ip",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "jwt") {
        if (!isValidJWT(input.data, check.alg)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "jwt",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cidr") {
        if (!isValidCidr(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cidr",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64") {
        if (!base64Regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "base64",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64url") {
        if (!base64urlRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "base64url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _regex(regex, validation, message) {
    return this.refinement((data) => regex.test(data), {
      validation,
      code: ZodIssueCode.invalid_string,
      ...errorUtil.errToObj(message)
    });
  }
  _addCheck(check) {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  email(message) {
    return this._addCheck({ kind: "email", ...errorUtil.errToObj(message) });
  }
  url(message) {
    return this._addCheck({ kind: "url", ...errorUtil.errToObj(message) });
  }
  emoji(message) {
    return this._addCheck({ kind: "emoji", ...errorUtil.errToObj(message) });
  }
  uuid(message) {
    return this._addCheck({ kind: "uuid", ...errorUtil.errToObj(message) });
  }
  nanoid(message) {
    return this._addCheck({ kind: "nanoid", ...errorUtil.errToObj(message) });
  }
  cuid(message) {
    return this._addCheck({ kind: "cuid", ...errorUtil.errToObj(message) });
  }
  cuid2(message) {
    return this._addCheck({ kind: "cuid2", ...errorUtil.errToObj(message) });
  }
  ulid(message) {
    return this._addCheck({ kind: "ulid", ...errorUtil.errToObj(message) });
  }
  base64(message) {
    return this._addCheck({ kind: "base64", ...errorUtil.errToObj(message) });
  }
  base64url(message) {
    return this._addCheck({
      kind: "base64url",
      ...errorUtil.errToObj(message)
    });
  }
  jwt(options) {
    return this._addCheck({ kind: "jwt", ...errorUtil.errToObj(options) });
  }
  ip(options) {
    return this._addCheck({ kind: "ip", ...errorUtil.errToObj(options) });
  }
  cidr(options) {
    return this._addCheck({ kind: "cidr", ...errorUtil.errToObj(options) });
  }
  datetime(options) {
    if (typeof options === "string") {
      return this._addCheck({
        kind: "datetime",
        precision: null,
        offset: false,
        local: false,
        message: options
      });
    }
    return this._addCheck({
      kind: "datetime",
      precision: typeof options?.precision === "undefined" ? null : options?.precision,
      offset: options?.offset ?? false,
      local: options?.local ?? false,
      ...errorUtil.errToObj(options?.message)
    });
  }
  date(message) {
    return this._addCheck({ kind: "date", message });
  }
  time(options) {
    if (typeof options === "string") {
      return this._addCheck({
        kind: "time",
        precision: null,
        message: options
      });
    }
    return this._addCheck({
      kind: "time",
      precision: typeof options?.precision === "undefined" ? null : options?.precision,
      ...errorUtil.errToObj(options?.message)
    });
  }
  duration(message) {
    return this._addCheck({ kind: "duration", ...errorUtil.errToObj(message) });
  }
  regex(regex, message) {
    return this._addCheck({
      kind: "regex",
      regex,
      ...errorUtil.errToObj(message)
    });
  }
  includes(value, options) {
    return this._addCheck({
      kind: "includes",
      value,
      position: options?.position,
      ...errorUtil.errToObj(options?.message)
    });
  }
  startsWith(value, message) {
    return this._addCheck({
      kind: "startsWith",
      value,
      ...errorUtil.errToObj(message)
    });
  }
  endsWith(value, message) {
    return this._addCheck({
      kind: "endsWith",
      value,
      ...errorUtil.errToObj(message)
    });
  }
  min(minLength, message) {
    return this._addCheck({
      kind: "min",
      value: minLength,
      ...errorUtil.errToObj(message)
    });
  }
  max(maxLength, message) {
    return this._addCheck({
      kind: "max",
      value: maxLength,
      ...errorUtil.errToObj(message)
    });
  }
  length(len, message) {
    return this._addCheck({
      kind: "length",
      value: len,
      ...errorUtil.errToObj(message)
    });
  }
  /**
   * Equivalent to `.min(1)`
   */
  nonempty(message) {
    return this.min(1, errorUtil.errToObj(message));
  }
  trim() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "trim" }]
    });
  }
  toLowerCase() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "toLowerCase" }]
    });
  }
  toUpperCase() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "toUpperCase" }]
    });
  }
  get isDatetime() {
    return !!this._def.checks.find((ch) => ch.kind === "datetime");
  }
  get isDate() {
    return !!this._def.checks.find((ch) => ch.kind === "date");
  }
  get isTime() {
    return !!this._def.checks.find((ch) => ch.kind === "time");
  }
  get isDuration() {
    return !!this._def.checks.find((ch) => ch.kind === "duration");
  }
  get isEmail() {
    return !!this._def.checks.find((ch) => ch.kind === "email");
  }
  get isURL() {
    return !!this._def.checks.find((ch) => ch.kind === "url");
  }
  get isEmoji() {
    return !!this._def.checks.find((ch) => ch.kind === "emoji");
  }
  get isUUID() {
    return !!this._def.checks.find((ch) => ch.kind === "uuid");
  }
  get isNANOID() {
    return !!this._def.checks.find((ch) => ch.kind === "nanoid");
  }
  get isCUID() {
    return !!this._def.checks.find((ch) => ch.kind === "cuid");
  }
  get isCUID2() {
    return !!this._def.checks.find((ch) => ch.kind === "cuid2");
  }
  get isULID() {
    return !!this._def.checks.find((ch) => ch.kind === "ulid");
  }
  get isIP() {
    return !!this._def.checks.find((ch) => ch.kind === "ip");
  }
  get isCIDR() {
    return !!this._def.checks.find((ch) => ch.kind === "cidr");
  }
  get isBase64() {
    return !!this._def.checks.find((ch) => ch.kind === "base64");
  }
  get isBase64url() {
    return !!this._def.checks.find((ch) => ch.kind === "base64url");
  }
  get minLength() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxLength() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
};
ZodString.create = (params) => {
  return new ZodString({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodString,
    coerce: params?.coerce ?? false,
    ...processCreateParams(params)
  });
};
function floatSafeRemainder(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepDecCount = (step.toString().split(".")[1] || "").length;
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = Number.parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = Number.parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / 10 ** decCount;
}
var ZodNumber = class _ZodNumber extends ZodType {
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
    this.step = this.multipleOf;
  }
  _parse(input) {
    if (this._def.coerce) {
      input.data = Number(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.number) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.number,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    let ctx = void 0;
    const status = new ParseStatus();
    for (const check of this._def.checks) {
      if (check.kind === "int") {
        if (!util.isInteger(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: "integer",
            received: "float",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (floatSafeRemainder(input.data, check.value) !== 0) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "finite") {
        if (!Number.isFinite(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_finite,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new _ZodNumber({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message)
        }
      ]
    });
  }
  _addCheck(check) {
    return new _ZodNumber({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  int(message) {
    return this._addCheck({
      kind: "int",
      message: errorUtil.toString(message)
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message)
    });
  }
  finite(message) {
    return this._addCheck({
      kind: "finite",
      message: errorUtil.toString(message)
    });
  }
  safe(message) {
    return this._addCheck({
      kind: "min",
      inclusive: true,
      value: Number.MIN_SAFE_INTEGER,
      message: errorUtil.toString(message)
    })._addCheck({
      kind: "max",
      inclusive: true,
      value: Number.MAX_SAFE_INTEGER,
      message: errorUtil.toString(message)
    });
  }
  get minValue() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxValue() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
  get isInt() {
    return !!this._def.checks.find((ch) => ch.kind === "int" || ch.kind === "multipleOf" && util.isInteger(ch.value));
  }
  get isFinite() {
    let max = null;
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "finite" || ch.kind === "int" || ch.kind === "multipleOf") {
        return true;
      } else if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      } else if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return Number.isFinite(min) && Number.isFinite(max);
  }
};
ZodNumber.create = (params) => {
  return new ZodNumber({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodNumber,
    coerce: params?.coerce || false,
    ...processCreateParams(params)
  });
};
var ZodBigInt = class _ZodBigInt extends ZodType {
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
  }
  _parse(input) {
    if (this._def.coerce) {
      try {
        input.data = BigInt(input.data);
      } catch {
        return this._getInvalidInput(input);
      }
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.bigint) {
      return this._getInvalidInput(input);
    }
    let ctx = void 0;
    const status = new ParseStatus();
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            type: "bigint",
            minimum: check.value,
            inclusive: check.inclusive,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            type: "bigint",
            maximum: check.value,
            inclusive: check.inclusive,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (input.data % check.value !== BigInt(0)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _getInvalidInput(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.bigint,
      received: ctx.parsedType
    });
    return INVALID;
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new _ZodBigInt({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message)
        }
      ]
    });
  }
  _addCheck(check) {
    return new _ZodBigInt({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message)
    });
  }
  get minValue() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxValue() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
};
ZodBigInt.create = (params) => {
  return new ZodBigInt({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodBigInt,
    coerce: params?.coerce ?? false,
    ...processCreateParams(params)
  });
};
var ZodBoolean = class extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = Boolean(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.boolean) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.boolean,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodBoolean.create = (params) => {
  return new ZodBoolean({
    typeName: ZodFirstPartyTypeKind.ZodBoolean,
    coerce: params?.coerce || false,
    ...processCreateParams(params)
  });
};
var ZodDate = class _ZodDate extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = new Date(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.date) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.date,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    if (Number.isNaN(input.data.getTime())) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_date
      });
      return INVALID;
    }
    const status = new ParseStatus();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.getTime() < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            message: check.message,
            inclusive: true,
            exact: false,
            minimum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        if (input.data.getTime() > check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            message: check.message,
            inclusive: true,
            exact: false,
            maximum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return {
      status: status.value,
      value: new Date(input.data.getTime())
    };
  }
  _addCheck(check) {
    return new _ZodDate({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  min(minDate, message) {
    return this._addCheck({
      kind: "min",
      value: minDate.getTime(),
      message: errorUtil.toString(message)
    });
  }
  max(maxDate, message) {
    return this._addCheck({
      kind: "max",
      value: maxDate.getTime(),
      message: errorUtil.toString(message)
    });
  }
  get minDate() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min != null ? new Date(min) : null;
  }
  get maxDate() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max != null ? new Date(max) : null;
  }
};
ZodDate.create = (params) => {
  return new ZodDate({
    checks: [],
    coerce: params?.coerce || false,
    typeName: ZodFirstPartyTypeKind.ZodDate,
    ...processCreateParams(params)
  });
};
var ZodSymbol = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.symbol) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.symbol,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodSymbol.create = (params) => {
  return new ZodSymbol({
    typeName: ZodFirstPartyTypeKind.ZodSymbol,
    ...processCreateParams(params)
  });
};
var ZodUndefined = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.undefined,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodUndefined.create = (params) => {
  return new ZodUndefined({
    typeName: ZodFirstPartyTypeKind.ZodUndefined,
    ...processCreateParams(params)
  });
};
var ZodNull = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.null) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.null,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodNull.create = (params) => {
  return new ZodNull({
    typeName: ZodFirstPartyTypeKind.ZodNull,
    ...processCreateParams(params)
  });
};
var ZodAny = class extends ZodType {
  constructor() {
    super(...arguments);
    this._any = true;
  }
  _parse(input) {
    return OK(input.data);
  }
};
ZodAny.create = (params) => {
  return new ZodAny({
    typeName: ZodFirstPartyTypeKind.ZodAny,
    ...processCreateParams(params)
  });
};
var ZodUnknown = class extends ZodType {
  constructor() {
    super(...arguments);
    this._unknown = true;
  }
  _parse(input) {
    return OK(input.data);
  }
};
ZodUnknown.create = (params) => {
  return new ZodUnknown({
    typeName: ZodFirstPartyTypeKind.ZodUnknown,
    ...processCreateParams(params)
  });
};
var ZodNever = class extends ZodType {
  _parse(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.never,
      received: ctx.parsedType
    });
    return INVALID;
  }
};
ZodNever.create = (params) => {
  return new ZodNever({
    typeName: ZodFirstPartyTypeKind.ZodNever,
    ...processCreateParams(params)
  });
};
var ZodVoid = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.void,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodVoid.create = (params) => {
  return new ZodVoid({
    typeName: ZodFirstPartyTypeKind.ZodVoid,
    ...processCreateParams(params)
  });
};
var ZodArray = class _ZodArray extends ZodType {
  _parse(input) {
    const { ctx, status } = this._processInputParams(input);
    const def = this._def;
    if (ctx.parsedType !== ZodParsedType.array) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.array,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (def.exactLength !== null) {
      const tooBig = ctx.data.length > def.exactLength.value;
      const tooSmall = ctx.data.length < def.exactLength.value;
      if (tooBig || tooSmall) {
        addIssueToContext(ctx, {
          code: tooBig ? ZodIssueCode.too_big : ZodIssueCode.too_small,
          minimum: tooSmall ? def.exactLength.value : void 0,
          maximum: tooBig ? def.exactLength.value : void 0,
          type: "array",
          inclusive: true,
          exact: true,
          message: def.exactLength.message
        });
        status.dirty();
      }
    }
    if (def.minLength !== null) {
      if (ctx.data.length < def.minLength.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: def.minLength.value,
          type: "array",
          inclusive: true,
          exact: false,
          message: def.minLength.message
        });
        status.dirty();
      }
    }
    if (def.maxLength !== null) {
      if (ctx.data.length > def.maxLength.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: def.maxLength.value,
          type: "array",
          inclusive: true,
          exact: false,
          message: def.maxLength.message
        });
        status.dirty();
      }
    }
    if (ctx.common.async) {
      return Promise.all([...ctx.data].map((item, i) => {
        return def.type._parseAsync(new ParseInputLazyPath(ctx, item, ctx.path, i));
      })).then((result2) => {
        return ParseStatus.mergeArray(status, result2);
      });
    }
    const result = [...ctx.data].map((item, i) => {
      return def.type._parseSync(new ParseInputLazyPath(ctx, item, ctx.path, i));
    });
    return ParseStatus.mergeArray(status, result);
  }
  get element() {
    return this._def.type;
  }
  min(minLength, message) {
    return new _ZodArray({
      ...this._def,
      minLength: { value: minLength, message: errorUtil.toString(message) }
    });
  }
  max(maxLength, message) {
    return new _ZodArray({
      ...this._def,
      maxLength: { value: maxLength, message: errorUtil.toString(message) }
    });
  }
  length(len, message) {
    return new _ZodArray({
      ...this._def,
      exactLength: { value: len, message: errorUtil.toString(message) }
    });
  }
  nonempty(message) {
    return this.min(1, message);
  }
};
ZodArray.create = (schema, params) => {
  return new ZodArray({
    type: schema,
    minLength: null,
    maxLength: null,
    exactLength: null,
    typeName: ZodFirstPartyTypeKind.ZodArray,
    ...processCreateParams(params)
  });
};
function deepPartialify(schema) {
  if (schema instanceof ZodObject) {
    const newShape = {};
    for (const key2 in schema.shape) {
      const fieldSchema = schema.shape[key2];
      newShape[key2] = ZodOptional.create(deepPartialify(fieldSchema));
    }
    return new ZodObject({
      ...schema._def,
      shape: () => newShape
    });
  } else if (schema instanceof ZodArray) {
    return new ZodArray({
      ...schema._def,
      type: deepPartialify(schema.element)
    });
  } else if (schema instanceof ZodOptional) {
    return ZodOptional.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodNullable) {
    return ZodNullable.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodTuple) {
    return ZodTuple.create(schema.items.map((item) => deepPartialify(item)));
  } else {
    return schema;
  }
}
var ZodObject = class _ZodObject extends ZodType {
  constructor() {
    super(...arguments);
    this._cached = null;
    this.nonstrict = this.passthrough;
    this.augment = this.extend;
  }
  _getCached() {
    if (this._cached !== null)
      return this._cached;
    const shape = this._def.shape();
    const keys = util.objectKeys(shape);
    this._cached = { shape, keys };
    return this._cached;
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.object) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    const { status, ctx } = this._processInputParams(input);
    const { shape, keys: shapeKeys } = this._getCached();
    const extraKeys = [];
    if (!(this._def.catchall instanceof ZodNever && this._def.unknownKeys === "strip")) {
      for (const key2 in ctx.data) {
        if (!shapeKeys.includes(key2)) {
          extraKeys.push(key2);
        }
      }
    }
    const pairs = [];
    for (const key2 of shapeKeys) {
      const keyValidator = shape[key2];
      const value = ctx.data[key2];
      pairs.push({
        key: { status: "valid", value: key2 },
        value: keyValidator._parse(new ParseInputLazyPath(ctx, value, ctx.path, key2)),
        alwaysSet: key2 in ctx.data
      });
    }
    if (this._def.catchall instanceof ZodNever) {
      const unknownKeys = this._def.unknownKeys;
      if (unknownKeys === "passthrough") {
        for (const key2 of extraKeys) {
          pairs.push({
            key: { status: "valid", value: key2 },
            value: { status: "valid", value: ctx.data[key2] }
          });
        }
      } else if (unknownKeys === "strict") {
        if (extraKeys.length > 0) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.unrecognized_keys,
            keys: extraKeys
          });
          status.dirty();
        }
      } else if (unknownKeys === "strip") {
      } else {
        throw new Error(`Internal ZodObject error: invalid unknownKeys value.`);
      }
    } else {
      const catchall = this._def.catchall;
      for (const key2 of extraKeys) {
        const value = ctx.data[key2];
        pairs.push({
          key: { status: "valid", value: key2 },
          value: catchall._parse(
            new ParseInputLazyPath(ctx, value, ctx.path, key2)
            //, ctx.child(key), value, getParsedType(value)
          ),
          alwaysSet: key2 in ctx.data
        });
      }
    }
    if (ctx.common.async) {
      return Promise.resolve().then(async () => {
        const syncPairs = [];
        for (const pair of pairs) {
          const key2 = await pair.key;
          const value = await pair.value;
          syncPairs.push({
            key: key2,
            value,
            alwaysSet: pair.alwaysSet
          });
        }
        return syncPairs;
      }).then((syncPairs) => {
        return ParseStatus.mergeObjectSync(status, syncPairs);
      });
    } else {
      return ParseStatus.mergeObjectSync(status, pairs);
    }
  }
  get shape() {
    return this._def.shape();
  }
  strict(message) {
    errorUtil.errToObj;
    return new _ZodObject({
      ...this._def,
      unknownKeys: "strict",
      ...message !== void 0 ? {
        errorMap: (issue, ctx) => {
          const defaultError = this._def.errorMap?.(issue, ctx).message ?? ctx.defaultError;
          if (issue.code === "unrecognized_keys")
            return {
              message: errorUtil.errToObj(message).message ?? defaultError
            };
          return {
            message: defaultError
          };
        }
      } : {}
    });
  }
  strip() {
    return new _ZodObject({
      ...this._def,
      unknownKeys: "strip"
    });
  }
  passthrough() {
    return new _ZodObject({
      ...this._def,
      unknownKeys: "passthrough"
    });
  }
  // const AugmentFactory =
  //   <Def extends ZodObjectDef>(def: Def) =>
  //   <Augmentation extends ZodRawShape>(
  //     augmentation: Augmentation
  //   ): ZodObject<
  //     extendShape<ReturnType<Def["shape"]>, Augmentation>,
  //     Def["unknownKeys"],
  //     Def["catchall"]
  //   > => {
  //     return new ZodObject({
  //       ...def,
  //       shape: () => ({
  //         ...def.shape(),
  //         ...augmentation,
  //       }),
  //     }) as any;
  //   };
  extend(augmentation) {
    return new _ZodObject({
      ...this._def,
      shape: () => ({
        ...this._def.shape(),
        ...augmentation
      })
    });
  }
  /**
   * Prior to zod@1.0.12 there was a bug in the
   * inferred type of merged objects. Please
   * upgrade if you are experiencing issues.
   */
  merge(merging) {
    const merged = new _ZodObject({
      unknownKeys: merging._def.unknownKeys,
      catchall: merging._def.catchall,
      shape: () => ({
        ...this._def.shape(),
        ...merging._def.shape()
      }),
      typeName: ZodFirstPartyTypeKind.ZodObject
    });
    return merged;
  }
  // merge<
  //   Incoming extends AnyZodObject,
  //   Augmentation extends Incoming["shape"],
  //   NewOutput extends {
  //     [k in keyof Augmentation | keyof Output]: k extends keyof Augmentation
  //       ? Augmentation[k]["_output"]
  //       : k extends keyof Output
  //       ? Output[k]
  //       : never;
  //   },
  //   NewInput extends {
  //     [k in keyof Augmentation | keyof Input]: k extends keyof Augmentation
  //       ? Augmentation[k]["_input"]
  //       : k extends keyof Input
  //       ? Input[k]
  //       : never;
  //   }
  // >(
  //   merging: Incoming
  // ): ZodObject<
  //   extendShape<T, ReturnType<Incoming["_def"]["shape"]>>,
  //   Incoming["_def"]["unknownKeys"],
  //   Incoming["_def"]["catchall"],
  //   NewOutput,
  //   NewInput
  // > {
  //   const merged: any = new ZodObject({
  //     unknownKeys: merging._def.unknownKeys,
  //     catchall: merging._def.catchall,
  //     shape: () =>
  //       objectUtil.mergeShapes(this._def.shape(), merging._def.shape()),
  //     typeName: ZodFirstPartyTypeKind.ZodObject,
  //   }) as any;
  //   return merged;
  // }
  setKey(key2, schema) {
    return this.augment({ [key2]: schema });
  }
  // merge<Incoming extends AnyZodObject>(
  //   merging: Incoming
  // ): //ZodObject<T & Incoming["_shape"], UnknownKeys, Catchall> = (merging) => {
  // ZodObject<
  //   extendShape<T, ReturnType<Incoming["_def"]["shape"]>>,
  //   Incoming["_def"]["unknownKeys"],
  //   Incoming["_def"]["catchall"]
  // > {
  //   // const mergedShape = objectUtil.mergeShapes(
  //   //   this._def.shape(),
  //   //   merging._def.shape()
  //   // );
  //   const merged: any = new ZodObject({
  //     unknownKeys: merging._def.unknownKeys,
  //     catchall: merging._def.catchall,
  //     shape: () =>
  //       objectUtil.mergeShapes(this._def.shape(), merging._def.shape()),
  //     typeName: ZodFirstPartyTypeKind.ZodObject,
  //   }) as any;
  //   return merged;
  // }
  catchall(index) {
    return new _ZodObject({
      ...this._def,
      catchall: index
    });
  }
  pick(mask) {
    const shape = {};
    for (const key2 of util.objectKeys(mask)) {
      if (mask[key2] && this.shape[key2]) {
        shape[key2] = this.shape[key2];
      }
    }
    return new _ZodObject({
      ...this._def,
      shape: () => shape
    });
  }
  omit(mask) {
    const shape = {};
    for (const key2 of util.objectKeys(this.shape)) {
      if (!mask[key2]) {
        shape[key2] = this.shape[key2];
      }
    }
    return new _ZodObject({
      ...this._def,
      shape: () => shape
    });
  }
  /**
   * @deprecated
   */
  deepPartial() {
    return deepPartialify(this);
  }
  partial(mask) {
    const newShape = {};
    for (const key2 of util.objectKeys(this.shape)) {
      const fieldSchema = this.shape[key2];
      if (mask && !mask[key2]) {
        newShape[key2] = fieldSchema;
      } else {
        newShape[key2] = fieldSchema.optional();
      }
    }
    return new _ZodObject({
      ...this._def,
      shape: () => newShape
    });
  }
  required(mask) {
    const newShape = {};
    for (const key2 of util.objectKeys(this.shape)) {
      if (mask && !mask[key2]) {
        newShape[key2] = this.shape[key2];
      } else {
        const fieldSchema = this.shape[key2];
        let newField = fieldSchema;
        while (newField instanceof ZodOptional) {
          newField = newField._def.innerType;
        }
        newShape[key2] = newField;
      }
    }
    return new _ZodObject({
      ...this._def,
      shape: () => newShape
    });
  }
  keyof() {
    return createZodEnum(util.objectKeys(this.shape));
  }
};
ZodObject.create = (shape, params) => {
  return new ZodObject({
    shape: () => shape,
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.strictCreate = (shape, params) => {
  return new ZodObject({
    shape: () => shape,
    unknownKeys: "strict",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.lazycreate = (shape, params) => {
  return new ZodObject({
    shape,
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
var ZodUnion = class extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const options = this._def.options;
    function handleResults(results) {
      for (const result of results) {
        if (result.result.status === "valid") {
          return result.result;
        }
      }
      for (const result of results) {
        if (result.result.status === "dirty") {
          ctx.common.issues.push(...result.ctx.common.issues);
          return result.result;
        }
      }
      const unionErrors = results.map((result) => new ZodError(result.ctx.common.issues));
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union,
        unionErrors
      });
      return INVALID;
    }
    if (ctx.common.async) {
      return Promise.all(options.map(async (option) => {
        const childCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          },
          parent: null
        };
        return {
          result: await option._parseAsync({
            data: ctx.data,
            path: ctx.path,
            parent: childCtx
          }),
          ctx: childCtx
        };
      })).then(handleResults);
    } else {
      let dirty = void 0;
      const issues = [];
      for (const option of options) {
        const childCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          },
          parent: null
        };
        const result = option._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: childCtx
        });
        if (result.status === "valid") {
          return result;
        } else if (result.status === "dirty" && !dirty) {
          dirty = { result, ctx: childCtx };
        }
        if (childCtx.common.issues.length) {
          issues.push(childCtx.common.issues);
        }
      }
      if (dirty) {
        ctx.common.issues.push(...dirty.ctx.common.issues);
        return dirty.result;
      }
      const unionErrors = issues.map((issues2) => new ZodError(issues2));
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union,
        unionErrors
      });
      return INVALID;
    }
  }
  get options() {
    return this._def.options;
  }
};
ZodUnion.create = (types, params) => {
  return new ZodUnion({
    options: types,
    typeName: ZodFirstPartyTypeKind.ZodUnion,
    ...processCreateParams(params)
  });
};
var getDiscriminator = (type) => {
  if (type instanceof ZodLazy) {
    return getDiscriminator(type.schema);
  } else if (type instanceof ZodEffects) {
    return getDiscriminator(type.innerType());
  } else if (type instanceof ZodLiteral) {
    return [type.value];
  } else if (type instanceof ZodEnum) {
    return type.options;
  } else if (type instanceof ZodNativeEnum) {
    return util.objectValues(type.enum);
  } else if (type instanceof ZodDefault) {
    return getDiscriminator(type._def.innerType);
  } else if (type instanceof ZodUndefined) {
    return [void 0];
  } else if (type instanceof ZodNull) {
    return [null];
  } else if (type instanceof ZodOptional) {
    return [void 0, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodNullable) {
    return [null, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodBranded) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodReadonly) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodCatch) {
    return getDiscriminator(type._def.innerType);
  } else {
    return [];
  }
};
var ZodDiscriminatedUnion = class _ZodDiscriminatedUnion extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.object) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const discriminator = this.discriminator;
    const discriminatorValue = ctx.data[discriminator];
    const option = this.optionsMap.get(discriminatorValue);
    if (!option) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union_discriminator,
        options: Array.from(this.optionsMap.keys()),
        path: [discriminator]
      });
      return INVALID;
    }
    if (ctx.common.async) {
      return option._parseAsync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
    } else {
      return option._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
    }
  }
  get discriminator() {
    return this._def.discriminator;
  }
  get options() {
    return this._def.options;
  }
  get optionsMap() {
    return this._def.optionsMap;
  }
  /**
   * The constructor of the discriminated union schema. Its behaviour is very similar to that of the normal z.union() constructor.
   * However, it only allows a union of objects, all of which need to share a discriminator property. This property must
   * have a different value for each object in the union.
   * @param discriminator the name of the discriminator property
   * @param types an array of object schemas
   * @param params
   */
  static create(discriminator, options, params) {
    const optionsMap = /* @__PURE__ */ new Map();
    for (const type of options) {
      const discriminatorValues = getDiscriminator(type.shape[discriminator]);
      if (!discriminatorValues.length) {
        throw new Error(`A discriminator value for key \`${discriminator}\` could not be extracted from all schema options`);
      }
      for (const value of discriminatorValues) {
        if (optionsMap.has(value)) {
          throw new Error(`Discriminator property ${String(discriminator)} has duplicate value ${String(value)}`);
        }
        optionsMap.set(value, type);
      }
    }
    return new _ZodDiscriminatedUnion({
      typeName: ZodFirstPartyTypeKind.ZodDiscriminatedUnion,
      discriminator,
      options,
      optionsMap,
      ...processCreateParams(params)
    });
  }
};
function mergeValues(a, b) {
  const aType = getParsedType(a);
  const bType = getParsedType(b);
  if (a === b) {
    return { valid: true, data: a };
  } else if (aType === ZodParsedType.object && bType === ZodParsedType.object) {
    const bKeys = util.objectKeys(b);
    const sharedKeys = util.objectKeys(a).filter((key2) => bKeys.indexOf(key2) !== -1);
    const newObj = { ...a, ...b };
    for (const key2 of sharedKeys) {
      const sharedValue = mergeValues(a[key2], b[key2]);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newObj[key2] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  } else if (aType === ZodParsedType.array && bType === ZodParsedType.array) {
    if (a.length !== b.length) {
      return { valid: false };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  } else if (aType === ZodParsedType.date && bType === ZodParsedType.date && +a === +b) {
    return { valid: true, data: a };
  } else {
    return { valid: false };
  }
}
var ZodIntersection = class extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const handleParsed = (parsedLeft, parsedRight) => {
      if (isAborted(parsedLeft) || isAborted(parsedRight)) {
        return INVALID;
      }
      const merged = mergeValues(parsedLeft.value, parsedRight.value);
      if (!merged.valid) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_intersection_types
        });
        return INVALID;
      }
      if (isDirty(parsedLeft) || isDirty(parsedRight)) {
        status.dirty();
      }
      return { status: status.value, value: merged.data };
    };
    if (ctx.common.async) {
      return Promise.all([
        this._def.left._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        }),
        this._def.right._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        })
      ]).then(([left, right]) => handleParsed(left, right));
    } else {
      return handleParsed(this._def.left._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      }), this._def.right._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      }));
    }
  }
};
ZodIntersection.create = (left, right, params) => {
  return new ZodIntersection({
    left,
    right,
    typeName: ZodFirstPartyTypeKind.ZodIntersection,
    ...processCreateParams(params)
  });
};
var ZodTuple = class _ZodTuple extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.array) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.array,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (ctx.data.length < this._def.items.length) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.too_small,
        minimum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      return INVALID;
    }
    const rest = this._def.rest;
    if (!rest && ctx.data.length > this._def.items.length) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.too_big,
        maximum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      status.dirty();
    }
    const items = [...ctx.data].map((item, itemIndex) => {
      const schema = this._def.items[itemIndex] || this._def.rest;
      if (!schema)
        return null;
      return schema._parse(new ParseInputLazyPath(ctx, item, ctx.path, itemIndex));
    }).filter((x) => !!x);
    if (ctx.common.async) {
      return Promise.all(items).then((results) => {
        return ParseStatus.mergeArray(status, results);
      });
    } else {
      return ParseStatus.mergeArray(status, items);
    }
  }
  get items() {
    return this._def.items;
  }
  rest(rest) {
    return new _ZodTuple({
      ...this._def,
      rest
    });
  }
};
ZodTuple.create = (schemas, params) => {
  if (!Array.isArray(schemas)) {
    throw new Error("You must pass an array of schemas to z.tuple([ ... ])");
  }
  return new ZodTuple({
    items: schemas,
    typeName: ZodFirstPartyTypeKind.ZodTuple,
    rest: null,
    ...processCreateParams(params)
  });
};
var ZodRecord = class _ZodRecord extends ZodType {
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.object) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const pairs = [];
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    for (const key2 in ctx.data) {
      pairs.push({
        key: keyType._parse(new ParseInputLazyPath(ctx, key2, ctx.path, key2)),
        value: valueType._parse(new ParseInputLazyPath(ctx, ctx.data[key2], ctx.path, key2)),
        alwaysSet: key2 in ctx.data
      });
    }
    if (ctx.common.async) {
      return ParseStatus.mergeObjectAsync(status, pairs);
    } else {
      return ParseStatus.mergeObjectSync(status, pairs);
    }
  }
  get element() {
    return this._def.valueType;
  }
  static create(first, second, third) {
    if (second instanceof ZodType) {
      return new _ZodRecord({
        keyType: first,
        valueType: second,
        typeName: ZodFirstPartyTypeKind.ZodRecord,
        ...processCreateParams(third)
      });
    }
    return new _ZodRecord({
      keyType: ZodString.create(),
      valueType: first,
      typeName: ZodFirstPartyTypeKind.ZodRecord,
      ...processCreateParams(second)
    });
  }
};
var ZodMap = class extends ZodType {
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.map) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.map,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    const pairs = [...ctx.data.entries()].map(([key2, value], index) => {
      return {
        key: keyType._parse(new ParseInputLazyPath(ctx, key2, ctx.path, [index, "key"])),
        value: valueType._parse(new ParseInputLazyPath(ctx, value, ctx.path, [index, "value"]))
      };
    });
    if (ctx.common.async) {
      const finalMap = /* @__PURE__ */ new Map();
      return Promise.resolve().then(async () => {
        for (const pair of pairs) {
          const key2 = await pair.key;
          const value = await pair.value;
          if (key2.status === "aborted" || value.status === "aborted") {
            return INVALID;
          }
          if (key2.status === "dirty" || value.status === "dirty") {
            status.dirty();
          }
          finalMap.set(key2.value, value.value);
        }
        return { status: status.value, value: finalMap };
      });
    } else {
      const finalMap = /* @__PURE__ */ new Map();
      for (const pair of pairs) {
        const key2 = pair.key;
        const value = pair.value;
        if (key2.status === "aborted" || value.status === "aborted") {
          return INVALID;
        }
        if (key2.status === "dirty" || value.status === "dirty") {
          status.dirty();
        }
        finalMap.set(key2.value, value.value);
      }
      return { status: status.value, value: finalMap };
    }
  }
};
ZodMap.create = (keyType, valueType, params) => {
  return new ZodMap({
    valueType,
    keyType,
    typeName: ZodFirstPartyTypeKind.ZodMap,
    ...processCreateParams(params)
  });
};
var ZodSet = class _ZodSet extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.set) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.set,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const def = this._def;
    if (def.minSize !== null) {
      if (ctx.data.size < def.minSize.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: def.minSize.value,
          type: "set",
          inclusive: true,
          exact: false,
          message: def.minSize.message
        });
        status.dirty();
      }
    }
    if (def.maxSize !== null) {
      if (ctx.data.size > def.maxSize.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: def.maxSize.value,
          type: "set",
          inclusive: true,
          exact: false,
          message: def.maxSize.message
        });
        status.dirty();
      }
    }
    const valueType = this._def.valueType;
    function finalizeSet(elements2) {
      const parsedSet = /* @__PURE__ */ new Set();
      for (const element of elements2) {
        if (element.status === "aborted")
          return INVALID;
        if (element.status === "dirty")
          status.dirty();
        parsedSet.add(element.value);
      }
      return { status: status.value, value: parsedSet };
    }
    const elements = [...ctx.data.values()].map((item, i) => valueType._parse(new ParseInputLazyPath(ctx, item, ctx.path, i)));
    if (ctx.common.async) {
      return Promise.all(elements).then((elements2) => finalizeSet(elements2));
    } else {
      return finalizeSet(elements);
    }
  }
  min(minSize, message) {
    return new _ZodSet({
      ...this._def,
      minSize: { value: minSize, message: errorUtil.toString(message) }
    });
  }
  max(maxSize, message) {
    return new _ZodSet({
      ...this._def,
      maxSize: { value: maxSize, message: errorUtil.toString(message) }
    });
  }
  size(size, message) {
    return this.min(size, message).max(size, message);
  }
  nonempty(message) {
    return this.min(1, message);
  }
};
ZodSet.create = (valueType, params) => {
  return new ZodSet({
    valueType,
    minSize: null,
    maxSize: null,
    typeName: ZodFirstPartyTypeKind.ZodSet,
    ...processCreateParams(params)
  });
};
var ZodFunction = class _ZodFunction extends ZodType {
  constructor() {
    super(...arguments);
    this.validate = this.implement;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.function) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.function,
        received: ctx.parsedType
      });
      return INVALID;
    }
    function makeArgsIssue(args, error) {
      return makeIssue({
        data: args,
        path: ctx.path,
        errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode.invalid_arguments,
          argumentsError: error
        }
      });
    }
    function makeReturnsIssue(returns, error) {
      return makeIssue({
        data: returns,
        path: ctx.path,
        errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode.invalid_return_type,
          returnTypeError: error
        }
      });
    }
    const params = { errorMap: ctx.common.contextualErrorMap };
    const fn = ctx.data;
    if (this._def.returns instanceof ZodPromise) {
      const me = this;
      return OK(async function(...args) {
        const error = new ZodError([]);
        const parsedArgs = await me._def.args.parseAsync(args, params).catch((e) => {
          error.addIssue(makeArgsIssue(args, e));
          throw error;
        });
        const result = await Reflect.apply(fn, this, parsedArgs);
        const parsedReturns = await me._def.returns._def.type.parseAsync(result, params).catch((e) => {
          error.addIssue(makeReturnsIssue(result, e));
          throw error;
        });
        return parsedReturns;
      });
    } else {
      const me = this;
      return OK(function(...args) {
        const parsedArgs = me._def.args.safeParse(args, params);
        if (!parsedArgs.success) {
          throw new ZodError([makeArgsIssue(args, parsedArgs.error)]);
        }
        const result = Reflect.apply(fn, this, parsedArgs.data);
        const parsedReturns = me._def.returns.safeParse(result, params);
        if (!parsedReturns.success) {
          throw new ZodError([makeReturnsIssue(result, parsedReturns.error)]);
        }
        return parsedReturns.data;
      });
    }
  }
  parameters() {
    return this._def.args;
  }
  returnType() {
    return this._def.returns;
  }
  args(...items) {
    return new _ZodFunction({
      ...this._def,
      args: ZodTuple.create(items).rest(ZodUnknown.create())
    });
  }
  returns(returnType) {
    return new _ZodFunction({
      ...this._def,
      returns: returnType
    });
  }
  implement(func) {
    const validatedFunc = this.parse(func);
    return validatedFunc;
  }
  strictImplement(func) {
    const validatedFunc = this.parse(func);
    return validatedFunc;
  }
  static create(args, returns, params) {
    return new _ZodFunction({
      args: args ? args : ZodTuple.create([]).rest(ZodUnknown.create()),
      returns: returns || ZodUnknown.create(),
      typeName: ZodFirstPartyTypeKind.ZodFunction,
      ...processCreateParams(params)
    });
  }
};
var ZodLazy = class extends ZodType {
  get schema() {
    return this._def.getter();
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const lazySchema = this._def.getter();
    return lazySchema._parse({ data: ctx.data, path: ctx.path, parent: ctx });
  }
};
ZodLazy.create = (getter, params) => {
  return new ZodLazy({
    getter,
    typeName: ZodFirstPartyTypeKind.ZodLazy,
    ...processCreateParams(params)
  });
};
var ZodLiteral = class extends ZodType {
  _parse(input) {
    if (input.data !== this._def.value) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_literal,
        expected: this._def.value
      });
      return INVALID;
    }
    return { status: "valid", value: input.data };
  }
  get value() {
    return this._def.value;
  }
};
ZodLiteral.create = (value, params) => {
  return new ZodLiteral({
    value,
    typeName: ZodFirstPartyTypeKind.ZodLiteral,
    ...processCreateParams(params)
  });
};
function createZodEnum(values, params) {
  return new ZodEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodEnum,
    ...processCreateParams(params)
  });
}
var ZodEnum = class _ZodEnum extends ZodType {
  _parse(input) {
    if (typeof input.data !== "string") {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        expected: util.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode.invalid_type
      });
      return INVALID;
    }
    if (!this._cache) {
      this._cache = new Set(this._def.values);
    }
    if (!this._cache.has(input.data)) {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input.data);
  }
  get options() {
    return this._def.values;
  }
  get enum() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  get Values() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  get Enum() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  extract(values, newDef = this._def) {
    return _ZodEnum.create(values, {
      ...this._def,
      ...newDef
    });
  }
  exclude(values, newDef = this._def) {
    return _ZodEnum.create(this.options.filter((opt) => !values.includes(opt)), {
      ...this._def,
      ...newDef
    });
  }
};
ZodEnum.create = createZodEnum;
var ZodNativeEnum = class extends ZodType {
  _parse(input) {
    const nativeEnumValues = util.getValidEnumValues(this._def.values);
    const ctx = this._getOrReturnCtx(input);
    if (ctx.parsedType !== ZodParsedType.string && ctx.parsedType !== ZodParsedType.number) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        expected: util.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode.invalid_type
      });
      return INVALID;
    }
    if (!this._cache) {
      this._cache = new Set(util.getValidEnumValues(this._def.values));
    }
    if (!this._cache.has(input.data)) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input.data);
  }
  get enum() {
    return this._def.values;
  }
};
ZodNativeEnum.create = (values, params) => {
  return new ZodNativeEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodNativeEnum,
    ...processCreateParams(params)
  });
};
var ZodPromise = class extends ZodType {
  unwrap() {
    return this._def.type;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.promise && ctx.common.async === false) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.promise,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const promisified = ctx.parsedType === ZodParsedType.promise ? ctx.data : Promise.resolve(ctx.data);
    return OK(promisified.then((data) => {
      return this._def.type.parseAsync(data, {
        path: ctx.path,
        errorMap: ctx.common.contextualErrorMap
      });
    }));
  }
};
ZodPromise.create = (schema, params) => {
  return new ZodPromise({
    type: schema,
    typeName: ZodFirstPartyTypeKind.ZodPromise,
    ...processCreateParams(params)
  });
};
var ZodEffects = class extends ZodType {
  innerType() {
    return this._def.schema;
  }
  sourceType() {
    return this._def.schema._def.typeName === ZodFirstPartyTypeKind.ZodEffects ? this._def.schema.sourceType() : this._def.schema;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const effect = this._def.effect || null;
    const checkCtx = {
      addIssue: (arg) => {
        addIssueToContext(ctx, arg);
        if (arg.fatal) {
          status.abort();
        } else {
          status.dirty();
        }
      },
      get path() {
        return ctx.path;
      }
    };
    checkCtx.addIssue = checkCtx.addIssue.bind(checkCtx);
    if (effect.type === "preprocess") {
      const processed = effect.transform(ctx.data, checkCtx);
      if (ctx.common.async) {
        return Promise.resolve(processed).then(async (processed2) => {
          if (status.value === "aborted")
            return INVALID;
          const result = await this._def.schema._parseAsync({
            data: processed2,
            path: ctx.path,
            parent: ctx
          });
          if (result.status === "aborted")
            return INVALID;
          if (result.status === "dirty")
            return DIRTY(result.value);
          if (status.value === "dirty")
            return DIRTY(result.value);
          return result;
        });
      } else {
        if (status.value === "aborted")
          return INVALID;
        const result = this._def.schema._parseSync({
          data: processed,
          path: ctx.path,
          parent: ctx
        });
        if (result.status === "aborted")
          return INVALID;
        if (result.status === "dirty")
          return DIRTY(result.value);
        if (status.value === "dirty")
          return DIRTY(result.value);
        return result;
      }
    }
    if (effect.type === "refinement") {
      const executeRefinement = (acc) => {
        const result = effect.refinement(acc, checkCtx);
        if (ctx.common.async) {
          return Promise.resolve(result);
        }
        if (result instanceof Promise) {
          throw new Error("Async refinement encountered during synchronous parse operation. Use .parseAsync instead.");
        }
        return acc;
      };
      if (ctx.common.async === false) {
        const inner = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inner.status === "aborted")
          return INVALID;
        if (inner.status === "dirty")
          status.dirty();
        executeRefinement(inner.value);
        return { status: status.value, value: inner.value };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((inner) => {
          if (inner.status === "aborted")
            return INVALID;
          if (inner.status === "dirty")
            status.dirty();
          return executeRefinement(inner.value).then(() => {
            return { status: status.value, value: inner.value };
          });
        });
      }
    }
    if (effect.type === "transform") {
      if (ctx.common.async === false) {
        const base = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (!isValid(base))
          return INVALID;
        const result = effect.transform(base.value, checkCtx);
        if (result instanceof Promise) {
          throw new Error(`Asynchronous transform encountered during synchronous parse operation. Use .parseAsync instead.`);
        }
        return { status: status.value, value: result };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((base) => {
          if (!isValid(base))
            return INVALID;
          return Promise.resolve(effect.transform(base.value, checkCtx)).then((result) => ({
            status: status.value,
            value: result
          }));
        });
      }
    }
    util.assertNever(effect);
  }
};
ZodEffects.create = (schema, effect, params) => {
  return new ZodEffects({
    schema,
    typeName: ZodFirstPartyTypeKind.ZodEffects,
    effect,
    ...processCreateParams(params)
  });
};
ZodEffects.createWithPreprocess = (preprocess, schema, params) => {
  return new ZodEffects({
    schema,
    effect: { type: "preprocess", transform: preprocess },
    typeName: ZodFirstPartyTypeKind.ZodEffects,
    ...processCreateParams(params)
  });
};
var ZodOptional = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType.undefined) {
      return OK(void 0);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodOptional.create = (type, params) => {
  return new ZodOptional({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodOptional,
    ...processCreateParams(params)
  });
};
var ZodNullable = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType.null) {
      return OK(null);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodNullable.create = (type, params) => {
  return new ZodNullable({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodNullable,
    ...processCreateParams(params)
  });
};
var ZodDefault = class extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    let data = ctx.data;
    if (ctx.parsedType === ZodParsedType.undefined) {
      data = this._def.defaultValue();
    }
    return this._def.innerType._parse({
      data,
      path: ctx.path,
      parent: ctx
    });
  }
  removeDefault() {
    return this._def.innerType;
  }
};
ZodDefault.create = (type, params) => {
  return new ZodDefault({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodDefault,
    defaultValue: typeof params.default === "function" ? params.default : () => params.default,
    ...processCreateParams(params)
  });
};
var ZodCatch = class extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const newCtx = {
      ...ctx,
      common: {
        ...ctx.common,
        issues: []
      }
    };
    const result = this._def.innerType._parse({
      data: newCtx.data,
      path: newCtx.path,
      parent: {
        ...newCtx
      }
    });
    if (isAsync(result)) {
      return result.then((result2) => {
        return {
          status: "valid",
          value: result2.status === "valid" ? result2.value : this._def.catchValue({
            get error() {
              return new ZodError(newCtx.common.issues);
            },
            input: newCtx.data
          })
        };
      });
    } else {
      return {
        status: "valid",
        value: result.status === "valid" ? result.value : this._def.catchValue({
          get error() {
            return new ZodError(newCtx.common.issues);
          },
          input: newCtx.data
        })
      };
    }
  }
  removeCatch() {
    return this._def.innerType;
  }
};
ZodCatch.create = (type, params) => {
  return new ZodCatch({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodCatch,
    catchValue: typeof params.catch === "function" ? params.catch : () => params.catch,
    ...processCreateParams(params)
  });
};
var ZodNaN = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.nan) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.nan,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return { status: "valid", value: input.data };
  }
};
ZodNaN.create = (params) => {
  return new ZodNaN({
    typeName: ZodFirstPartyTypeKind.ZodNaN,
    ...processCreateParams(params)
  });
};
var BRAND = /* @__PURE__ */ Symbol("zod_brand");
var ZodBranded = class extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const data = ctx.data;
    return this._def.type._parse({
      data,
      path: ctx.path,
      parent: ctx
    });
  }
  unwrap() {
    return this._def.type;
  }
};
var ZodPipeline = class _ZodPipeline extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.common.async) {
      const handleAsync = async () => {
        const inResult = await this._def.in._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inResult.status === "aborted")
          return INVALID;
        if (inResult.status === "dirty") {
          status.dirty();
          return DIRTY(inResult.value);
        } else {
          return this._def.out._parseAsync({
            data: inResult.value,
            path: ctx.path,
            parent: ctx
          });
        }
      };
      return handleAsync();
    } else {
      const inResult = this._def.in._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
      if (inResult.status === "aborted")
        return INVALID;
      if (inResult.status === "dirty") {
        status.dirty();
        return {
          status: "dirty",
          value: inResult.value
        };
      } else {
        return this._def.out._parseSync({
          data: inResult.value,
          path: ctx.path,
          parent: ctx
        });
      }
    }
  }
  static create(a, b) {
    return new _ZodPipeline({
      in: a,
      out: b,
      typeName: ZodFirstPartyTypeKind.ZodPipeline
    });
  }
};
var ZodReadonly = class extends ZodType {
  _parse(input) {
    const result = this._def.innerType._parse(input);
    const freeze = (data) => {
      if (isValid(data)) {
        data.value = Object.freeze(data.value);
      }
      return data;
    };
    return isAsync(result) ? result.then((data) => freeze(data)) : freeze(result);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodReadonly.create = (type, params) => {
  return new ZodReadonly({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodReadonly,
    ...processCreateParams(params)
  });
};
function cleanParams(params, data) {
  const p = typeof params === "function" ? params(data) : typeof params === "string" ? { message: params } : params;
  const p2 = typeof p === "string" ? { message: p } : p;
  return p2;
}
function custom(check, _params = {}, fatal) {
  if (check)
    return ZodAny.create().superRefine((data, ctx) => {
      const r = check(data);
      if (r instanceof Promise) {
        return r.then((r2) => {
          if (!r2) {
            const params = cleanParams(_params, data);
            const _fatal = params.fatal ?? fatal ?? true;
            ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
          }
        });
      }
      if (!r) {
        const params = cleanParams(_params, data);
        const _fatal = params.fatal ?? fatal ?? true;
        ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
      }
      return;
    });
  return ZodAny.create();
}
var late = {
  object: ZodObject.lazycreate
};
var ZodFirstPartyTypeKind;
(function(ZodFirstPartyTypeKind2) {
  ZodFirstPartyTypeKind2["ZodString"] = "ZodString";
  ZodFirstPartyTypeKind2["ZodNumber"] = "ZodNumber";
  ZodFirstPartyTypeKind2["ZodNaN"] = "ZodNaN";
  ZodFirstPartyTypeKind2["ZodBigInt"] = "ZodBigInt";
  ZodFirstPartyTypeKind2["ZodBoolean"] = "ZodBoolean";
  ZodFirstPartyTypeKind2["ZodDate"] = "ZodDate";
  ZodFirstPartyTypeKind2["ZodSymbol"] = "ZodSymbol";
  ZodFirstPartyTypeKind2["ZodUndefined"] = "ZodUndefined";
  ZodFirstPartyTypeKind2["ZodNull"] = "ZodNull";
  ZodFirstPartyTypeKind2["ZodAny"] = "ZodAny";
  ZodFirstPartyTypeKind2["ZodUnknown"] = "ZodUnknown";
  ZodFirstPartyTypeKind2["ZodNever"] = "ZodNever";
  ZodFirstPartyTypeKind2["ZodVoid"] = "ZodVoid";
  ZodFirstPartyTypeKind2["ZodArray"] = "ZodArray";
  ZodFirstPartyTypeKind2["ZodObject"] = "ZodObject";
  ZodFirstPartyTypeKind2["ZodUnion"] = "ZodUnion";
  ZodFirstPartyTypeKind2["ZodDiscriminatedUnion"] = "ZodDiscriminatedUnion";
  ZodFirstPartyTypeKind2["ZodIntersection"] = "ZodIntersection";
  ZodFirstPartyTypeKind2["ZodTuple"] = "ZodTuple";
  ZodFirstPartyTypeKind2["ZodRecord"] = "ZodRecord";
  ZodFirstPartyTypeKind2["ZodMap"] = "ZodMap";
  ZodFirstPartyTypeKind2["ZodSet"] = "ZodSet";
  ZodFirstPartyTypeKind2["ZodFunction"] = "ZodFunction";
  ZodFirstPartyTypeKind2["ZodLazy"] = "ZodLazy";
  ZodFirstPartyTypeKind2["ZodLiteral"] = "ZodLiteral";
  ZodFirstPartyTypeKind2["ZodEnum"] = "ZodEnum";
  ZodFirstPartyTypeKind2["ZodEffects"] = "ZodEffects";
  ZodFirstPartyTypeKind2["ZodNativeEnum"] = "ZodNativeEnum";
  ZodFirstPartyTypeKind2["ZodOptional"] = "ZodOptional";
  ZodFirstPartyTypeKind2["ZodNullable"] = "ZodNullable";
  ZodFirstPartyTypeKind2["ZodDefault"] = "ZodDefault";
  ZodFirstPartyTypeKind2["ZodCatch"] = "ZodCatch";
  ZodFirstPartyTypeKind2["ZodPromise"] = "ZodPromise";
  ZodFirstPartyTypeKind2["ZodBranded"] = "ZodBranded";
  ZodFirstPartyTypeKind2["ZodPipeline"] = "ZodPipeline";
  ZodFirstPartyTypeKind2["ZodReadonly"] = "ZodReadonly";
})(ZodFirstPartyTypeKind || (ZodFirstPartyTypeKind = {}));
var instanceOfType = (cls, params = {
  message: `Input not instance of ${cls.name}`
}) => custom((data) => data instanceof cls, params);
var stringType = ZodString.create;
var numberType = ZodNumber.create;
var nanType = ZodNaN.create;
var bigIntType = ZodBigInt.create;
var booleanType = ZodBoolean.create;
var dateType = ZodDate.create;
var symbolType = ZodSymbol.create;
var undefinedType = ZodUndefined.create;
var nullType = ZodNull.create;
var anyType = ZodAny.create;
var unknownType = ZodUnknown.create;
var neverType = ZodNever.create;
var voidType = ZodVoid.create;
var arrayType = ZodArray.create;
var objectType = ZodObject.create;
var strictObjectType = ZodObject.strictCreate;
var unionType = ZodUnion.create;
var discriminatedUnionType = ZodDiscriminatedUnion.create;
var intersectionType = ZodIntersection.create;
var tupleType = ZodTuple.create;
var recordType = ZodRecord.create;
var mapType = ZodMap.create;
var setType = ZodSet.create;
var functionType = ZodFunction.create;
var lazyType = ZodLazy.create;
var literalType = ZodLiteral.create;
var enumType = ZodEnum.create;
var nativeEnumType = ZodNativeEnum.create;
var promiseType = ZodPromise.create;
var effectsType = ZodEffects.create;
var optionalType = ZodOptional.create;
var nullableType = ZodNullable.create;
var preprocessType = ZodEffects.createWithPreprocess;
var pipelineType = ZodPipeline.create;
var ostring = () => stringType().optional();
var onumber = () => numberType().optional();
var oboolean = () => booleanType().optional();
var coerce = {
  string: ((arg) => ZodString.create({ ...arg, coerce: true })),
  number: ((arg) => ZodNumber.create({ ...arg, coerce: true })),
  boolean: ((arg) => ZodBoolean.create({
    ...arg,
    coerce: true
  })),
  bigint: ((arg) => ZodBigInt.create({ ...arg, coerce: true })),
  date: ((arg) => ZodDate.create({ ...arg, coerce: true }))
};
var NEVER = INVALID;

// src/type-guards.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/tsp-view.ts
var viewChildSchema = external_exports.lazy(
  () => external_exports.union([
    external_exports.string(),
    external_exports.object({
      kind: external_exports.string().min(1).describe("Tern TSP kind: col, row, card, text, md, code, diff, tool, table, stats, badge, progress, checklist, chart, spacer, rule, status, empty"),
      props: external_exports.record(external_exports.unknown()).optional().describe("Props for the Tern TSP kind (text/md take {text}; diff takes {text: unifiedDiff} or {oldText,newText}; table takes {cols:[{id,head,grow}], rows:[{id,cells:{colId:val}}]})"),
      children: external_exports.array(viewChildSchema).optional()
    })
  ])
);
var viewSpecSchema = external_exports.union([external_exports.string(), viewChildSchema]);
function diffLines(a, b) {
  const n = a.length, m = b.length;
  if (n * m > 225e4) {
    return [...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)];
  }
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i2 = n - 1; i2 >= 0; i2--) {
    for (let j2 = m - 1; j2 >= 0; j2--) {
      const idx = i2 * width + j2;
      dp[idx] = a[i2] === b[j2] ? dp[(i2 + 1) * width + j2 + 1] + 1 : Math.max(dp[(i2 + 1) * width + j2], dp[i2 * width + j2 + 1]);
    }
  }
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push(` ${a[i]}`);
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      out.push(`-${a[i]}`);
      i++;
    } else {
      out.push(`+${b[j]}`);
      j++;
    }
  }
  while (i < n) out.push(`-${a[i++]}`);
  while (j < m) out.push(`+${b[j++]}`);
  return out;
}
function toUnifiedDiff(oldText, newText, filePath = "file") {
  if (oldText === newText) return "";
  const a = oldText.length ? oldText.replace(/\n$/, "").split("\n") : [];
  const b = newText.length ? newText.replace(/\n$/, "").split("\n") : [];
  const ops = diffLines(a, b);
  let oldLine = 1, newLine = 1;
  const hunkLines = [];
  for (const line of ops) {
    const tag = line[0];
    const body = line.slice(1);
    if (tag === " ") {
      hunkLines.push(` ${body}`);
      oldLine++;
      newLine++;
    } else if (tag === "-") {
      hunkLines.push(`-${body}`);
      oldLine++;
    } else {
      hunkLines.push(`+${body}`);
      newLine++;
    }
  }
  const oldCount = ops.filter((l) => l[0] !== "+").length;
  const newCount = ops.filter((l) => l[0] !== "-").length;
  return [`--- a/${filePath}`, `+++ b/${filePath}`, `@@ -1,${oldCount} +1,${newCount} @@`, ...hunkLines].join("\n");
}
function normalizeNodeProps(kind, props = {}) {
  if (kind === "diff") {
    const out = { ...props };
    if (!out.text && !out.hunks && (typeof out.oldText === "string" || typeof out.newText === "string")) {
      const p = typeof out.path === "string" ? out.path : "file";
      out.text = toUnifiedDiff(typeof out.oldText === "string" ? out.oldText : "", typeof out.newText === "string" ? out.newText : "", p);
      delete out.oldText;
      delete out.newText;
    }
    return out;
  }
  if (kind === "table") {
    const out = { ...props };
    if (!out.cols && Array.isArray(out.columns)) {
      out.cols = out.columns.map((c, i) => {
        if (isRecord(c)) {
          const id = typeof c.id === "string" ? c.id : typeof c.key === "string" ? c.key : `c${i}`;
          const head = c.head ?? c.label ?? c.title ?? id;
          return { id, head, ...typeof c.align === "string" ? { align: c.align } : {}, ...typeof c.grow === "number" || c.grow === true ? { grow: typeof c.grow === "number" ? c.grow : 1 } : {}, ...typeof c.mono === "boolean" ? { mono: c.mono } : {} };
        }
        return { id: `c${i}`, head: String(c) };
      });
      delete out.columns;
    }
    if (Array.isArray(out.rows) && Array.isArray(out.cols)) {
      const cols = out.cols.filter(isRecord);
      out.rows = out.rows.map((r, ri) => {
        if (!isRecord(r)) return r;
        if (isRecord(r.cells) && !Array.isArray(r.cells)) return r;
        const cellsArr = Array.isArray(r.cells) ? r.cells : Array.isArray(r.values) ? r.values : [];
        const cells = {};
        cols.forEach((col, ci) => {
          const id = typeof col.id === "string" ? col.id : `c${ci}`;
          cells[id] = cellsArr[ci];
        });
        return { id: typeof r.id === "string" ? r.id : `r${ri}`, cells };
      });
    }
    return out;
  }
  if ((kind === "text" || kind === "md" || kind === "code" || kind === "ansi") && !props.text && typeof props.content === "string") {
    return { ...props, text: props.content };
  }
  return props;
}
function toTernNode(spec) {
  if (typeof spec === "string") return node("text", { text: spec });
  const kids = (spec.children ?? []).map((c) => toTernNode(c));
  return node(spec.kind, normalizeNodeProps(spec.kind, spec.props ?? {}), kids);
}
function normalizeView(spec, title) {
  if (typeof spec === "string") {
    return node("card", { head: title ?? "CodeBuddy" }, [node("md", { text: spec })]);
  }
  return toTernNode(spec);
}

// src/surface-host.ts
function writeLine(socket, payload) {
  socket.write(`${JSON.stringify(payload)}
`);
}
async function main() {
  const argv = process.argv.slice(2);
  const socketPath = argv[argv.indexOf("--socket") + 1];
  const modeArg = argv.includes("--mode") ? argv[argv.indexOf("--mode") + 1] : "screen";
  const mode = modeArg === "flow" ? "flow" : "screen";
  if (!socketPath) {
    console.error("surface-host: missing --socket");
    process.exit(2);
  }
  let session = null;
  let surface = null;
  let server;
  let shuttingDown = false;
  const shutdown = async (keep = true) => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await surface?.close({ keep });
    } catch {
    }
    try {
      await session?.close();
    } catch {
    }
    try {
      server?.close();
    } catch {
    }
    try {
      unlinkSync(socketPath);
    } catch {
    }
    process.exit(0);
  };
  try {
    session = await connect({ app: "codebuddy" });
    if (session) {
      surface = session.open({ mode, font: "sans", title: "CodeBuddy Canvas", closable: true });
      surface.render(normalizeView({ kind: "card", props: { head: "CodeBuddy Canvas" }, children: [{ kind: "md", props: { text: "Waiting for a native view\u2026" } }] }));
      void (async () => {
        try {
          for await (const input of session) {
            if (input.type === "key" && (input.key.name === "escape" || input.key.name === "c" && input.key.ctrl)) {
              await shutdown(true);
              return;
            }
          }
        } catch {
        }
      })();
    }
  } catch (err) {
    session = null;
    console.error(`TSP connect fallback to plain: ${err instanceof Error ? err.message : String(err)}`);
  }
  const handle = (req, socket) => {
    if (req.cmd === "ping") {
      writeLine(socket, { ok: true, paneId: process.env.TERN_PANE || process.env.TERN_WINDOW_PANE || null, tsp: Boolean(session) });
      socket.end();
      return;
    }
    if (req.cmd === "close") {
      writeLine(socket, { ok: true });
      socket.end();
      void shutdown(true);
      return;
    }
    if (req.cmd === "render" && req.view !== void 0) {
      try {
        const view = normalizeView(req.view, req.title);
        if (surface && !surface.closed) {
          surface.render(view);
          writeLine(socket, { ok: true, tsp: true, paneId: process.env.TERN_PANE || process.env.TERN_WINDOW_PANE || null });
        } else {
          writeLine(socket, { ok: true, tsp: false, plain: plain(view) });
        }
      } catch (err) {
        let fallbackText = "";
        try {
          fallbackText = plain(normalizeView(req.view, req.title));
        } catch {
        }
        writeLine(socket, { ok: false, error: err instanceof Error ? err.message : String(err), plain: fallbackText });
      }
      socket.end();
    }
  };
  server = net.createServer((socket) => {
    let buf = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      buf += chunk;
      const idx = buf.indexOf("\n");
      if (idx >= 0) {
        const line = buf.slice(0, idx);
        buf = "";
        try {
          handle(JSON.parse(line), socket);
        } catch (err) {
          writeLine(socket, { ok: false, error: err instanceof Error ? err.message : String(err) });
          socket.end();
        }
      } else if (buf.length > 4 * 1024 * 1024) {
        socket.destroy();
      }
    });
    socket.on("error", () => {
    });
  });
  try {
    unlinkSync(socketPath);
  } catch {
  }
  server.listen(socketPath, () => {
    try {
      chmodSync(socketPath, 384);
    } catch {
    }
    process.title = "codebuddy-canvas";
  });
  process.on("SIGINT", () => {
    void shutdown(true);
  });
  process.on("SIGTERM", () => {
    void shutdown(false);
  });
}
void main();
