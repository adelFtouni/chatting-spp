# Architecture and decisions

All seven phases of the project are built: scaffold, authentication, text chat, attachments and live
state, voice messages, voice calls, and polish.

## Overview

```
Browser ── HTTP /api ──────► Express ─► routes ─► middleware ─► controllers ─► services ─► models ─► MongoDB
   │                            │
   ├── Socket.IO /socket.io ───►│  (same access-token cookie, checked at the handshake)
   └── WebRTC audio ◄──────────── peer to peer; the server only relays signaling
```

- **server/**: controllers translate HTTP to service calls, services hold the business rules, and
  models own persistence. Socket handlers call the same services, so a rule such as "blocked people
  cannot message each other" lives in one place.
- **client/**: TanStack Query owns server data, and socket events update its cache. Zustand owns the
  state that exists only in the browser: unsent messages, drafts, typing, the current call.
- **shared/**: types, limits, validation schemas and socket event contracts.

In development Vite forwards `/api` and `/socket.io` to the server, so the browser sees one origin.

## How the difficult parts work

**Sessions.** One session document per device. The refresh token is replaced in one atomic update,
so two simultaneous refreshes cannot both succeed. Old hashes are kept, and presenting one ends all
sessions of that user. The client shares one refresh between failed requests, and a browser lock
makes other tabs wait; otherwise normal parallel requests would look like a stolen token.

**Sending messages.** Each message has an id chosen by the client. It is shown at once and stays in
an outbox until the server confirms it, also while offline. Sending it twice stores it once.

**Reconnecting.** The server announces `ready` after the socket has joined all its rooms. The client
then fetches conversations and messages again, so nothing that happened in between is missed.

**Read and delivered.** Both mean "everything up to this message". In a group, the ticks change once
the status is true for everyone.

**Calls.** Socket.IO relays the WebRTC offer, answer and candidates after checking that both people
may talk to each other. An unanswered call ends after 30 seconds. If the signaling connection drops
during a call, the audio continues and the client has 10 seconds to reclaim the call.

## Decisions

| Choice                                  | Reason                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------- |
| Logging out everywhere works at once    | Costs one database read per request; a pure JWT would stay valid for up to 15 minutes |
| A third workspace, `shared/`            | Types are shared without the client and server importing from each other              |
| TypeScript 6.0, not 7                   | typescript-eslint does not support 7 yet                                              |
| React Router 7, not 8                   | Version 8 requires React 19; the brief asks for React 18                              |
| Node 22.22.2 or newer                   | Helmet 9, Vitest 5 and jsdom 31 no longer support Node 20                             |
| Docker runs only MongoDB and Mailpit    | Hot reload is faster on the host, especially on Windows                               |
| Tests use the MongoDB from Docker       | An in-memory MongoDB would be a separate download of almost 900 MB                    |
| Cookies are `Secure` only in production | Not every browser accepts secure cookies on http://localhost                          |
| One server instance                     | Simple to run; several would need Redis for presence, calls, rooms and rate limits    |
