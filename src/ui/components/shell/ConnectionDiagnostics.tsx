import { useState } from 'react'
import { Check, ClipboardCopy, Minus, RadioTower, X } from 'lucide-react'
import { FAILURE_STAGE_TEXT, useDiagnostics, type NetworkCheck } from '@/net/diagnostics'
import { copyToClipboard } from '@/lib/utils'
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

function summarize(check: NetworkCheck): string {
  if (check.signaling === 'blocked') return 'Esta red bloquea el servidor de señalización: la mesa no puede conectar desde aquí.'
  if (check.turn === 'ok') return 'La red permite el relay TURN: debería poder conectar aunque bloquee UDP.'
  if (check.turn === 'blocked') return 'El relay TURN configurado no responde desde esta red: la conexión depende de que permita UDP directo.'
  if (check.stun === 'none') return 'Sin STUN ni TURN la conexión directa es muy improbable: hace falta un servidor TURN alcanzable.'
  if (check.turn === 'not-configured') return 'Sin TURN configurado, la conexión depende de que la red permita UDP directo.'
  return 'La red parece permitir WebRTC. Si sigue fallando, revisa que la pestaña del anfitrión esté abierta.'
}

/** Explica en qué paso falló la conexión y permite comprobar la red y copiar el informe. */
export function ConnectionDiagnostics({ code }: { code: string }) {
  const lastFailure = useDiagnostics((s) => s.lastFailure)
  const check = useDiagnostics((s) => s.check)
  const checking = useDiagnostics((s) => s.checking)
  const runCheck = useDiagnostics((s) => s.runCheck)
  const [open, setOpen] = useState(false)
  const stage = lastFailure ? FAILURE_STAGE_TEXT[lastFailure.stage] : null

  const copy = async () => {
    const lines = [
      `Scrum Poker · diagnóstico · mesa ${code} · ${new Date().toISOString()}`,
      lastFailure ? `Fallo: ${lastFailure.stage} (${lastFailure.code}) — ${lastFailure.message}` : 'Fallo: sin registrar',
      ...(check
        ? [
            `Señalización: ${check.signaling} · STUN: ${check.stun} · TURN: ${check.turn} (${check.provider})`,
            `Candidatos ICE: ${check.candidateTypes.join(', ') || 'ninguno'} · ${check.durationMs} ms`,
            ...check.routes.map((r) => `  ${r.label}: ${r.ok ? 'OK' : 'sin respuesta'}${r.completed ? '' : ' (tiempo agotado)'} · ${r.ms} ms`),
          ]
        : ['Comprobación de red: no ejecutada']),
      `Navegador: ${navigator.userAgent}`,
    ]
    const ok = await copyToClipboard(lines.join('\n'))
    if (ok) toast.success('Diagnóstico copiado')
    else toast.error('No se pudo copiar')
  }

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

          {check && (
            <div className="flex flex-col gap-1.5">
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
              <p className="text-ink-2">{summarize(check)}</p>
              {check.routes.length > 0 && (
                <details className="mt-1">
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
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" icon={<ClipboardCopy className="size-4" strokeWidth={1.75} />} onClick={() => void copy()}>
              Copiar diagnóstico
            </Button>
            <Button size="sm" variant="secondary" loading={checking} onClick={() => void runCheck()}>
              {check ? 'Comprobar de nuevo' : 'Comprobar red'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
