import { describe, expect, it, vi } from 'vitest'
import { coturnCredentials, resolveIceServers } from './turn'

describe('resolveIceServers', () => {
  it('sin variables responde sin servidores y no falla', async () => {
    await expect(resolveIceServers({})).resolves.toEqual({ iceServers: [], provider: 'none', ttl: 86_400 })
  })

  it('credenciales fijas: acepta varias URLs separadas por comas o espacios', async () => {
    const r = await resolveIceServers({
      TURN_URLS: 'turn:relay.example.com:80, turn:relay.example.com:443?transport=tcp\nstun:relay.example.com:3478 javascript:x',
      TURN_USERNAME: 'u',
      TURN_CREDENTIAL: 'p',
    })
    expect(r.provider).toBe('static')
    expect(r.iceServers).toEqual([
      {
        urls: ['turn:relay.example.com:80', 'turn:relay.example.com:443?transport=tcp', 'stun:relay.example.com:3478'],
        username: 'u',
        credential: 'p',
      },
    ])
  })

  it('coturn: usuario con caducidad y HMAC-SHA1 del secreto', async () => {
    const now = 1_700_000_000_000
    const r = await resolveIceServers({ TURN_URLS: 'turn:t.example.com:3478', TURN_SECRET: 's3cret' }, { now: () => now })
    expect(r.provider).toBe('coturn')
    const [server] = r.iceServers
    expect(server.username).toBe(`${1_700_000_000 + 3600}:scrumpoker`)
    expect(server.credential).toBe(coturnCredentials('s3cret', 'scrumpoker', now).credential)
    expect(server.credential).toMatch(/^[A-Za-z0-9+/]+=*$/)
  })

  it('Cloudflare: pide credenciales temporales y normaliza la respuesta', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/key1/credentials/generate-ice-servers')
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer tok' })
      return new Response(JSON.stringify({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'a', credential: 'b' }] }))
    }) as unknown as typeof fetch
    const r = await resolveIceServers({ CLOUDFLARE_TURN_KEY_ID: 'key1', CLOUDFLARE_TURN_API_TOKEN: 'tok' }, { fetch: fetchMock })
    expect(r).toEqual({
      iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'a', credential: 'b' }],
      provider: 'cloudflare',
      ttl: 7200,
    })
  })

  it('Cloudflare: una respuesta con un solo objeto (endpoint antiguo) también vale', async () => {
    const fetchMock = (async () =>
      new Response(JSON.stringify({ iceServers: { urls: 'turn:x', username: 'a', credential: 'b' } }))) as unknown as typeof fetch
    const r = await resolveIceServers({ CLOUDFLARE_TURN_KEY_ID: 'k', CLOUDFLARE_TURN_API_TOKEN: 't' }, { fetch: fetchMock })
    expect(r.iceServers).toEqual([{ urls: ['turn:x'], username: 'a', credential: 'b' }])
  })

  it('Cloudflare: un error de la API se propaga para que GET degrade a STUN', async () => {
    const fetchMock = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch
    await expect(
      resolveIceServers({ CLOUDFLARE_TURN_KEY_ID: 'k', CLOUDFLARE_TURN_API_TOKEN: 't' }, { fetch: fetchMock }),
    ).rejects.toThrow('500')
  })
})
