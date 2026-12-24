// Minimal Twig-subset renderer — just enough for FOSSBilling's
// email templates: {{ expr }} with dotted paths, string literals
// with #{...} interpolation, filter chains (default, format_date,
// format_currency, daysleft, length, url, upper, lower, trim, title),
// {% if %}/{% else %}/{% for %} blocks, and {% set name = expr %}
// (single-target only; set-blocks and multi-assign are skipped, as
// before). Anything outside the subset renders as an empty string
// rather than throwing, mirroring how a missing variable behaves in
// the templates' default-guarded style.
//
// R6a: the |url filter's no-__baseUrl fallback uses publicOrigin()
// (FB_PUBLIC_URL / config url) instead of the old hardcoded PHP
// origin — renders without an explicit base must name the Next
// origin now, not dead PHP.

import { publicOrigin } from "./public-url";

type Ctx = Record<string, unknown>;

function lookup(ctx: Ctx, path: string): unknown {
  let cur: unknown = ctx;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function phpDateFormat(format: string, d: Date): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthsFull = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const pad = (n: number) => String(n).padStart(2, "0");
  return format.replace(/Y|m|d|j|M|F|H|i|s/g, (t) => {
    switch (t) {
      case "Y": return String(d.getFullYear());
      case "m": return pad(d.getMonth() + 1);
      case "d": return pad(d.getDate());
      case "j": return String(d.getDate());
      case "M": return months[d.getMonth()];
      case "F": return monthsFull[d.getMonth()];
      case "H": return pad(d.getHours());
      case "i": return pad(d.getMinutes());
      case "s": return pad(d.getSeconds());
      default: return t;
    }
  });
}

