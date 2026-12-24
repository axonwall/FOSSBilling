import { timingSafeEqual } from "node:crypto";
import type { SessionInfo } from "./session";

/**
 * Dispatcher for TS-ported modules, speaking the exact FOSSBilling
 * envelope: `{ result, error: null }` or
 * `{ result: null, error: { message, code } }`.
 *
 * Error codes mirror PHP: 201 authentication failed, 403 CSRF invalid,
 * 9999 domain exceptions (FOSSBilling\\Exception default).
 */

export class FbError extends Error {
  constructor(
    message: string,
    readonly code: number = 9999,
  ) {
    super(message);
  }
}

export interface CallContext {
  params: Record<string, string>;
  /** The parsed JSON body when the call was JSON-encoded — nested
   * structures (invoice new_item, items maps) survive here — or, for
   * urlencoded bodies since R6b, the bracket-expanded form params;
   * `params`
   * only carries their stringified form. */
  rawParams: Record<string, unknown>;
  /** Best-effort client IP (first X-Forwarded-For entry, else loopback). */
  ip: string;
  session: SessionInfo | null;
  /** Whether any session cookie was presented (drives CSRF enforcement). */
  hasSessionCookie: boolean;
  /** Raw `Origin` header value, when the caller forwarded one (HTTP
   * route only). PHP's checkGuestAuthentication rejects guarded guest
   * login/cart calls whose present Origin mismatches SYSTEM_URL
   * (B-M3); the seam needs the raw header because in-process callers
   * have none — an absent Origin passes, exactly as on PHP. */
  origin?: string;
  /** Raw `Sec-Fetch-Site` header value, when forwarded (HTTP route
   * only). PHP rejects the guarded guest calls on `cross-site` (B-M3). */
  secFetchSite?: string;
  /** Raw Authorization header value, when the caller forwarded one.
   * The seam reads it for PHP's Basic api_token login (see
   * session.ts loginWithApiToken); it is never logged. The HTTP
   * route forwards the header here (route.ts). */
  authorization?: string;
  /** Uploaded files for multipart/form-data calls, keyed by field name
   * (the $_FILES equivalent; only populated for multipart requests). */
  files?: Record<string, { name: string; type: string; bytes: Buffer }>;
  /** The PHP-equivalent request URI: /api/<role>/<module>/<method> plus
   * the raw query string, as PHP's Request::getRequestUri() returns it
   * for API calls (NOT the /api/fb/... seam path). */
  requestUri: string;
  /** Set-Cookie header values the handler wants on the response (e.g. a
   * freshly created session cookie). The route appends them verbatim. */
  setCookies: string[];
}

/**
 * A handler returns either a JSON-serializable value (wrapped in the
 * envelope by the route) or a full Response for binary/text endpoints
 * (CSV exports, invoice PDFs, file downloads), which the route returns
 * verbatim with the handler's setCookies appended.
 */
export type Handler = (ctx: CallContext) => unknown | Response | Promise<unknown | Response>;

const registry = new Map<string, Handler>();

export function register(role: string, module: string, method: string, handler: Handler) {
  // R6a: normalize to lowercase. PHP's method lookup is
  // case-insensitive, and the seam route lowercases all three path
  // segments before lookup — so a mixed-case registration (e.g.
  // servicehosting/servicelicense `_getService`) was unreachable
  // through the seam and silently served by the PHP proxy pre-R6a,
  // then 740'd post-cutover (parity21's 7 new diffs). Normalizing
  // here matches PHP semantics; no two handlers differ only by case
  // (PHP couldn't distinguish them either).
  registry.set(`${role.toLowerCase()}/${module.toLowerCase()}/${method.toLowerCase()}`, handler);
}

export function findHandler(role: string, module: string, method: string): Handler | undefined {
  return registry.get(`${role}/${module}/${method}`);
}

/**
 * Magic-method handlers (Phase 5 R4d): PHP Api classes may define
 * __call, which the dispatcher invokes for any method the class does
 * not declare (Dispatcher checks hasMethod('__call') before throwing
 * 740). Only admin/servicecustom registers one today. A magic handler
 * receives the called method name alongside the call context; the
 * route falls back to it when no exact handler exists. It is kept in
 * a separate map so a literal method named "__call" never collides
 * with the fallback itself (see the route's "__call" exclusion).
 */
export type MagicHandler = (ctx: CallContext, method: string) => unknown | Response | Promise<unknown | Response>;

const magicRegistry = new Map<string, MagicHandler>();

export function registerMagic(role: string, module: string, handler: MagicHandler) {
  magicRegistry.set(`${role}/${module}`, handler);
}

export function findMagicHandler(role: string, module: string): MagicHandler | undefined {
  return magicRegistry.get(`${role}/${module}`);
}

