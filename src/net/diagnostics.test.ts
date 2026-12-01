import { describe, expect, it } from 'vitest'
import { describeIceUrl } from './diagnostics'

describe('describeIceUrl', () => {
  it.each([
    ['stun:stun.cloudflare.com:3478', 'stun', 'STUN UDP 3478'],
    ['turn:turn.cloudflare.com:3478?transport=udp', 'turn', 'TURN UDP 3478'],
    ['turn:turn.cloudflare.com:80?transport=tcp', 'turn', 'TURN TCP 80'],
    ['turns:turn.cloudflare.com:5349?transport=tcp', 'turn', 'TURN TLS 5349'],
    ['turns:turn.cloudflare.com:443?transport=tcp', 'turn', 'TURN TLS 443'],
    ['turn:relay.example.com', 'turn', 'TURN UDP 3478'],
    ['turns:relay.example.com', 'turn', 'TURN TLS 5349'],
  ])('%s → %s %s', (url, kind, label) => {
    expect(describeIceUrl(url)).toEqual({ kind, label })
  })
})
