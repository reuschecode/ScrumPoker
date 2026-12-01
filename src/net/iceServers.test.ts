import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_STUN_SERVERS, getIceConfig, peekIceConfig, resetIceCache } from './iceServers'

const turn = { urls: ['turn:relay.example.com:443?transport=tcp'], username: 'u', credential: 'p' }

function respond(body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body))) as unknown as typeof fetch
}

describe('getIceConfig', () => {
  beforeEach(() => resetIceCache())
  afterEach(() => vi.unstubAllGlobals())

  it('añade los servidores TURN de /api/turn a los STUN por defecto', async () => {
    vi.stubGlobal('fetch', respond({ iceServers: [turn], provider: 'static', ttl: 3600 }))
    const cfg = await getIceConfig()
    expect(cfg).toEqual({ iceServers: [...DEFAULT_STUN_SERVERS, turn], hasTurn: true, provider: 'static' })
    expect(peekIceConfig()).toBe(cfg)
  })

  it('sin TURN configurado deja solo STUN', async () => {
    vi.stubGlobal('fetch', respond({ iceServers: [], provider: 'none', ttl: 86400 }))
    const cfg = await getIceConfig()
    expect(cfg.hasTurn).toBe(false)
    expect(cfg.iceServers).toEqual(DEFAULT_STUN_SERVERS)
  })

  it('si la función falla o no existe, sigue con STUN y no lanza', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 404 })) as unknown as typeof fetch)
    const cfg = await getIceConfig()
    expect(cfg).toEqual({ iceServers: DEFAULT_STUN_SERVERS, hasTurn: false, provider: 'unavailable' })
  })

  it('ignora entradas malformadas y reutiliza la respuesta mientras sea válida', async () => {
    const fetchMock = respond({ iceServers: [turn, { nope: true }, { urls: 42 }], ttl: 7200 })
    vi.stubGlobal('fetch', fetchMock)
    const a = await getIceConfig()
    const b = await getIceConfig()
    expect(a.iceServers).toHaveLength(DEFAULT_STUN_SERVERS.length + 1)
    expect(b).toBe(a)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
