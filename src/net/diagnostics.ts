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

export interface NetworkCheck {
  /** ¿Se alcanza el servidor de señalización de PeerJS? */
  signaling: 'ok' | 'blocked'
  /** ¿Se obtuvo un candidato STUN (IP pública)? */
  stun: 'ok' | 'none'
  /** ¿Hay TURN configurado y responde? */
  turn: 'ok' | 'blocked' | 'not-configured'
  provider: string
  candidateTypes: string[]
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
const GATHER_TIMEOUT_MS = 6000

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
async function gatherCandidateTypes(iceServers: RTCIceServer[]): Promise<string[]> {
  if (typeof RTCPeerConnection === 'undefined') return []
  const pc = new RTCPeerConnection({ iceServers })
  const types = new Set<string>()
  try {
    pc.createDataChannel('probe')
    const done = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, GATHER_TIMEOUT_MS)
      pc.onicecandidate = (ev) => {
        if (!ev.candidate) {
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
  return [...types]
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
      const candidateTypes = await gatherCandidateTypes(ice.iceServers)
      const check: NetworkCheck = {
        signaling,
        stun: candidateTypes.includes('srflx') ? 'ok' : 'none',
        turn: !ice.hasTurn ? 'not-configured' : candidateTypes.includes('relay') ? 'ok' : 'blocked',
        provider: ice.provider,
        candidateTypes,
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
