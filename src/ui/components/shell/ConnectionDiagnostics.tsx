import { useState } from 'react'
import { Check, ClipboardCopy, Minus, RadioTower, X } from 'lucide-react'
import { FAILURE_STAGE_TEXT, useDiagnostics, type LastFailure, type NetworkCheck } from '@/net/diagnostics'
import { cn, copyToClipboard } from '@/lib/utils'
import { Button } from '@/ui/primitives'
import { toast } from '@/ui/toast/toastStore'

type Verdict = 'ok' | 'bad' | 'neutral'

function rows(check: NetworkCheck): Array<{ label: string; value: string; verdict: Verdict }> {
  return [
    {
      label: 'Señalización (0.peerjs.com)',
      value: check.signaling === 'ok' ? 'alcanzable' : 'bloqueada',
      verdict: check.signaling === 'ok' ? 'ok' : 'bad',
    },
    {
      label: 'STUN (IP pública)',
      value: check.stun === 'ok' ? 'OK' : 'sin respuesta',
      verdict: check.stun === 'ok' ? 'ok' : 'bad',
    },
    {
      label: 'TURN (relay)',
      value:
        check.turn === 'ok' ? `OK (${check.provider})` : check.turn === 'blocked' ? 'configurado, pero no responde' : 'no configurado',
      verdict: check.turn === 'ok' ? 'ok' : check.turn === 'blocked' ? 'bad' : 'neutral',
    },
  ]
}

/** Veredicto global: ¿podrá esta red usar la mesa? */
export function verdictFor(check: NetworkCheck): { level: 'ok' | 'maybe' | 'bad'; title: string; detail: string } {
  if (check.signaling === 'blocked') {
    return {
      level: 'bad',
      title: 'Esta red no puede usar Scrum Poker',
      detail: 'Bloquea el servidor de señalización (0.peerjs.com), así que no se puede crear ni entrar a una mesa desde aquí.',
    }
  }
  if (check.turn === 'ok') {
    return {
      level: 'ok',
      title: 'Esta red puede usar Scrum Poker',
      detail: 'El relay TURN responde: la conexión funcionará aunque la red bloquee el tráfico UDP directo.',
    }
  }
  if (check.turn === 'blocked') {
    return {
      level: check.stun === 'ok' ? 'maybe' : 'bad',
      title: check.stun === 'ok' ? 'Puede fallar desde esta red' : 'Esta red probablemente no puede usar Scrum Poker',
      detail:
        'El relay TURN está bloqueado. Solo conectará si la red deja pasar WebRTC directo, y las redes corporativas no suelen hacerlo. Pide a TI que permita el tráfico hacia el relay (detalle abajo).',
    }
  }
  if (check.stun === 'none') {
    return {
      level: 'bad',
      title: 'Esta red probablemente no puede usar Scrum Poker',
      detail: 'No responde ningún servidor STUN ni hay TURN configurado: la conexión directa es muy improbable.',
    }
  }
  return {
    level: 'maybe',
    title: 'Probablemente funcione',
    detail: 'No hay TURN configurado, así que la conexión depende de que ambas redes permitan WebRTC directo.',
  }
}

export function summarize(check: NetworkCheck): string {
  return verdictFor(check).detail
}

/** IPs que Cloudflare publica para que un firewall permita su TURN. */
const CLOUDFLARE_TURN_ALLOWLIST = ['141.101.90.1', '162.159.207.1', '2a06:98c1:3200::1', '2606:4700:48::1']

export function buildReport(check: NetworkCheck | null, lastFailure: LastFailure | null, context: string): string {
  return [
    `Scrum Poker · diagnóstico · ${context} · ${new Date().toISOString()}`,
    lastFailure ? `Fallo: ${lastFailure.stage} (${lastFailure.code}) — ${lastFailure.message}` : 'Fallo: sin registrar',
    ...(check
      ? [
          `Veredicto: ${verdictFor(check).title}`,
          `Señalización: ${check.signaling} · STUN: ${check.stun} · TURN: ${check.turn} (${check.provider})`,
          `Candidatos ICE: ${check.candidateTypes.join(', ') || 'ninguno'} · ${check.durationMs} ms`,
          ...check.routes.map((r) => `  ${r.label}: ${r.ok ? 'OK' : 'sin respuesta'}${r.completed ? '' : ' (tiempo agotado)'} · ${r.ms} ms`),
        ]
      : ['Comprobación de red: no ejecutada']),
    `Navegador: ${navigator.userAgent}`,
  ].join('\n')
}

