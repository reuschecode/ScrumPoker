/**
 * Servidores ICE para WebRTC. STUN siempre; TURN si `/api/turn` (ver api/turn.ts) devuelve alguno.
 * Las credenciales TURN se piden al entrar a una mesa y se guardan en memoria hasta la mitad de su
 * validez. Si la función no existe o falla (p. ej. en `npm run dev` sin variables), la app sigue
 * solo con STUN, como antes.
 */

export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
]

const FETCH_TIMEOUT_MS = 4000
const FAILURE_RETRY_MS = 60_000
const FORCE_RELAY_KEY = 'sp:forceRelay'

export interface IceConfig {
  iceServers: RTCIceServer[]
  /** true si hay al menos un servidor TURN. */
  hasTurn: boolean
  provider: string
}

let cache: { config: IceConfig; expiresAt: number } | null = null
let inFlight: Promise<IceConfig> | null = null

function isTurnUrl(u: string): boolean {
  return /^turns?:/.test(u)
}

function isIceServer(x: unknown): x is RTCIceServer {
  if (!x || typeof x !== 'object') return false
  const urls = (x as { urls?: unknown }).urls
  return typeof urls === 'string' || (Array.isArray(urls) && urls.every((u) => typeof u === 'string'))
}

function turnEndpoint(): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${base.endsWith('/') ? base : `${base}/`}api/turn`
}

async function load(): Promise<IceConfig> {
  try {
    const res = await fetch(turnEndpoint(), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = (await res.json()) as { iceServers?: unknown; ttl?: unknown; provider?: unknown }
    const extra = (Array.isArray(body.iceServers) ? body.iceServers : []).filter(isIceServer)
    const hasTurn = extra.some((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]).some(isTurnUrl))
    const ttl = typeof body.ttl === 'number' && body.ttl > 0 ? body.ttl : 3600
    const config: IceConfig = {
      iceServers: [...DEFAULT_STUN_SERVERS, ...extra],
      hasTurn,
      provider: typeof body.provider === 'string' ? body.provider : 'unknown',
    }
    cache = { config, expiresAt: Date.now() + Math.max(60_000, (ttl * 1000) / 2) }
    return config
  } catch {
    const config: IceConfig = { iceServers: DEFAULT_STUN_SERVERS, hasTurn: false, provider: 'unavailable' }
    cache = { config, expiresAt: Date.now() + FAILURE_RETRY_MS }
    return config
  }
}

export function getIceConfig(): Promise<IceConfig> {
  if (cache && Date.now() < cache.expiresAt) return Promise.resolve(cache.config)
  if (!inFlight) {
    inFlight = load().finally(() => {
      inFlight = null
    })
  }
  return inFlight
}

/** Última configuración obtenida, sin pedirla (para el diagnóstico). */
export function peekIceConfig(): IceConfig | null {
  return cache?.config ?? null
}

/** Para pruebas: obliga a pasar por TURN con `?relay` en la URL o `localStorage['sp:forceRelay']='1'`. */
export function forceRelay(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (new URLSearchParams(window.location.search).has('relay')) return true
    return window.localStorage.getItem(FORCE_RELAY_KEY) === '1'
  } catch {
    return false
  }
}

/** Opciones para `new Peer(...)`: servidores ICE y, si se fuerza, solo relay. */
export async function peerRtcConfig(): Promise<RTCConfiguration> {
  const { iceServers } = await getIceConfig()
  return { iceServers, iceTransportPolicy: forceRelay() ? 'relay' : 'all' }
}

/** Solo para pruebas. */
export function resetIceCache(): void {
  cache = null
  inFlight = null
}