export function formatDateValue(v: unknown): string {
  // PHP's format_date is twig/intl-extra: en_US medium format
  // ("Oct 1, 2026" — unpadded day), and an empty/null value means
  // "now" (Twig's date converter), not "". Both proven by capture39
  // (t12_present/t12_absent); the old "M d, Y" + "" rendering was a
  // pre-existing divergence on every format_date use, not just R5c.
  if (v === null || v === undefined || v === "") return phpDateFormat("M j, Y", new Date());
  const d = new Date(String(v).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return String(v);
  return phpDateFormat("M j, Y", d);
}

export function formatDateTimeValue(v: unknown, args: string[] = [], ctx?: Ctx & { __baseUrl?: string; __currencyFormats?: Record<string, string> }): string {
  // D-7: PHP's |format_datetime is twig/intl-extra over an
  // IntlDateFormatter built from config i18n.date_format (MEDIUM)
  // and i18n.time_format (SHORT) in the recipient/config timezone
  // and locale (TwigFactory::configureRendering). Twig's date
  // converter treats null/empty as "now", as formatDateValue does.
  // TS has no per-recipient timezone plumbed through the renderer
  // (the server runs TZ=UTC and the reference config timezone is
  // UTC, so local time matches PHP here); an explicit timezone arg
  // is honored when supplied. Args are positional:
  // (dateFormat, timeFormat, timezone, locale), each a named
  // style ('full'|'long'|'medium'|'short'|'none').
  if (v === null || v === undefined || v === "") {
    const now = new Date();
    return formatDateTimeParts(now, args, ctx);
  }
  const d = new Date(String(v).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return String(v);
  return formatDateTimeParts(d, args, ctx);
}

function intlStyle(name: string | undefined, fallback: "medium" | "short"): "full" | "long" | "medium" | "short" | undefined {
  if (name === undefined) return fallback;
  const n = name.trim().toLowerCase();
  if (n === "none") return undefined;
  if (n === "full" || n === "long" || n === "medium" || n === "short") return n;
  return fallback;
}

function formatDateTimeParts(d: Date, args: string[], ctx?: Ctx & { __baseUrl?: string; __currencyFormats?: Record<string, string> }): string {
  const evalArg = (i: number): string | undefined => {
    if (i >= args.length) return undefined;
    const val = evalTerm(args[i], (ctx ?? {}) as Ctx);
    return val === null || val === undefined ? undefined : String(val);
  };
  const dateStyle = intlStyle(evalArg(0), "medium");
  const timeStyle = intlStyle(evalArg(1), "short");
  const timeZone = evalArg(2);
  const locale = evalArg(3) ?? "en-US";
  const opts: Intl.DateTimeFormatOptions = {};
  if (dateStyle) opts.dateStyle = dateStyle;
  if (timeStyle) opts.timeStyle = timeStyle;
  if (timeZone) opts.timeZone = timeZone;
  let out: string;
  try {
    out = new Intl.DateTimeFormat(locale, opts).format(d);
  } catch {
    out = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(d);
  }
  // PHP's ext-intl/ICU renders a narrow no-break space (U+202F)
  // before the AM/PM marker in en-US output ("12:00\u202fPM");
  // Node's ICU renders a plain space there. Normalize to PHP's
  // byte so queued email content is byte-identical (proven by the
  // live suspension probe: the only content diff was this char).
  if (/^en\b/i.test(locale)) out = out.replace(/ ([AP]M)(?![A-Za-z])/, "\u202F$1");
  return out;
}

// D-6: PHP LegacyExtension::periodTitle -> guest system_period_title
// -> System/Service::getPeriod -> Period::getPredefined titles, else
// Period::getTitle ("Every N unit(s)"). null (LegacyExtension) -> '';
// ''/'0' (Guest period_title) -> '-'. Invalid codes throw in PHP;
// TS returns '-' here, matching the TS guest period_title endpoint
// (system.ts) rather than failing the whole email render.
const PERIOD_TITLES: Record<string, string> = {
  "1W": "Every Week",
  "1M": "Every Month",
  "3M": "Every 3 Months",
  "6M": "Every 6 Months",
  "1Y": "Every Year",
  "2Y": "Every 2 Years",
  "3Y": "Every 3 Years",
  "4Y": "Every 4 Years",
  "5Y": "Every 5 Years",
};

const PERIOD_UNIT_RANGES: Record<string, [number, number, string, string]> = {
  D: [1, 90, "day", "days"],
  W: [1, 52, "week", "weeks"],
  M: [1, 24, "month", "months"],
  Y: [1, 5, "year", "years"],
};

export function periodTitleValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  const code = String(v);
  if (code === "" || code === "0") return "-";
  if (PERIOD_TITLES[code]) return PERIOD_TITLES[code];
  const m = /^(\d+)([DWMY])$/i.exec(code);
  if (!m) return "-";
  const qty = parseInt(m[1], 10);
  const range = PERIOD_UNIT_RANGES[m[2].toUpperCase()];
  if (!range || qty < range[0] || qty > range[1]) return "-";
  return `Every ${qty} ${qty === 1 ? range[2] : range[3]}`;
}

export function formatCurrencyValue(v: unknown, code: string, formats: Record<string, string>): string {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? 0)) || 0;
  const num = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pattern = formats[code];
  if (pattern) return pattern.replace("{amount}", num);
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code || "USD" }).format(n);
  } catch {
    return `${code} ${num}`;
  }
}

const SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", AUD: "$", CAD: "$" };
export function currencySymbol(code: string): string {
  return SYMBOLS[code] ?? code + " ";
}