/** Resultados de la comprobación: filas, veredicto, rutas y, si hace falta, qué pedir a TI. */
export function NetworkCheckResults({ check, showVerdict = false }: { check: NetworkCheck; showVerdict?: boolean }) {
  const verdict = verdictFor(check)
  const blockedCloudflare = check.turn === 'blocked' && check.provider === 'cloudflare'
  return (
    <div className="flex flex-col gap-2 text-xs">
      {showVerdict && (
        <div
          className={cn(
            'rounded-lg border px-3 py-2',
            verdict.level === 'ok' && 'border-mint/30 bg-mint-soft',
            verdict.level === 'maybe' && 'border-warn/30 bg-warn-soft',
            verdict.level === 'bad' && 'border-danger/30 bg-danger-soft',
          )}
          role="status"
        >
          <p className="text-sm font-bold text-ink">{verdict.title}</p>
          <p className="mt-0.5 text-ink-2">{verdict.detail}</p>
        </div>
      )}
      <ul className="flex flex-col gap-1">
        {rows(check).map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-3">
            <span className="text-ink-2">{r.label}</span>
            <span className="inline-flex items-center gap-1 font-semibold text-ink">
              {r.verdict === 'ok' ? (
                <Check className="size-3.5 text-mint" strokeWidth={2} aria-hidden />
              ) : r.verdict === 'bad' ? (
                <X className="size-3.5 text-danger" strokeWidth={2} aria-hidden />
              ) : (
                <Minus className="size-3.5 text-ink-3" strokeWidth={2} aria-hidden />
              )}
              {r.value}
            </span>
          </li>
        ))}
      </ul>
      {!showVerdict && <p className="text-ink-2">{verdict.detail}</p>}
      {check.routes.length > 0 && (
        <details className="mt-1" open={showVerdict}>
          <summary className="cursor-pointer text-ink-3 hover:text-ink-2">Detalle por ruta</summary>
          <ul className="mt-1 flex flex-col gap-0.5">
            {check.routes.map((r) => (
              <li key={r.url} className="flex items-center justify-between gap-3 font-mono text-[11px]">
                <span className="text-ink-2">{r.label}</span>
                <span className={r.ok ? 'text-mint' : 'text-ink-3'}>
                  {r.ok ? 'OK' : r.completed ? 'sin respuesta' : 'sin respuesta (tiempo agotado)'}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {blockedCloudflare && (
        <details className="mt-1">
          <summary className="cursor-pointer text-ink-3 hover:text-ink-2">Qué pedir a TI</summary>
          <p className="mt-1 text-ink-2">
            Permitir el tráfico saliente hacia <code className="font-mono">turn.cloudflare.com</code> en estas IPs, al menos por
            443/tcp (TLS) y, si es posible, 3478/udp y 3478/tcp:
          </p>
          <ul className="mt-1 font-mono text-[11px] text-ink">
            {CLOUDFLARE_TURN_ALLOWLIST.map((ip) => (
              <li key={ip}>{ip}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

export function CopyReportButton({ context }: { context: string }) {
  const check = useDiagnostics((s) => s.check)
  const lastFailure = useDiagnostics((s) => s.lastFailure)
  const copy = async () => {
    const ok = await copyToClipboard(buildReport(check, lastFailure, context))
    if (ok) toast.success('Diagnóstico copiado')
    else toast.error('No se pudo copiar')
  }
  return (
    <Button size="sm" variant="ghost" icon={<ClipboardCopy className="size-4" strokeWidth={1.75} />} onClick={() => void copy()}>
      Copiar diagnóstico
    </Button>
  )
}

/** Explica en qué paso falló la conexión y permite comprobar la red y copiar el informe. */
export function ConnectionDiagnostics({ code }: { code: string }) {
  const lastFailure = useDiagnostics((s) => s.lastFailure)
  const check = useDiagnostics((s) => s.check)
  const checking = useDiagnostics((s) => s.checking)
  const runCheck = useDiagnostics((s) => s.runCheck)
  const [open, setOpen] = useState(false)
  const stage = lastFailure ? FAILURE_STAGE_TEXT[lastFailure.stage] : null

  return (
    <div className="mt-4 rounded-lg border border-line bg-surface/60 text-left">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-ink-2 hover:text-ink"
      >
        <span className="flex items-center gap-1.5">
          <RadioTower className="size-3.5" strokeWidth={1.75} aria-hidden />
          Diagnóstico de conexión
        </span>
        <span aria-hidden>{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-line px-3 py-3 text-xs">
          {stage ? (
            <div>
              <p className="font-semibold text-ink">{stage.title}</p>
              <p className="mt-0.5 text-ink-2">{stage.detail}</p>
            </div>
          ) : (
            <p className="text-ink-2">Todavía no hay un intento fallido que analizar.</p>
          )}
          {check && <NetworkCheckResults check={check} />}
          <div className="flex flex-wrap justify-end gap-2">
            <CopyReportButton context={`mesa ${code}`} />
            <Button size="sm" variant="secondary" loading={checking} onClick={() => void runCheck()}>
              {check ? 'Comprobar de nuevo' : 'Comprobar red'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
