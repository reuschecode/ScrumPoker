/**
 * GET /api/turn — servidores ICE (STUN/TURN) para WebRTC.
 *
 * Es la única pieza de backend del proyecto: un relay TURN hace que la mesa funcione desde redes
 * que bloquean UDP (oficinas, VPN), y sus credenciales no deben viajar en el frontend. La función
 * no guarda estado y admite tres proveedores según las variables de entorno (ver README):
 *
 *  1. Cloudflare TURN (credenciales temporales):  CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_API_TOKEN
 *  2. coturn con secreto compartido (REST API):   TURN_URLS, TURN_SECRET [, TURN_USERNAME]
 *  3. Credenciales fijas (p. ej. Metered):         TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL
 *
 * Sin ninguna, responde `{ iceServers: [], provider: 'none' }` y la app sigue solo con STUN.
 */
import { createHmac } from 'node:crypto'

export interface IceServer {
  urls: string[]
  username?: string
  credential?: string
}

export interface TurnResponse {
  iceServers: IceServer[]
  provider: 'cloudflare' | 'coturn' | 'static' | 'none'
  /** Segundos de validez de las credenciales; el cliente las renueva antes. */
  ttl: number
}

type Env = Record<string, string | undefined>

const CLOUDFLARE_TTL_S = 7200
const COTURN_TTL_S = 3600
const STATIC_TTL_S = 86_400
const CLOUDFLARE_TIMEOUT_MS = 5000

function splitUrls(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[,\s]+/)
    .map((u) => u.trim())
    .filter((u) => /^(turns?|stuns?):/.test(u))
}

function isIceServer(x: unknown): x is IceServer {
  if (!x || typeof x !== 'object') return false
  const s = x as Record<string, unknown>
  const urls = Array.isArray(s.urls) ? s.urls : typeof s.urls === 'string' ? [s.urls] : null
  return !!urls && urls.length > 0 && urls.every((u) => typeof u === 'string')
}

function normalize(x: IceServer): IceServer {
  const urls = Array.isArray(x.urls) ? x.urls : [x.urls as unknown as string]
  return { urls, ...(x.username ? { username: x.username } : {}), ...(x.credential ? { credential: x.credential } : {}) }
}

async function cloudflare(keyId: string, token: string, fetchImpl: typeof fetch): Promise<TurnResponse> {
  const res = await fetchImpl(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: CLOUDFLARE_TTL_S }),
    signal: AbortSignal.timeout(CLOUDFLARE_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Cloudflare TURN respondió ${res.status}`)
  const body = (await res.json()) as { iceServers?: unknown }
  // El endpoint nuevo devuelve una lista; el antiguo (`/credentials/generate`), un solo objeto.
  const raw = Array.isArray(body.iceServers) ? body.iceServers : [body.iceServers]
  const iceServers = raw.filter(isIceServer).map(normalize)
  if (iceServers.length === 0) throw new Error('Cloudflare TURN no devolvió servidores')
  return { iceServers, provider: 'cloudflare', ttl: CLOUDFLARE_TTL_S }
}

/** Credenciales efímeras del "REST API" de coturn (`use-auth-secret`). */
export function coturnCredentials(secret: string, user: string, now: number, ttl = COTURN_TTL_S) {
  const username = `${Math.floor(now / 1000) + ttl}:${user}`
  const credential = createHmac('sha1', secret).update(username).digest('base64')
  return { username, credential }
}

export async function resolveIceServers(
  env: Env,
  deps: { fetch?: typeof fetch; now?: () => number } = {},
): Promise<TurnResponse> {
  const fetchImpl = deps.fetch ?? fetch
  const now = deps.now ?? (() => Date.now())

  if (env.CLOUDFLARE_TURN_KEY_ID && env.CLOUDFLARE_TURN_API_TOKEN) {
    return cloudflare(env.CLOUDFLARE_TURN_KEY_ID, env.CLOUDFLARE_TURN_API_TOKEN, fetchImpl)
  }
  const urls = splitUrls(env.TURN_URLS)
  if (urls.length > 0 && env.TURN_SECRET) {
    const { username, credential } = coturnCredentials(env.TURN_SECRET, env.TURN_USERNAME || 'scrumpoker', now())
    return { iceServers: [{ urls, username, credential }], provider: 'coturn', ttl: COTURN_TTL_S }
  }
  if (urls.length > 0 && env.TURN_USERNAME && env.TURN_CREDENTIAL) {
    return {
      iceServers: [{ urls, username: env.TURN_USERNAME, credential: env.TURN_CREDENTIAL }],
      provider: 'static',
      ttl: STATIC_TTL_S,
    }
  }
  return { iceServers: [], provider: 'none', ttl: STATIC_TTL_S }
}

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  // Son credenciales: nunca en cachés compartidas. El cliente las guarda en memoria hasta ttl/2.
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
}

export async function GET(): Promise<Response> {
  try {
    const body = await resolveIceServers(process.env)
    return new Response(JSON.stringify(body), { status: 200, headers: HEADERS })
  } catch (err) {
    // Sin TURN la app sigue funcionando por STUN: se degrada, no se rompe.
    console.error('[api/turn]', err instanceof Error ? err.message : err)
    const body: TurnResponse = { iceServers: [], provider: 'none', ttl: 60 }
    return new Response(JSON.stringify(body), { status: 200, headers: HEADERS })
  }
}
