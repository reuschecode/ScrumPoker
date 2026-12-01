import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, LoaderCircle, RadioTower, RefreshCw } from 'lucide-react'
import { useDiagnostics } from '@/net/diagnostics'
import { Button, Panel } from '@/ui/primitives'
import { CopyReportButton, NetworkCheckResults } from '@/ui/components/shell/ConnectionDiagnostics'
import { Logo } from '@/ui/components/shell/Logo'
import { PageTransition } from '@/ui/components/shell/PageTransition'

/**
 * /diagnostico — comprueba desde esta red si Scrum Poker podrá conectar (señalización, STUN y TURN),
 * sin necesidad de tener una mesa. Pensada para enviársela a quien no consigue entrar.
 */
export function DiagnosticsPage() {
  const check = useDiagnostics((s) => s.check)
  const checking = useDiagnostics((s) => s.checking)
  const runCheck = useDiagnostics((s) => s.runCheck)
  const navigate = useNavigate()

  useEffect(() => {
    document.title = 'Diagnóstico de red · Scrum Poker'
    void runCheck()
    return () => {
      document.title = 'Scrum Poker'
    }
  }, [runCheck])

  return (
    <PageTransition className="min-h-dvh">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
        <header className="flex items-center justify-between gap-4">
          <Link to="/" className="rounded-md" aria-label="Ir al inicio">
            <Logo />
          </Link>
          <Button variant="ghost" size="sm" icon={<ArrowLeft className="size-4" strokeWidth={1.75} />} onClick={() => navigate('/')}>
            Volver al inicio
          </Button>
        </header>

        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
            <RadioTower className="size-6 text-accent" strokeWidth={1.75} aria-hidden />
            Diagnóstico de red
          </h1>
          <p className="mt-2 text-sm text-ink-2">
            Comprueba si desde esta red y este navegador se puede conectar a una mesa. No envía nada de lo que escribes en
            la app; solo prueba los servidores de conexión. Si alguien no consigue entrar, pásale este enlace y pídele que
            te envíe el informe con «Copiar diagnóstico».
          </p>
        </div>

        <Panel>
          {check ? (
            <NetworkCheckResults check={check} showVerdict />
          ) : (
            <p className="flex items-center gap-2 text-sm text-ink-2" role="status" aria-live="polite">
              <LoaderCircle className="size-4 animate-spin text-accent" strokeWidth={1.75} aria-hidden />
              Comprobando la red… tarda unos segundos.
            </p>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {check && <CopyReportButton context="diagnóstico" />}
            <Button
              size="sm"
              variant="secondary"
              loading={checking}
              icon={<RefreshCw className="size-4" strokeWidth={1.75} />}
              onClick={() => void runCheck()}
            >
              {check ? 'Comprobar de nuevo' : 'Comprobando…'}
            </Button>
          </div>
        </Panel>

        <p className="text-xs text-ink-3">
          Qué se comprueba: el servidor de señalización que presenta a los participantes, los servidores STUN que descubren tu
          IP pública y el relay TURN que encamina la conexión cuando la red bloquea el tráfico directo.
        </p>
      </div>
    </PageTransition>
  )
}
