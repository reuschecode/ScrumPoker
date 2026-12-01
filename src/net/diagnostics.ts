/**
 * Diagnóstico de conexión: en qué etapa falló el último intento y una comprobación de red bajo
 * demanda (señalización, STUN y TURN). Vive fuera del estado de la mesa: es local a esta pestaña.
 */
import { create } from 'zustand'
import { getIceConfig } from '@/net/iceServers'

/** Etapa en la que se quedó el último intento de entrar a una mesa. */
export type FailureStage = 'signaling' | 'host' | 'ice' | 'welcome'

export interface LastFailure {
  stage: FailureStage
  code: string
  message: string
  at: number
}

/** Resultado de probar una URL ICE por separado (p. ej. `turns:…:443?transport=tcp`). */
export interface RouteCheck {
  url: string
  kind: 'stun' | 'turn'
  /** Etiqueta corta: "TURN TLS 443", "STUN UDP 3478"… */
  label: string
  ok: boolean
  /** Tipos de candidato que produjo (host, srflx, relay). */
  candidateTypes: string[]
  /** true si la recolección terminó antes del límite; false si se agotó el tiempo. */
  completed: boolean
  ms: number
}

export interface NetworkCheck {
  /** ¿Se alcanza el servidor de señalización de PeerJS? */
  signaling: 'ok' | 'blocked'
  /** ¿Se obtuvo un candidato STUN (IP pública)? */
  stun: 'ok' | 'none'
  /** ¿Hay TURN configurado y responde por alguna ruta? */
  turn: 'ok' | 'blocked' | 'not-configured'
  provider: string
  candidateTypes: string[]
  /** Cada URL TURN/STUN probada por separado: dice qué puertos y transportes deja pasar la red. */
  routes: RouteCheck[]
  durationMs: number
}

interface DiagnosticsStore {
  lastFailure: LastFailure | null
  check: NetworkCheck | null
  checking: boolean
  recordFailure: (f: Omit<LastFailure, 'at'>) => void
  clearFailure: () => void
  runCheck: () => Promise<NetworkCheck | null>
}

const SIGNALING_PROBE_URL = 'https://0.peerjs.com/peerjs/id'
const PROBE_TIMEOUT_MS = 5000
const GATHER_TIMEOUT_MS = 8000

async function probeSignaling(): Promise<'ok' | 'blocked'> {
  try {
    // no-cors: basta con que el TLS y la petición lleguen; la respuesta opaca no importa.
    await fetch(SIGNALING_PROBE_URL, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })
    return 'ok'
  } catch {
    return 'blocked'
  }
}

/** Reúne candidatos ICE como haría una llamada real y devuelve sus tipos (host, srflx, relay). */
async function gather(iceServers: RTCIceServer[]): Promise<{ types: string[]; completed: boolean }> {
  if (typeof RTCPeerConnection === 'undefined') return { types: [], completed: false }
  const pc = new RTCPeerConnection({ iceServers })
  const types = new Set<string>()
  let completed = false
  try {
    pc.createDataChannel('probe')
    const done = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, GATHER_TIMEOUT_MS)
      pc.onicecandidate = (ev) => {
        if (!ev.candidate) {
          completed = true
          clearTimeout(timer)
          resolve()
          return
        }
        const type = ev.candidate.type ?? /typ (\w+)/.exec(ev.candidate.candidate)?.[1]
        if (type) types.add(type)
      }
    })
    await pc.setLocalDescription(await pc.createOffer())
    await done
  } catch {
    /* sin WebRTC o bloqueado: devolvemos lo reunido */
  } finally {
    pc.close()
  }
  return { types: [...types], completed }
}

/** "turns:turn.cloudflare.com:443?transport=tcp" → "TURN TLS 443". */
export function describeIceUrl(url: string): { kind: 'stun' | 'turn'; label: string } {
  const m = /^(stuns?|turns?):([^:?]+)(?::(\d+))?(?:\?transport=(udp|tcp))?/i.exec(url)
  if (!m) return { kind: url.startsWith('turn') ? 'turn' : 'stun', label: url }
  const scheme = m[1].toLowerCase()
  const kind = scheme.startsWith('turn') ? 'turn' : 'stun'
  const secure = scheme.endsWith('s')
  const transport = secure ? 'TLS' : (m[4] ?? 'udp').toUpperCase()
  const port = m[3] ?? (secure ? '5349' : '3478')
  return { kind, label: `${kind.toUpperCase()} ${transport} ${port}` }
}

/** Prueba cada URL por separado para saber qué puertos y transportes deja pasar la red. */
async function checkRoutes(iceServers: RTCIceServer[]): Promise<RouteCheck[]> {
  const jobs: Array<Promise<RouteCheck>> = []
  // La misma URL puede venir en la lista fija de STUN y en la respuesta del proveedor.
  const seen = new Set<string>()
  for (const server of iceServers) {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls]
    for (const url of urls) {
      if (seen.has(url)) continue
      seen.add(url)
      const { kind, label } = describeIceUrl(url)
      const started = Date.now()
      jobs.push(
        gather([{ ...server, urls: [url] }]).then(({ types, completed }) => ({
          url,
          kind,
          label,
          ok: types.includes(kind === 'turn' ? 'relay' : 'srflx'),
          candidateTypes: types,
          completed,
          ms: Date.now() - started,
        })),
      )
    }
  }
  return Promise.all(jobs)
}

export const useDiagnostics = create<DiagnosticsStore>((set, get) => ({
  lastFailure: null,
  check: null,
  checking: false,
  recordFailure: (f) => set({ lastFailure: { ...f, at: Date.now() } }),
  clearFailure: () => set({ lastFailure: null }),
  runCheck: async () => {
    if (get().checking) return get().check
    set({ checking: true })
    const started = Date.now()
    try {
      const [signaling, ice] = await Promise.all([probeSignaling(), getIceConfig()])
      const routes = await checkRoutes(ice.iceServers)
      const candidateTypes = [...new Set(routes.flatMap((r) => r.candidateTypes))]
      const turnRoutes = routes.filter((r) => r.kind === 'turn')
      const check: NetworkCheck = {
        signaling,
        stun: routes.some((r) => r.kind === 'stun' && r.ok) ? 'ok' : 'none',
        turn: turnRoutes.length === 0 ? 'not-configured' : turnRoutes.some((r) => r.ok) ? 'ok' : 'blocked',
        provider: ice.provider,
        candidateTypes,
        routes,
        durationMs: Date.now() - started,
      }
      set({ check })
      return check
    } finally {
      set({ checking: false })
    }
  },
}))

export const FAILURE_STAGE_TEXT: Record<FailureStage, { title: string; detail: string }> = {
  signaling: {
    title: 'No se pudo contactar el servidor de señalización',
    detail: 'Tu red no deja llegar a 0.peerjs.com. Suele ser un proxy o firewall corporativo.',
  },
  host: {
    title: 'No hay ningún anfitrión con este código',
    detail: 'El servidor respondió, pero nadie aloja esta mesa ahora. La pestaña de quien la creó debe estar abierta.',
  },
  ice: {
    title: 'La mesa existe, pero el canal WebRTC no se pudo abrir',
    detail: 'Lo habitual es una red que bloquea UDP. Un servidor TURN lo resuelve; comprueba abajo si está disponible.',
  },
  welcome: {
    title: 'Conectó con el anfitrión, pero no respondió',
    detail: 'Su pestaña puede estar en segundo plano, suspendida o cerrándose. Pídele que la traiga al frente.',
  },
}