// D-3: PHP daysleft is intval((strtotime - time()) / 86400) —
// truncation toward zero, NOT ceil: 1.5 days left renders "1".
// (Empty stays "" as before; PHP's null -> 0 is covered by the
// in-tree |default('') guard, which yields "" on both stacks.)
function daysLeft(v: unknown): string {
  if (!v) return "";
  const d = new Date(String(v).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return "";
  const diff = Math.trunc((d.getTime() - Date.now()) / 86400000);
  return String(diff);
}

interface FilterCall { name: string; args: string[] }

function splitTopLevel(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = "", quote: string | null = null;
  for (const ch of s) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
    if (ch === "(" || ch === "{" || ch === "[") depth++;
    if (ch === ")" || ch === "}" || ch === "]") depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function evalTerm(term: string, ctx: Ctx): unknown {
  term = term.trim();
  if ((term.startsWith('"') && term.endsWith('"')) || (term.startsWith("'") && term.endsWith("'"))) {
    const inner = term.slice(1, -1);
    return inner.replace(/#\{([^}]*)\}/g, (_m, expr) => String(evalExpr(expr, ctx) ?? ""));
  }
  if (/^-?\d+(\.\d+)?$/.test(term)) return parseFloat(term);
  if (term === "true") return true;
  if (term === "false") return false;
  if (term.startsWith("{") && term.endsWith("}")) {
    // object literal { 'k': expr, ... } — only values are used by url()
    const obj: Record<string, unknown> = {};
    for (const pair of splitTopLevel(term.slice(1, -1), ",")) {
      const idx = pair.indexOf(":");
      if (idx < 0) continue;
      const key = pair.slice(0, idx).trim().replace(/^['"]|['"]$/g, "");
      obj[key] = evalExpr(pair.slice(idx + 1), ctx);
    }
    return obj;
  }
  if (term.startsWith("[") && term.endsWith("]")) return [];
  return lookup(ctx, term);
}

function parseFilter(s: string): FilterCall & { postfix: string } {
  // A filter part may carry a trailing attribute/index path applied
  // AFTER the filter: ticket.helpdesk|default({}).name,
  // ticket.messages|default([])[0].content. Without this, the whole
  // part failed the old regex and fell through as an unknown filter,
  // rendering "[object Object]" for the Department/messages lines.
  // (Greedy args backtrack to the last ")" that leaves a valid
  // postfix; args containing ")" inside string literals are the one
  // known mis-split shape — not present in-tree.)
  const m = s.trim().match(/^(\w+)\s*(?:\((.*)\))?((?:\.[A-Za-z_]\w*|\[\d+\])*)$/s);
  if (!m) return { name: s.trim(), args: [], postfix: "" };
  return { name: m[1], args: m[2] ? splitTopLevel(m[2], ",").map((a) => a.trim()) : [], postfix: m[3] ?? "" };
}

function applyPostfix(value: unknown, postfix: string): unknown {
  if (!postfix) return value;
  let cur = value;
  const re = /\.([A-Za-z_]\w*)|\[(\d+)\]/g;
  let pm: RegExpExecArray | null;
  while ((pm = re.exec(postfix)) !== null) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[pm[1] ?? pm[2]];
  }
  return cur;
}

// Named-argument lists like url(area: 'client', query: {...})
function parseNamedArgs(args: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of args) {
    const idx = a.indexOf(":");
    if (idx > 0) out[a.slice(0, idx).trim()] = a.slice(idx + 1).trim();
  }
  return out;
}

// Split an expression at the FIRST top-level comparison operator
// (depth-0, outside quotes). Filter chains bind tighter than
// comparisons in Twig, so `a|default('') == 'guest'` splits into
// left "a|default('')" and right "'guest'".
function splitTopLevelComparison(expr: string): { left: string; op: string; right: string } | null {
  let depth = 0, quote: string | null = null;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === "(" || ch === "{" || ch === "[") { depth++; continue; }
    if (ch === ")" || ch === "}" || ch === "]") { depth--; continue; }
    if (depth !== 0) continue;
    const two = expr.slice(i, i + 2);
    if (two === ">=" || two === "<=" || two === "==" || two === "!=") {
      return { left: expr.slice(0, i).trim(), op: two, right: expr.slice(i + 2).trim() };
    }
    if (ch === ">" || ch === "<") {
      return { left: expr.slice(0, i).trim(), op: ch, right: expr.slice(i + 1).trim() };
    }
  }
  return null;
}

export function evalExpr(expr: string, ctx: Ctx & { __baseUrl?: string; __currencyFormats?: Record<string, string> }): unknown {
  // R5c: a set RHS may be a full comparison expression
  // (ticket.author.role|default('') == 'guest'). The old filter-chain
  // code treated "== 'guest'" as part of a filter name, fell through
  // to passthrough, and returned the role STRING — truthy for every
  // role, so guest renders passed by accident and client renders
  // took the guest branch. Comparisons use evalCondition's semantics
  // (string equality for ==/!=, numeric for ordering).
  const cmp = splitTopLevelComparison(expr);
  if (cmp) {
    const l = evalFilterChain(cmp.left, ctx);
    const r = evalFilterChain(cmp.right, ctx);
    switch (cmp.op) {
      case "==": return String(l ?? "") === String(r ?? "");
      case "!=": return String(l ?? "") !== String(r ?? "");
      case ">": return (typeof l === "number" ? l : parseFloat(String(l))) > (typeof r === "number" ? r : parseFloat(String(r)));
      case "<": return (typeof l === "number" ? l : parseFloat(String(l))) < (typeof r === "number" ? r : parseFloat(String(r)));
      case ">=": return (typeof l === "number" ? l : parseFloat(String(l))) >= (typeof r === "number" ? r : parseFloat(String(r)));
      case "<=": return (typeof l === "number" ? l : parseFloat(String(l))) <= (typeof r === "number" ? r : parseFloat(String(r)));
    }
  }
  return evalFilterChain(expr, ctx);
}

function evalFilterChain(expr: string, ctx: Ctx & { __baseUrl?: string; __currencyFormats?: Record<string, string> }): unknown {
  const parts = splitTopLevel(expr, "|");
  let value = evalTerm(parts[0], ctx);
  for (const rawFilter of parts.slice(1)) {
    const f = parseFilter(rawFilter);
    switch (f.name) {
      case "title": {
        // Twig title = MB_CASE_TITLE: uppercase a lowercase letter
        // following the start or a non-letter ("open" -> "Open",
        // "on_hold" -> "On_Hold", "in progress" -> "In Progress",
        // proven against PHP's mb_convert_case in the R5c survey).
        const s = String(value ?? "");
        value = s.replace(/(^|[^A-Za-z])([a-z])/g, (_m, p, l) => p + l.toUpperCase());
        break;
      }
      case "default":
        value = value === undefined || value === null || value === "" ? evalTerm(f.args[0] ?? "''", ctx) : value;
        break;
      case "format_date":
        value = formatDateValue(value);
        break;
      case "format_datetime":
        value = formatDateTimeValue(value, f.args, ctx);
        break;
      case "period_title":
        value = periodTitleValue(value);
        break;
      case "daysleft":
        value = daysLeft(value);
        break;
      case "format_currency": {
        const code = String(evalTerm(f.args[0] ?? "''", ctx) ?? "");
        value = formatCurrencyValue(value, code, ctx.__currencyFormats ?? {});
        break;
      }
      case "length":
        value = Array.isArray(value) ? value.length : value == null ? 0 : String(value).length;
        break;
      case "upper": value = String(value ?? "").toUpperCase(); break;
      case "lower": value = String(value ?? "").toLowerCase(); break;
      case "capitalize": { const s = String(value ?? ""); value = s.charAt(0).toUpperCase() + s.slice(1); break; }
      case "trim": value = String(value ?? "").trim(); break;
      case "url": {
        const named = parseNamedArgs(f.args);
        const base = (ctx.__baseUrl ?? `${publicOrigin()}/`).replace(/\/?$/, "/");
        let path = String(value ?? "");
        let qs = "";
        if (named.query) {
          const q = evalTerm(named.query, ctx) as Record<string, unknown>;
          const pairs = Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(String(v ?? ""))}`);
          if (pairs.length) qs = "?" + pairs.join("&");
        }
        // PHP FOSSBillingExtension::url: area 'admin' routes through
        // adminLink(), which prefixes the admin area prefix; any other
        // area (or none) uses the bare link. The reference install's
        // prefix is '/admin'. PHP Url::link() trims BOTH ends of the
        // path (trim($uri, '/')) — the old leading-only strip left a
        // trailing slash on empty interpolations ("order/manage/"),
        // proven by capture39 t12_absent.
        path = path.replace(/^\/+|\/+$/g, "");
        if (named.area && String(evalTerm(named.area, ctx) ?? "") === "admin") {
          path = `admin/${path}`;
        }
        path = path.replace(/^\/+|\/+$/g, "");
        value = base + path + qs;
        break;
      }
      default:
        break; // unknown filters pass the value through
    }
    value = applyPostfix(value, f.postfix);
  }
  return value;
}

function truthy(v: unknown): boolean {
  return !(v === undefined || v === null || v === false || v === "" || v === 0 || (Array.isArray(v) && v.length === 0));
}

// D-5: PHP's `is defined` test is existence, independent of
// truthiness: a present-but-falsy ("" / false / null-valued) key IS
// defined; only a missing key is not. The old code fed the whole
// "x is defined" string to the path lookup, so it was false for
// present-truthy, present-falsy, and absent alike.
function pathExists(ctx: Ctx, path: string): boolean {
  let cur: unknown = ctx;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return false;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return false;
      cur = cur[idx];
    } else {
      if (!Object.hasOwn(cur as Record<string, unknown>, part)) return false;
      cur = (cur as Record<string, unknown>)[part];
    }
  }
  return true;
}

function evalCondition(cond: string, ctx: Ctx): boolean {
  // Twig "not" negation (in-tree: {% if not is_guest_ticket %} in
  // the staff_reply/staff_open/close templates). The old code fed
  // "not X" to lookup as a single path and always got falsy.
  const notM = cond.trim().match(/^not\s+(.+)$/s);
  if (notM) return !evalCondition(notM[1], ctx);
  const defM = cond.trim().match(/^(.+?)\s+is\s+(not\s+)?defined\s*$/s);
  if (defM) {
    const exists = pathExists(ctx, defM[1].trim());
    return defM[2] ? !exists : exists;
  }
  const cmp = cond.match(/^(.*?)\s*(>=|<=|==|!=|>|<)\s*(.+)$/s);
  if (cmp) {
    const l = evalExpr(cmp[1], ctx);
    const r = evalExpr(cmp[3], ctx);
    const ln = typeof l === "number" ? l : parseFloat(String(l));
    const rn = typeof r === "number" ? r : parseFloat(String(r));
    switch (cmp[2]) {
      case ">": return ln > rn;
      case "<": return ln < rn;
      case ">=": return ln >= rn;
      case "<=": return ln <= rn;
      case "==": return String(l ?? "") === String(r ?? "");
      case "!=": return String(l ?? "") !== String(r ?? "");
    }
  }
  return truthy(evalExpr(cond, ctx));
}

type Node =
  | { kind: "text"; text: string }
  | { kind: "echo"; expr: string }
  | { kind: "if"; cond: string; body: Node[]; elseBody: Node[] }
  | { kind: "for"; varName: string; expr: string; body: Node[] }
  // R5c: {% set name = expr %} — single-target only. Set-blocks
  // ({% set x %}...{% endset %}) and multi-assign
  // ({% set a, b = ... %}) do NOT parse as set nodes: they fall
  // through to the unknown-tag skip, exactly as before (no in-tree
  // use in email templates; see findings-r5c).
  | { kind: "set"; name: string; expr: string };

function parse(template: string): Node[] {
  const tokens = template.split(/(\{\{.*?\}\}|\{%.*?%\}|\{#.*?#\})/s).filter((t) => t !== "");
  let pos = 0;
  // Twig strips exactly one newline following a {% %} tag (and, as
  // observed, a {# #} comment); print tags {{ }} do not strip. Without
  // this, every if/for body renders with a phantom blank line per tag
  // line — visible in invoice emails as blank lines inside the <ul>.
  function consumeTag(): void {
    pos++;
    if (pos < tokens.length) {
      const next = tokens[pos];
      if (!next.startsWith("{{") && !next.startsWith("{%") && !next.startsWith("{#")) {
        tokens[pos] = next.replace(/^\r\n?|^\n/, "");
      }
    }
  }
  function parseUntil(stops: string[]): Node[] {
    const nodes: Node[] = [];
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.startsWith("{#")) {
        consumeTag(); // comment: dropped, newline after it stripped
        continue;
      }
      if (tok.startsWith("{%")) {
        const inner = tok.slice(2, -2).trim();
        const head = inner.split(/\s+/)[0];
        if (stops.includes(head)) return nodes;
        if (head === "if") {
          consumeTag();
          const body = parseUntil(["endif", "else"]);
          let elseBody: Node[] = [];
          if (pos < tokens.length && tokens[pos].startsWith("{%")
            && tokens[pos].slice(2, -2).trim().split(/\s+/)[0] === "else") {
            consumeTag(); // consume else
            elseBody = parseUntil(["endif"]);
          }
          consumeTag(); // consume endif
          nodes.push({ kind: "if", cond: inner.slice(2).trim(), body, elseBody });
          continue;
        }
        if (head === "set") {
          // Single-target only: {% set name = expr %}. Anything
          // else (set-block, multi-assign) is not a set node and
          // keeps the old unknown-tag skip behavior.
          const m = inner.match(/^set\s+(\w+)\s*=\s*(.+)$/s);
          consumeTag();
          if (m) nodes.push({ kind: "set", name: m[1], expr: m[2].trim() });
          continue;
        }
        if (head === "for") {
          const m = inner.match(/^for\s+(\w+)\s+in\s+(.+)$/s);
          consumeTag();
          const body = parseUntil(["endfor"]);
          consumeTag();
          if (m) nodes.push({ kind: "for", varName: m[1], expr: m[2].trim(), body });
          continue;
        }
        consumeTag(); // unknown tag: skip
        continue;
      }
      if (tok.startsWith("{{")) {
        nodes.push({ kind: "echo", expr: tok.slice(2, -2).trim() });
        pos++;
        continue;
      }
      nodes.push({ kind: "text", text: tok });
      pos++;
    }
    return nodes;
  }
  return parseUntil([]);
}

function renderNodes(nodes: Node[], ctx: Ctx): string {
  let out = "";
  for (const n of nodes) {
    if (n.kind === "text") out += n.text;
    else if (n.kind === "echo") {
      const v = evalExpr(n.expr, ctx as never);
      out += v === undefined || v === null ? "" : String(v);
    } else if (n.kind === "set") {
      // R5c: evaluate in template order, mutating the passed ctx.
      // If-bodies share the object, so a set inside an if escapes
      // (Twig block scope); for-bodies get spread copies, so a set
      // inside a for is contained (Twig for-scoping).
      ctx[n.name] = evalExpr(n.expr, ctx as never);
    } else if (n.kind === "if") {
      if (evalCondition(n.cond, ctx as never)) out += renderNodes(n.body, ctx);
      else out += renderNodes(n.elseBody, ctx);
    } else if (n.kind === "for") {
      const items = evalExpr(n.expr, ctx as never);
      if (Array.isArray(items)) {
        for (const item of items) out += renderNodes(n.body, { ...ctx, [n.varName]: item });
      }
    }
  }
  return out;
}

export function renderTemplate(template: string, ctx: Ctx): string {
  return renderNodes(parse(template), ctx);
}

/**
 * The email environment's strict pass (PHP: SandboxedStringRenderer +
 * strict_variables). Missing variables are errors, not empty strings;
 * unbalanced delimiters and unclosed if/for blocks are syntax errors.
 * Error text follows PHP's shape, minus the per-template hash Twig
 * appends to the template name (parity scrubs that segment).
 * Used by template_send/_parse and template_validate_all only — the
 * money-flow templated emails keep the forgiving renderer.
 */
export function renderTemplateStrict(template: string, ctx: Ctx): string {
  const lineOf = (idx: number) => template.slice(0, idx).split("\n").length;
  // Delimiter balance.
  const varRe = /\{\{|\}\}|\{%|%\}/g;
  const stack: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = varRe.exec(template)) !== null) {
    const tok = m[0];
    if (tok === "{{" || tok === "{%") stack.push(tok);
    else if (tok === "}}" || tok === "%}") {
      const open = tok === "}}" ? "{{" : "{%";
      if (stack.length === 0 || stack[stack.length - 1] !== open) {
        throw new Error(`Email template syntax error: Unexpected "${tok}" in "__string_template__" at line ${lineOf(m.index)}.`);
      }
      stack.pop();
    }
  }
  if (stack.length > 0) {
    const open = stack[stack.length - 1];
    throw new Error(`Email template syntax error: Unclosed "${open === "{{" ? "variable" : "block"}" in "__string_template__" at line ${lineOf(template.length)}.`);
  }
  // Block balance for the tags the subset parser consumes.
  const tagRe = /\{%\s*(if|for|endif|endfor|apply|endapply|block|endblock)\b/g;
  const blocks: string[] = [];
  while ((m = tagRe.exec(template)) !== null) {
    const tag = m[1];
    if (tag === "if" || tag === "for" || tag === "apply" || tag === "block") blocks.push(tag);
    else {
      const open = tag === "endif" ? "if" : tag === "endfor" ? "for" : tag === "endapply" ? "apply" : "block";
      if (blocks.length === 0 || blocks[blocks.length - 1] !== open) {
        throw new Error(`Email template syntax error: Unexpected "${tag}" in "__string_template__" at line ${lineOf(m.index)}.`);
      }
      blocks.pop();
    }
  }
  if (blocks.length > 0) {
    throw new Error(`Email template syntax error: Unexpected end of template in "__string_template__" at line 1.`);
  }
  // Strict variable check over every echo, condition, and set-RHS
  // expression. Loop variables and {% set %} names count as defined.
  // R5c: the set RHS itself is now checked too — a set referencing
  // a missing var is a strict error (PHP: Variable "nosuchvar"
  // does not exist), where the old renderer silently sent the
  // template. In-tree RHS expressions are default-guarded, so the
  // existing default exemption keeps them passing.
  const defined = new Set(Object.keys(ctx));
  for (const re of [/\{%\s*for\s+(\w+)\s+in/g, /\{%\s*set\s+(\w+)/g]) {
    let sm: RegExpExecArray | null;
    while ((sm = re.exec(template)) !== null) defined.add(sm[1]);
  }
  const KEYWORDS = new Set(["true", "false", "null", "not", "and", "or", "in", "is",
    "defined", "empty", "odd", "even", "divisible", "iterable", "mapping", "sequence",
    "same", "starts", "ends", "matches"]);
  // D-4: flow sensitivity. PHP evaluates an {% if %} guard first
  // and never touches a guarded echo, so an echo inside
  // {% if x|default(false) %} or {% if x is defined %} must not
  // throw for a missing x even though the static check cannot see
  // the runtime value. Guard paths are the dotted paths a condition
  // protects via |default or an `is defined` / `is not defined`
  // test; an expression inside such a guard's body is exempt from
  // the missing-key error for exactly that path (an `is defined`
  // test also exempts its own condition expression). Else-branches
  // get no exemption: there the guard is known false.
  const guardPathsFor = (cond: string): Set<string> => {
    const out = new Set<string>();
    let gm: RegExpExecArray | null;
    const defRe = /([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s+is\s+(?:not\s+)?defined/g;
    while ((gm = defRe.exec(cond)) !== null) out.add(gm[1]);
    const dfltRe = /([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*\|\s*default\b/g;
    while ((gm = dfltRe.exec(cond)) !== null) out.add(gm[1]);
    return out;
  };
  interface IfFrame { cond: string; bodyStart: number; elseStart: number | null; end: number }
  const ifFrames: IfFrame[] = [];
  {
    const tagRe = /\{%\s*(if|else|endif)\b([\s\S]*?)%\}/g;
    const stack: IfFrame[] = [];
    let tm: RegExpExecArray | null;
    while ((tm = tagRe.exec(template)) !== null) {
      const tag = tm[1];
      if (tag === "if") {
        stack.push({ cond: tm[2].trim().replace(/^if\s+/, ""), bodyStart: tm.index + tm[0].length, elseStart: null, end: template.length });
      } else if (tag === "else") {
        if (stack.length) stack[stack.length - 1].elseStart = tm.index;
      } else if (tag === "endif") {
        const fr = stack.pop();
        if (fr) { fr.end = tm.index; ifFrames.push(fr); }
      }
    }
  }
  const guardedAt = (offset: number): Set<string> => {
    const out = new Set<string>();
    for (const fr of ifFrames) {
      const bodyEnd = fr.elseStart ?? fr.end;
      if (offset >= fr.bodyStart && offset < bodyEnd) {
        for (const p of guardPathsFor(fr.cond)) out.add(p);
      }
    }
    return out;
  };
  const exprRe = /\{\{(.*?)\}\}|\{%\s*if\s+(.*?)\s*%\}|\{%\s*for\s+\w+\s+in\s+(.*?)\s*%\}|\{%\s*set\s+\w+\s*=\s*(.*?)\s*%\}/gs;
  while ((m = exprRe.exec(template)) !== null) {
    const expr = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").trim();
    if (!expr) continue;
    if (/\|\s*default\b/.test(expr)) continue; // default() guards undefined
    // Paths guarded by an enclosing if, or by an `is defined` /
    // |default test inside this very expression.
    const guarded = new Set<string>([...guardedAt(m.index), ...guardPathsFor(expr)]);
    const isGuarded = (path: string): boolean => {
      if (guarded.has(path)) return true;
      for (const g of guarded) if (g.startsWith(path + ".")) return true;
      return false;
    };
    const base = expr.split("|")[0].replace(/'[^']*'|"[^"]*"/g, "");
    const idRe = /[A-Za-z_][\w]*/g;
    let im: RegExpExecArray | null;
    while ((im = idRe.exec(base)) !== null) {
      const root = im[0];
      if (KEYWORDS.has(root)) continue;
      if (base.slice(0, im.index).trimEnd().endsWith(".")) continue; // attribute, not a root
      if (base.slice(im.index + root.length).trimStart().startsWith("(")) continue; // function call
      // Nested path on a context root: a missing key is a strict error too.
      const rest = base.slice(im.index + root.length);
      const pathMatch = /^((?:\.[A-Za-z_][\w]*)+)/.exec(rest);
      const fullPath = pathMatch ? root + pathMatch[1] : root;
      if (isGuarded(fullPath)) continue;
      if (!defined.has(root)) {
        throw new Error(`Email template rendering error: Variable "${root}" does not exist in "__string_template__" at line ${lineOf(m.index)}.`);
      }
      if (pathMatch && root in ctx) {
        let cur: unknown = ctx[root];
        const parts = pathMatch[1].slice(1).split(".");
        for (let pi = 0; pi < parts.length; pi++) {
          const part = parts[pi];
          if (cur === null || cur === undefined || typeof cur !== "object"
            || !((cur as Record<string, unknown>)[part] !== undefined)) {
            const pathSoFar = root + "." + parts.slice(0, pi + 1).join(".");
            if (isGuarded(pathSoFar)) break;
            throw new Error(`Email template rendering error: Key "${part}" for array does not exist in "__string_template__" at line ${lineOf(m.index)}.`);
          }
          cur = (cur as Record<string, unknown>)[part];
        }
      }
    }
  }
  return renderTemplate(template, ctx);
}
