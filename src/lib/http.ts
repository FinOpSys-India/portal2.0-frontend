/**
 * The fetch layer every portal boundary sits on.
 *
 * Three things happen here that used not to, and each was a silent failure
 * against the real backend rather than a missing feature:
 *
 *   1. THE ENVELOPE IS UNWRAPPED. Every backend response is
 *      `{ success, message, data }` on the way out and
 *      `{ success: false, error: { code, message, ... } }` on the way in.
 *      This layer used to hand the whole envelope back typed as `T`, so every
 *      caller received the wrapper where it expected the payload. Nothing threw
 *      — the shapes just quietly disagreed.
 *
 *   2. AUTHORIZATION IS ATTACHED. Nearly every route wants a Bearer token.
 *      On the client the proxy adds it (see src/proxy.ts); on the server there
 *      is no proxy in the path, so it is read from the cookie jar here.
 *
 *   3. A 401 REFRESHES ONCE AND RETRIES. Access tokens are short-lived and the
 *      refresh token is a 30-day HttpOnly cookie. Without this, every session
 *      ends at the first token expiry regardless of how long the user has left.
 *
 * Isomorphic on purpose: the same `get`/`post` serve async server components
 * and client event handlers, so a boundary function does not have to know which
 * side it is being called from. The two differ only in transport, below.
 */

import {
  ACCESS_TOKEN_COOKIE,
  CSRF_COOKIE,
  CSRF_HEADER,
  backendUrl,
} from "@/lib/backend";
import { record } from "@/lib/dev-calls";
import { PORTAL_CACHE_SECONDS, PORTAL_CACHE_TAG } from "@/lib/cache-tag";

const onServer = typeof window === "undefined";

/** A failed request, carrying the backend's own error code for callers that branch on it. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    /**
     * Per-field messages, keyed by the BACKEND's field name — `{ companyPhone:
     * 'Required.' }`. Every validator that rejects a body populates this, and
     * it used to be dropped here: a form then had only the summary line to
     * show, which is how "Required fields are missing." ends up under a form
     * whose every box looks filled in. A form that maps the names onto its own
     * can put the message on the offending field instead.
     */
    readonly fields?: Record<string, string>,
    /** The backend's `error.details`, e.g. which service a price was refused for. */
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/* ------------------------------------------------------ inactive account -- */

/**
 * The backend's own line for this is "This account cannot be used.", which
 * reads as a fault rather than a decision someone made. Replaced wherever the
 * code arrives, so the OTP and password-reset screens say the same thing.
 */
export const ACCOUNT_INACTIVE_MESSAGE =
  "Your account is inactive. Contact your portal administrator for help.";

/**
 * An admin made this account Inactive while it was signed in.
 *
 * `requireAuth` answers EVERY request from that account with 403
 * ACCOUNT_INACTIVE, so a manager or specialist with the portal open got
 * "Something Went Wrong" on the next page load and on every one after it. It
 * is the end of the session, not a failed render: send them to the screen that
 * clears it and says why.
 *
 * Not for `/auth/*`. Those calls are made from the sign-in screens themselves
 * (OTP, password reset), where the message on the form is the right answer —
 * and `/auth/logout` is what the destination page calls, so redirecting from
 * it would loop.
 */
async function endIfInactive(path: string, code?: string): Promise<void> {
  if (code !== "ACCOUNT_INACTIVE" || path.startsWith("/auth/")) return;
  if (onServer) {
    const { redirect } = await import("next/navigation");
    redirect("/login/inactive");
  }
  window.location.replace("/login/inactive");
  // Never settles, so no caller gets to act on the way out — the refresh page
  // would otherwise replace this navigation with its own to /login, and a form
  // would flash the error it is about to leave behind.
  await new Promise<never>(() => {});
}

/* --------------------------------------------------------------- cookies -- */

/**
 * Read a cookie on whichever side we are running.
 *
 * `next/headers` is imported dynamically rather than at module scope: this file
 * is also pulled into client components, and a static import of a server-only
 * module there is a build error.
 */