/** Modules whose TS implementation is active (env FB_TS_MODULES, comma list). */
export function tsModulesEnabled(): Set<string> {
  return new Set(
    (process.env.FB_TS_MODULES ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function envelope(result: unknown): Response {
  return Response.json({ result, error: null });
}

export function errorEnvelope(err: unknown): Response {
  if (err instanceof FbError) {
    return Response.json({ result: null, error: { message: err.message, code: err.code } });
  }
  const message = err instanceof Error ? err.message : String(err);
  return Response.json({ result: null, error: { message, code: 9999 } });
}

/**
 * PHP required-param check, mirroring both the RequiredParams
 * attribute (Dispatcher::validateRequiredParams) and
 * Validate::checkRequiredParamsForArray: a param is missing when
 * unset, blank (string trims to empty), or empty-and-not-numeric
 * (false, [], null). '0' and 0 pass (numeric). Throws FbError with
 * the PHP message and code (attribute checks carry no code → 9999;
 * body checks carry their explicit code, e.g. 2391, 9958).
 */
export function requireParam(
  params: Record<string, string>,
  name: string,
  message: string,
  code = 9999,
): string {
  const v = params[name];
  if (v === undefined || v === null) throw new FbError(message, code);
  if (typeof v === "string" && v.trim() === "") throw new FbError(message, code);
  if (!isPhpNumeric(v) && isPhpEmpty(v)) throw new FbError(message, code);
  return v;
}

function isPhpNumeric(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v !== "string") return false;
  return v.trim() !== "" && !Number.isNaN(Number(v));
}

function isPhpEmpty(v: unknown): boolean {
  if (v === null || v === undefined || v === false) return true;
  if (typeof v === "string") return v === "" || v === "0";
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "number") return v === 0;
  return false;
}

/** Guard: admin identity required (PHP: Authentication Failed / 201). */
export function requireAdmin(ctx: CallContext) {
  if (!ctx.session?.admin) throw new FbError("Authentication Failed", 201);
}

/** Guard: client identity required (PHP: Authentication Failed / 201). */
export function requireClient(ctx: CallContext) {
  if (!ctx.session?.client) throw new FbError("Authentication Failed", 201);
}

/**
 * Length-guarded constant-time string comparison (PHP hash_equals
 * semantics: false on length mismatch, timing-safe otherwise).
 * Used for the CSRF pair and for api_token comparison.
 */
export function timingSafeTokenEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * CSRF double-submit check, mirroring the PHP API controller
 * (_checkCSRFToken): when a session is in play, the CSRFToken param
 * must equal the token stored in the session. Mirrors the observed
 * PHP error (403). Additionally (B-H1), a non-empty fossbilling_csrf
 * cookie (or legacy csrf_token cookie, carried on the session by
 * readSession) must also equal the session token — PHP rejects the
 * call when the cookie is present and differs, even when the param
 * is correct. An absent or empty cookie is not validated, exactly
 * as in PHP.
 */
export function enforceCsrf(ctx: CallContext, presented: string | undefined) {
  if (!ctx.session) return;
  if (!presented || !ctx.session.csrfToken || !timingSafeTokenEqual(presented, ctx.session.csrfToken)) {
    throw new FbError("CSRF token invalid", 403);
  }
  const cookie = ctx.session.csrfCookie;
  if (
    typeof cookie === "string" &&
    cookie !== "" &&
    !timingSafeTokenEqual(cookie, ctx.session.csrfToken)
  ) {
    throw new FbError("CSRF token invalid", 403);
  }
}

/** Guest methods PHP's checkGuestAuthentication guards
 * (Api\Controller\Client.php:250-280): client_login, client_create,
 * staff_login, cart_add_item, cart_remove_item, cart_apply_promo,
 * cart_remove_promo, cart_reset, cart_set_currency. The key here is
 * `${module}_${method}`, which is exactly the string PHP receives
 * for these routes (guest/staff/login -> staff_login, and so on). */
export const GUEST_ORIGIN_METHODS = new Set([
  "client_login",
  "client_create",
  "staff_login",
  "cart_add_item",
  "cart_remove_item",
  "cart_apply_promo",
  "cart_remove_promo",
  "cart_reset",
  "cart_set_currency",
]);

/**
 * Origin / Sec-Fetch-Site check, mirroring PHP's
 * checkGuestAuthentication (B-M3): for the guarded guest methods, a
 * present Origin that differs from the expected origin (SYSTEM_URL's
 * scheme+host, compared case-insensitively) or a Sec-Fetch-Site of
 * `cross-site` throws 403 `Invalid request origin`. An absent Origin
 * passes; anything outside the guarded set is untouched. The caller
 * supplies the expected origin; when it cannot be determined
 * (undefined) the Origin comparison is skipped but the
 * Sec-Fetch-Site check still runs — it needs no config.
 *
 * No session gate: PHP checks the session nonce BEFORE the origin
 * inside the same function, and a TS primed-guest call carries no
 * session row at all (__prime issues only the CSRF cookie, no
 * fossbilling_session) — gating on ctx.session would make the check
 * never fire for exactly the primed guest logins PHP guards. When a
 * session exists, enforceCsrf has already run first (bad token 403s
 * before this point), preserving PHP's nonce-first order. When there
 * is no session, TS has no nonce to check (the documented K1
 * unprimed-guest divergence); the origin check still runs — PHP
 * 403s those calls on CSRF, so a 403 here for an evil origin or a
 * cross-site fetch is outcome-faithful, while a matching or absent
 * Origin still proceeds exactly as before.
 */
export function enforceGuestOrigin(
  ctx: CallContext,
  role: string,
  methodKey: string,
  expectedOrigin: string | undefined,
): void {
  if (role !== "guest" || !GUEST_ORIGIN_METHODS.has(methodKey)) return;
  if (ctx.secFetchSite === "cross-site") {
    throw new FbError("Invalid request origin", 403);
  }
  const origin = ctx.origin;
  if (
    typeof origin === "string" &&
    origin !== "" &&
    expectedOrigin !== undefined &&
    origin.toLowerCase() !== expectedOrigin.toLowerCase()
  ) {
    throw new FbError("Invalid request origin", 403);
  }
}
