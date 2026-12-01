# Scrum Poker

Mesa de **Planning Poker** en tiempo real para puntuar historias de usuario con tu equipo.
Es una aplicación 100 % frontend: no necesita backend ni registro. La mesa vive en el navegador
de quien la crea y el resto del equipo se conecta con un enlace o con el código de la mesa.

## Funcionalidades

- **Mesa visual**: los participantes se sientan alrededor de una mesa; cada uno muestra su carta
  boca abajo al votar y las cartas se voltean al revelar.
- **Compartir**: enlace directo (`/t/CÓDIGO`) o código de 6 caracteres para entrar.
- **Roles**: quien crea la mesa es el anfitrión y administrador; puede nombrar administradores.
  Los administradores revelan los votos, reinician la votación, pasan de ronda y expulsan
  participantes. El anfitrión además renombra la mesa y la cierra.
- **Rondas con historia de usuario**: cada ronda lleva el nombre de la HU que se está puntuando.
- **Puntaje final decidido por un administrador**: al cerrar la ronda se guarda la HU con el
  puntaje que el equipo decida (sugerido automáticamente a partir de los votos).
- **Historial** de rondas con votos, promedio, sugerido y puntaje final; exportable a CSV.
- **Nombres editables**: cada participante elige y edita su nombre.
- **Chat** de la mesa, **reacciones** con emojis que aparecen sobre cada participante,
  **sonidos** sintetizados para cada acción y **animaciones** suaves con framer-motion.
- **Avatares**: se generan a partir del nombre y se ven al escribirlo, antes de entrar. Los admins eligen
  entre 13 estilos, y toda la mesa los ve igual.
- Iconos ligeros de [lucide](https://lucide.dev).

## Créditos de avatares

Los avatares se generan con [DiceBear](https://www.dicebear.com). Atribución de los estilos que la lista
incluye (los de Thumbs, Lorelei, Notionists, Pixel Art, Shapes son CC0):

- Adventurer Neutral, de Lisa Wischofsky ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
- Big Smile, basado en Custom Avatar de Ashley Seo (CC BY 4.0).
- Fun Emoji, basado en Fun Emoji Set de Davis Uche (CC BY 4.0).
- Micah, basado en Avatar Illustration System de Micah Lanier (CC BY 4.0).
- Personas, basado en Personas by Draftbit (CC BY 4.0).
- Avataaars y Bottts, de Pablo Stanley (uso personal y comercial libre).

## Cómo correrlo

Requisitos: Node 20+.

```bash
npm install
```

Desarrollo:

```bash
npm run dev
```

Abre `http://localhost:5173` y crea una mesa. Para unirte, abre el enlace en otro navegador (por
ejemplo, Edge si la creaste en Chrome) o en otro dispositivo con la IP de tu equipo, que Vite muestra
al arrancar. La pestaña de quien crea la mesa debe seguir abierta.

Para entrar como otro participante en el mismo navegador, añade `?guest` al enlace en otra pestaña:
`http://localhost:5173/t/CÓDIGO?guest`. Sin conexión a internet, usa `npm run dev:local`, que solo
conecta pestañas del mismo navegador.

Build de producción (usa WebRTC entre dispositivos; se puede servir como sitio estático):

```bash
npm run build
```

Otros scripts: `npm run typecheck`, `npm test`, `npm run preview`.

## Redes corporativas y servidor TURN

WebRTC conecta directo entre navegadores, y muchas oficinas bloquean el tráfico UDP que necesita. Para
esos casos la app admite un servidor **TURN**, que encamina la conexión por TCP (puerto 443). Las
credenciales las entrega `GET /api/turn` ([api/turn.ts](api/turn.ts)), una función de Vercel sin estado
que las genera o las lee de variables de entorno, para que nunca viajen en el frontend. Sin configurar,
la app funciona solo con STUN, como hasta ahora.

Proveedores admitidos (variables en Vercel, o en `.env.local` para `npm run dev`; ver
[.env.example](.env.example)):

| Proveedor | Variables | Credenciales |
|---|---|---|
| Cloudflare TURN | `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_API_TOKEN` | temporales (2 h), generadas por API |
| coturn propio | `TURN_URLS`, `TURN_SECRET` [, `TURN_USERNAME`] | temporales (1 h), HMAC del secreto |
| Fijas (p. ej. Metered) | `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | las que des; quedan expuestas al cliente |

Para forzar que una conexión pase por TURN y comprobar que funciona, abre la mesa con `?relay` en la
URL. Si una conexión falla, el aviso de error incluye un **Diagnóstico de conexión**: dice en qué paso
se quedó (señalización, anfitrión ausente o canal WebRTC) y comprueba señalización, STUN y TURN desde
esa red, con un botón para copiar el informe.

## Despliegue en Vercel

El proyecto ya incluye `vercel.json`, así que no hace falta configurar nada ni definir variables de
entorno: el build de producción usa WebRTC.

Desde la web: sube el repositorio a GitHub e impórtalo en [vercel.com/new](https://vercel.com/new).

Desde la terminal:

```bash
npx vercel --prod
```

Compila con Node 22. Vercel solo sirve archivos estáticos: las mesas siguen viviendo en el navegador de
quien las crea, y los enlaces `/t/CÓDIGO` se resuelven hacia la app. La señalización usa el servidor
público de PeerJS, que no ofrece garantías de disponibilidad.

Entre redes muy restrictivas hace falta configurar un servidor TURN (sección anterior).

## Cómo funciona

```
cliente A ─┐                           ┌─ cliente C
           ├──►  ANFITRIÓN (creador) ◄─┤
cliente B ─┘   estado + reducer puro   └─ cliente D
               difunde proyecciones
```

- El navegador del anfitrión guarda el estado real de la mesa y aplica cada comando con un
  reducer puro (`src/domain/reducer.ts`). A cada cliente le envía una *proyección* en la que los
  votos ajenos van ocultos hasta que se revelan.
- Transportes intercambiables (`VITE_TRANSPORT`):
  - `local`: `BroadcastChannel`, pestañas del mismo navegador (con `npm run dev:local`; no necesita red).
  - `peer`: WebRTC con [PeerJS](https://peerjs.com) y su servidor público de señalización
    (por defecto en `npm run dev` y en el build de producción). Funciona entre dispositivos sin backend propio.
- El anfitrión persiste la mesa en `localStorage`: si cierra la pestaña o recarga, la mesa se pausa
  y se reanuda al volver a abrir el mismo enlace. Los clientes se reconectan solos.
- Cada navegador tiene una identidad local (`id` + secreto) para que los roles y las expulsiones se
  mantengan al reconectar sin posibilidad de suplantación.

Más detalle en [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Estructura

```
src/
  domain/   tipos, reducer puro, mazos, estadísticas, proyección (con tests)
  net/      protocolo, transportes (local / peer), sesiones de anfitrión y cliente
  store/    identidad local, store de la mesa (zustand), hooks, bus de eventos
  sound/    motor de sonido sintetizado (Web Audio) y mapeo de eventos a sonidos
  ui/       páginas, componentes de la mesa, chat, historial, reacciones, toasts, primitivas
  styles/   tokens de diseño (Tailwind v4)
```

## Limitaciones conocidas

- Si el anfitrión cierra el navegador, la mesa queda pausada hasta que vuelva (no hay servidor).
- El transporte `peer` depende del servidor público de PeerJS para el *handshake* inicial y de que
  la red permita WebRTC (la mayoría de redes domésticas y de oficina lo permiten).