async function readCookie(name: string): Promise<string | undefined> {
  if (onServer) {
    const { cookies } = await import("next/headers");
    return (await cookies()).get(name)?.value;
  }
  return document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`))
    ?.split("=")[1];
}

/* -------------------------------------------------------------- requests -- */

/**
 * Absolute backend URL on the server, same-origin proxy path in the browser.
 *
 * A server component has no origin to resolve `/api/...` against, so it calls
 * the backend directly. The browser goes through the proxy, which is what keeps
 * the session cookies same-origin.
 */
function url(path: string): string {
  return onServer ? backendUrl(path) : `/api${path}`;
}

async function authHeaders(): Promise<Record<string, string>> {
  // In the browser the proxy attaches this; adding it twice would be harmless
  // but pointless, and the cookie is the proxy's job to read.
  if (!onServer) return {};
  const token = await readCookie(ACCESS_TOKEN_COOKIE);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Unwrap `{ success, data }`, or throw the backend's own error.
 *
 * On a 5xx the backend REPLACES its message with a fixed "An unexpected error
 * occurred." unless the deployment opts into error details, so the one line the
 * user sees is the same whether the database fell over or the mail provider
 * refused the OTP — two different problems that read identically and neither of
 * which can be told apart from the screen. The `code` survives that masking
 * (`OTP_DELIVERY_UNAVAILABLE` vs `INTERNAL_ERROR`), so it is appended: a server
 * error is exactly the case where the user is going to be asked what it said.
 */
async function unwrap<T>(res: Response): Promise<T> {
  const raw = await res.text();
  let body: {
    data?: unknown;
    message?: string;
    error?: {
      code?: string;
      message?: string;
      fields?: Record<string, string>;
      details?: Record<string, unknown>;
    };
  } | null = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }

  if (!res.ok) {
    const error = body?.error;
    // A non-JSON body (gateway HTML, an empty 304, a truncated response) leaves
    // `body` null and both message fields undefined — the old fallback then said
    // only "Request failed." and threw the status away, which is exactly the case
    // where the status is the whole diagnosis. Always carry it.
    const message =
      error?.code === "ACCOUNT_INACTIVE"
        ? ACCOUNT_INACTIVE_MESSAGE
        : error?.message ?? body?.message ?? `Request failed (HTTP ${res.status}).`;
    // Log the raw body when it is not the expected envelope. Kept rather than
    // removed once it had done its job: a non-JSON failure is exactly the one
    // the envelope cannot describe, and this is what named the /manager outage
    // as Vercel's `FUNCTION_INVOCATION_TIMEOUT` rather than a 4xx from the API.
    // It fires only when the body did not parse, so it is quiet in normal use.
    if (!body) {
      console.error(
        `[http] non-JSON ${res.status} ${res.url} :: ${raw.slice(0, 300) || "<empty>"}`,
      );
    }
    throw new ApiError(
      res.status >= 500 && error?.code ? `${message} (${error.code})` : message,
      res.status,
      error?.code,
      error?.fields,
      error?.details,
    );
  }

  // `data` is absent on the handful of routes that answer with a bare success;
  // returning the envelope in that case is more useful than returning undefined.
  return (body?.data ?? body) as T;
}

/**
 * One refresh at a time.
 *
 * Three requests failing 401 together must not fire three rotations: the
 * backend rotates the refresh token on every call, so the second and third
 * would present a token the first had already spent and be treated as replay —
 * which revokes the whole family and logs the user out. They share this promise
 * instead.
 */
let refreshing: Promise<boolean> | null = null;

/**
 * Exported for src/app/(auth)/login/refresh/page.tsx, which spends the refresh
 * cookie on a navigation that arrived with no access token. That route needs
 * THIS function and not a copy of it: the lock above is what keeps a bounce
 * racing an in-flight poll from rotating the token twice.
 */
export async function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const csrf = await readCookie(CSRF_COOKIE);
      const res = await fetch(url("/auth/refresh"), {
        method: "POST",
        headers: csrf ? { [CSRF_HEADER]: csrf } : {},
        credentials: "include",
      });
      // The access token lapsed before anything else noticed the account was
      // made Inactive; the refresh is where the backend says so instead.
      if (res.status === 403) {
        const refused = await res.json().catch(() => null);
        await endIfInactive("/", refused?.error?.code);
      }
      if (!res.ok) return false;

      const body = await res.json().catch(() => null);
      const token = body?.data?.accessToken;
      if (!token) return false;

      await storeAccessToken(token, body.data.expiresInSeconds);
      return true;
    } catch {
      return false;
    } finally {
      // Cleared on the next tick so callers awaiting this one all see the same
      // result before a fresh attempt becomes possible.
      queueMicrotask(() => {
        refreshing = null;
      });
    }
  })();

  return refreshing;
}

/**
 * Park the access token where the proxy can reach it, and script cannot.
 *
 * HANDED TO A ROUTE HANDLER RATHER THAN WRITTEN HERE, which is the only way it
 * gets to be HttpOnly: a cookie written with `document.cookie` is readable with
 * `document.cookie`, so the bearer token for the whole portal used to sit in
 * the cookie jar for any script on the page to collect. Only a Set-Cookie on a
 * response can carry the flag, hence src/app/(auth)/login/session/route.ts.
 *
 * The old rationale for leaving it readable was that "a server component has to
 * read it". That was a misreading of what HttpOnly does: the browser still
 * SENDS the cookie on every request, so `cookies()` and the proxy see it
 * exactly as before. The flag only blocks `document.cookie`.
 *
 * THROWS rather than returning false, so no caller can store a token, carry on,
 * and discover it is signed out at the next fetch. `refreshSession` turns the
 * throw back into `false` in its own catch, which is the one place that wants
 * a soft answer.
 */
export async function storeAccessToken(
  token: string,
  expiresInSeconds?: number,
) {
  if (onServer) return;
  const res = await fetch("/login/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, expiresInSeconds }),
    credentials: "include",
  });
  if (!res.ok) throw new Error("Couldn't start your session in this browser. Try again.");
}

/* ------------------------------------------------------- concurrency cap -- */

/**
 * Cap how many backend requests are in flight at once.
 *
 * The manager and admin pages fan out per company — `overCompanies` in
 * src/lib/manager.ts is `Promise.all(ids.map(fn))` with no bound — and several
 * of those run per page, so eight companies became roughly thirty simultaneous
 * requests. Every one of them occupies a connection from the backend's pg pool
 * for its whole life, and that pool is ten wide. The tail sat in pg-pool's
 * checkout queue until `connectionTimeoutMillis` gave up, and the page rendered
 * "timeout exceeded when trying to connect" — a pool starved by its own client,
 * not a database that was down.
 *
 * Bounding it here rather than at each fan-out because this is the one place
 * every boundary already passes through: a limit in `overCompanies` would leave
 * the same pile-up available to any other caller that maps over a list.
 *
 * Eight, because that is how wide the fan-out is — a manager holds eight
 * companies, and a cap below that turns one sweep into two waves, each paying
 * the full round trip to a database on another continent. It still sits under
 * the backend's ten-connection pool, so a second page loading at the same time
 * queues for a connection rather than exhausting them. Raise it only alongside
 * DB_POOL_MAX, and note the Supabase session pooler refuses past 15 clients for
 * the whole project.
 */
const MAX_INFLIGHT = 8;
let inflight = 0;
const waiting: Array<() => void> = [];

/**
 * How many requests are in flight right now.
 *
 * Read by `collect` in dev-calls.ts, which cannot otherwise tell a render that
 * has finished fetching from one that is between waves. Exported rather than
 * inferred because this counter is already the truth — it is what the
 * concurrency cap above is built on.
 */
export function inflightCount(): number {
  return inflight;
}

export async function withSlot<T>(run: () => Promise<T>): Promise<T> {
  if (inflight >= MAX_INFLIGHT) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  inflight += 1;
  try {
    return await run();
  } finally {
    inflight -= 1;
    waiting.shift()?.();
  }
}

/* ----------------------------------------------------------- transport -- */

/**
 * One fetch, and a second one if the FIRST NEVER GOT A REPLY.
 *
 * `fetch` rejects — as `TypeError: fetch failed` — only when the request never
 * completed at the transport level: connection refused, socket reset, keep-alive
 * connection closed under us. That last one is routine rather than exotic: the
 * connection pool holds sockets open between renders, and a backend that
 * restarts (a deploy, a dev-server reload) leaves them looking alive and dead on
 * use. One page render then dies with "Something went wrong / fetch failed" over
 * a backend that is already back up.
 *
 * READS ONLY. A request that got no reply may still have been delivered, so
 * retrying a write could book the same thing twice; those surface the failure to
 * the caller, which can say so. An HTTP error is NOT retried either — a 4xx or
 * 5xx is an answer, and repeating the request will get the same one.
 */
export async function fetchOrRetry(
  target: string,
  init: RequestInit,
  idempotent: boolean,
): Promise<Response> {
  try {
    return await withSlot(() => fetch(target, init));
  } catch (err) {
    if (!idempotent) throw err;
    // Long enough for a restarting process to be listening again, short enough
    // that the render is not visibly waiting on it.
    await new Promise((resolve) => setTimeout(resolve, 250));
    return withSlot(() => fetch(target, init));
  }
}

/* ------------------------------------------------------------- data cache -- */

/**
 * Serve a GET from Next's data cache, partitioned per session.
 *
 * THE PARTITION IS THE WHOLE SAFETY ARGUMENT. Every row this backend returns is
 * scoped to the caller — a manager sees their eight companies, a customer sees
 * one — so a cache keyed on the path alone would hand the first manager's
 * projects to the next person who asked for the same URL. The key therefore
 * carries a digest of the Authorization header: two sessions cannot collide,
 * and a forged token lands in its own empty partition where the first fetch
 * goes to the backend and is refused there.
 *
 * THE TOKEN ITSELF IS NOT IN THE KEY, only its digest. `unstable_cache` builds
 * its key from `keyParts` plus the arguments and explicitly does NOT include
 * closed-over values — so `headers`, which carries the bearer token, is reached
 * through the closure and never written to the cache entry on disk.
 *
 * Errors are not cached: `unwrap` throws before the cache stores anything, so a
 * 401 or a 500 does not pin itself in front of a route for thirty seconds.
 */
async function cachedRead<T>(
  path: string,
  headers: Record<string, string>,
): Promise<T> {
  const [{ unstable_cache }, { createHash }] = await Promise.all([
    import("next/cache"),
    import("node:crypto"),
  ]);

  const partition = createHash("sha256")
    .update(headers.Authorization ?? "anonymous")
    .digest("hex")
    .slice(0, 32);

  const read = unstable_cache(
    async () =>
      unwrap<T>(
        await fetchOrRetry(
          url(path),
          { headers, credentials: "include" },
          true,
        ),
      ),
    ["portal-get", partition, path],
    { revalidate: PORTAL_CACHE_SECONDS, tags: [PORTAL_CACHE_TAG] },
  );

  return read();
}

/**
 * The single request path. `retry` is spent on the one refresh attempt, so a
 * 401 that survives a fresh token surfaces to the caller instead of looping.
 */
async function request<T>(
  path: string,
  init: RequestInit = {},
  retry = true,
): Promise<T> {
  // Server reads are the ones DevTools cannot see — they happen during SSR.
  // Recording them here, above the cache branch, catches the cached ones too;
  // src/components/dev/network-echo.tsx replays the list from the browser.
  // No-op outside development.
  if (onServer && !init.method) record(path);

  const csrf = await readCookie(CSRF_COOKIE);
  // Typed rather than inferred: `RequestInit["headers"]` also admits a Headers
  // instance and an array of pairs, and the cache partition below reads
  // `Authorization` off this by name. Every caller here passes a plain object.
  const headers: Record<string, string> = {
    ...(await authHeaders()),
    // Sent on every write rather than only on /auth/*: it is ignored where it
    // is not required, and this way a route that starts checking it does not
    // need a change here.
    ...(csrf && init.method && init.method !== "GET"
      ? { [CSRF_HEADER]: csrf }
      : {}),
    ...(init.headers as Record<string, string> | undefined),
  };

  /*
   * Reads on the server go through the data cache; nothing else does. A write
   * must reach the backend every time, and the browser has no data cache to
   * read from — its GETs travel to the proxy, which answers them with the HTTP
   * caching headers it sets instead.
   */
  if (onServer && !init.method) {
    try {
      return await cachedRead<T>(path, headers);
    } catch (err) {
      // Same redirect as the uncached path below, for the same reason: a lapsed
      // session on a server render is the login screen, not a stack trace.
      if (err instanceof ApiError && err.status === 401) {
        const { redirect } = await import("next/navigation");
        redirect("/login");
      }
      if (err instanceof ApiError) await endIfInactive(path, err.code);
      throw err;
    }
  }

  /*
   * Only the fetch is inside the slot, never the whole function. The 401 path
   * below calls `request` again, and a slot still held across that recursion
   * would let a page whose requests all expire together fill every slot with
   * callers each waiting for a slot to retry in.
   */
  const res = await fetchOrRetry(
    url(path),
    { ...init, headers, credentials: "include" },
    !init.method || init.method === "GET",
  );

  /*
   * A write invalidates every cached read for everyone. Coarse on purpose: the
   * alternative is a tag per resource, and a write whose tag does not quite
   * match the read that showed it leaves the user staring at the row they just
   * changed. The cache refills in one page load.
   */
  if (!onServer && res.ok && init.method && init.method !== "GET") {
    const { revalidatePortal } = await import("@/lib/revalidate");
    await revalidatePortal();
  }

  // A server component cannot write the refreshed cookie back to the browser,
  // so only the client refreshes and retries.
  if (res.status === 401 && retry && !onServer && (await refreshSession())) {
    return request<T>(path, init, false);
  }

  /*
   * ON THE SERVER, AN UNAUTHENTICATED READ IS A REDIRECT, NOT AN ERROR.
   *
   * Every portal page is a server component that fetches through here, and a
   * 401 used to become a thrown ApiError with nothing to catch it: signing out,
   * letting a token lapse, or simply opening /admin/customers in a fresh tab
   * produced a stack trace reading "Authentication required." rather than the
   * login screen.
   *
   * It belongs here rather than in each layout because the layouts do not do
   * the fetching — the pages under them do, and there are dozens. This is the
   * one place all of them pass through.
   *
   * `redirect` throws its own control-flow signal, which must propagate: it is
   * deliberately raised outside the try/catch that `getOrNull` and the
   * boundaries wrap around calls, and nothing here swallows it.
   */
  if (res.status === 401 && onServer) {
    const { redirect } = await import("next/navigation");
    redirect("/login");
  }

  try {
    return await unwrap<T>(res);
  } catch (err) {
    if (err instanceof ApiError) await endIfInactive(path, err.code);
    throw err;
  }
}

export function get<T>(path: string): Promise<T> {
  return request<T>(path);
}

/**
 * `get`, but a missing record answers `null` instead of throwing.
 *
 * Every detail boundary is typed `Promise<X | null>` and every detail page calls
 * `notFound()` when it gets one. The backend answers a missing record with a
 * 404, and `unwrap` turns that into a thrown `ApiError` — so without this the
 * null branch is dead code and a mistyped id in the URL produces an unhandled
 * error instead of the 404 page written for it.
 *
 * ONLY 404. A 403 must keep throwing — "you may not see this" rendered as "this
 * does not exist" is a real answer replaced by a wrong one, and it would hide a
 * permissions bug behind a plausible-looking empty page.
 *
 * The one 400 that counts too: an id that is not a number (`/companies/abc`).
 * The backend's `parseId` rejects it as "Invalid id." before any lookup, but to
 * whoever typed the URL it is the same missing record. Any other 400 still
 * throws, so a request we built wrong is not dressed up as a missing page.
 */
export async function getOrNull<T>(path: string): Promise<T | null> {
  try {
    return await get<T>(path);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || isInvalidId(err))) {
      return null;
    }
    throw err;
  }
}

export function isInvalidId(err: ApiError): boolean {
  const messages = Object.values(err.fields ?? {});
  return (
    err.status === 400 &&
    messages.length > 0 &&
    messages.every((m) => m === "Invalid id.")
  );
}

/**
 * `headers` exists for `Idempotency-Key`, which the backend reads off the
 * HEADER and nowhere else. Sending it in the body is not merely ignored: every
 * write validator calls `rejectUnknown`, so an extra body field is a 400.
 */
export function post<T>(
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body ?? {}),
  });
}

export function patch<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

export function put<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

export function del<T>(path: string): Promise<T> {
  return request<T>(path, { method: "DELETE" });
}

/**
 * Multipart upload. No Content-Type header — the browser writes the boundary,
 * and setting one by hand produces a body the server cannot parse.
 *
 * Only `POST /users/me/avatar` takes a body like this on the real backend.
 * Documents, chat attachments and email attachments do NOT — they run the
 * signed-URL handshake below.
 */
export function postForm<T>(path: string, form: FormData): Promise<T> {
  return request<T>(path, { method: "POST", body: form });
}

/* --------------------------------------------------------------- uploads -- */

/** What the backend hands back per file from any `.../upload-url` endpoint. */
export interface UploadTicket {
  key: string;
  uploadUrl: string;
  fileName?: string;
}

/**
 * The MIME type for an extension the browser would not name.
 *
 * `File.type` is empty surprisingly often — Windows reports nothing for `.doc`,
 * `.xls` and `.csv` unless Office is installed, and `.heic` is unrecognized on
 * most desktops. The fallback used to be `application/octet-stream`, which the
 * backend's allowlist does not contain, so those uploads died at the FIRST call
 * with a 415 saying the file type was unsupported — about a `.doc`, on a form
 * that advertises `.doc`.
 *
 * Keys mirror `EXTENSION_BY_MIME` in the backend's utils/documentTypes.js.
 */
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
};

/** What the browser calls a file, or what its extension says when it will not say. */
export function mimeTypeOf(file: File): string {
  if (file.type) return file.type;
  const dot = file.name.lastIndexOf(".");
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  // Still octet-stream when the extension is unknown too: the server refuses it
  // either way, and guessing further would be inventing a claim about bytes we
  // have not looked at.
  return MIME_BY_EXTENSION[ext] ?? "application/octet-stream";
}

/** What a `.../upload-url` request describes, one entry per file. */
export function describeFile(file: File) {
  return {
    fileName: file.name,
    mimeType: mimeTypeOf(file),
    sizeBytes: file.size,
  };
}

/**
 * Step two of every upload: PUT the bytes straight at storage.
 *
 * Deliberately NOT through `request()`. The signed URL points at Supabase, not
 * at the backend, and attaching our Authorization header to it would send the
 * session token to a third-party host — the signature in the query string is
 * the whole credential.
 */
export async function putSigned(uploadUrl: string, file: File): Promise<void> {
  const res = await fetch(uploadUrl, {
    method: "PUT",
    // The SAME type the ticket declared. The confirm step asks storage what it
    // actually holds and checks it, so sending octet-stream here after
    // declaring application/msword would be caught as a mismatch — by the check
    // that exists to catch a .exe claiming to be a PDF.
    headers: { "Content-Type": mimeTypeOf(file) },
    body: file,
  });

  if (!res.ok) {
    throw new ApiError(
      `Upload of ${file.name} failed.`,
      res.status,
      "UPLOAD_FAILED",
    );
  }
}

/**
 * The whole three-step handshake, which is identical for documents, chat
 * attachments and email attachments — only the two endpoints differ.
 *
 * Files are PUT concurrently but the confirm is one call for the batch, because
 * that is what the backend accepts and what makes the set arrive atomically:
 * confirming per file would leave a half-recorded selection behind on a failure
 * midway.
 */
export async function uploadViaSignedUrls<T>(
  ticketPath: string,
  confirmPath: string,
  companyId: string | number,
  files: File[],
): Promise<T> {
  const { uploads } = await post<{ uploads: UploadTicket[] }>(ticketPath, {
    companyId: Number(companyId),
    files: files.map(describeFile),
  });

  await Promise.all(uploads.map((t, i) => putSigned(t.uploadUrl, files[i])));

  return post<T>(confirmPath, {
    companyId: Number(companyId),
    files: uploads.map((t, i) => ({ key: t.key, fileName: files[i].name })),
  });
}

/* ------------------------------------------------------------- downloads -- */

/**
 * The filename the server asked for, out of `Content-Disposition`.
 *
 * Reads the RFC 5987 `filename*` FIRST when both are present: that is the one
 * carrying a charset, and a server that sends both is sending the plain
 * `filename` as the ASCII-only fallback for clients that cannot read the other.
 * Taking the fallback when the real name is right there is how an export of
 * "Zürich Q3.csv" arrives called "Zurich Q3.csv".
 *
 * Returns null rather than a guess when the header is absent or unparseable —
 * the caller has a name in mind and it is better than anything invented here.
 */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;

  const extended = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (extended) {
    try {
      return decodeURIComponent(extended[1].trim());
    } catch {
      // A malformed percent-escape is not worth failing a download over.
    }
  }

  const plain = /filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)/.exec(header);
  const name = (plain?.[1] ?? plain?.[2] ?? "").trim();
  // Basename only. A server that says `../../etc/passwd` is not choosing where
  // this lands, and the browser would refuse it anyway — this makes it explicit
  // rather than relying on that.
  return name ? (name.split(/[\\/]/).pop() || null) : null;
}

/**
 * Fetch a file and hand it to the browser to save.
 *
 * NOT THROUGH `request()`, and it cannot be: that path runs every response
 * through `unwrap`, which parses JSON and returns `data`. A CSV body is not
 * JSON, so it would come back as `null` — a download that silently produced
 * nothing. Here the bytes are taken as bytes.
 *
 * WHAT IS REUSED IS THE ERROR PATH. A failure still arrives as the backend's
 * own `{ success: false, error }` envelope, so `unwrap` is called on it to
 * throw the real message — which matters most for the one this endpoint can
 * genuinely return: a 402 from the paywall in front of /projects, which should
 * say so rather than saving a file containing an error.
 *
 * A 401 refreshes once and retries, the same as every other call. Without it
 * the export is the one button in the app that stops working at token expiry
 * while the page around it still loads.
 *
 * CLIENT ONLY. It ends in an anchor click, so there is no server equivalent —
 * a server component calling this would have nowhere to put the file.
 */
export async function downloadFile(
  path: string,
  fallbackName: string,
  retry = true,
): Promise<void> {
  if (onServer) throw new Error("downloadFile is browser-only.");

  const res = await fetch(url(path), {
    headers: await authHeaders(),
    credentials: "include",
  });

  if (res.status === 401 && retry && (await refreshSession())) {
    return downloadFile(path, fallbackName, false);
  }

  // Throws the backend's own message, or a status-carrying fallback.
  if (!res.ok) await unwrap(res);

  /*
   * A JSON body on a SUCCESSFUL response means the endpoint answered with a
   * payload where a file was expected. Saying so beats saving it: the user
   * would otherwise get a .csv full of `{"success":true,...}` and no hint that
   * the export never ran.
   */
  if (res.headers.get("content-type")?.includes("application/json")) {
    throw new ApiError(
      "The server sent data instead of a file. The export endpoint may not be deployed yet.",
      res.status,
      "EXPORT_NOT_A_FILE",
    );
  }

  saveBlob(
    await res.blob(),
    filenameFromDisposition(res.headers.get("content-disposition")) ??
      fallbackName,
  );
}

/**
 * Hand a blob to the browser to save.
 *
 * The anchor dance is the whole of it, and both awkward steps are load-bearing:
 * a DETACHED anchor is ignored by Firefox, and revoking the URL immediately
 * cancels the save in Safari, which is still reading from it when the click
 * returns.
 */
export function saveBlob(blob: Blob, filename: string): void {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/**
 * Save a CSV this app generated, rather than one the server sent.
 *
 * THE BOM IS NOT DECORATION. Excel reads a UTF-8 CSV as the local 8-bit
 * codepage unless the file opens with one, so "Zürich" arrives as "ZÃ¼rich" on
 * a Windows machine — which is most of the people opening these. Three bytes
 * fix it, and every other reader skips them.
 */
export function saveCsv(csv: string, filename: string): void {
  saveBlob(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }), filename);
}

/* ------------------------------------------------------------ pagination -- */

/**
 * The backend pages with `limit`/`offset` everywhere. Nothing accepts `?page=`,
 * which is what these boundaries used to send — silently ignored, so every
 * request returned page one.
 */
export function pageQuery(page: number, size: number): string {
  return `limit=${size}&offset=${Math.max(0, (page - 1) * size)}`;
}
