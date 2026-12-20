# Chat app

Real-time chat with groups, attachments, voice messages and voice calls. Built with MongoDB,
Express, React, Node.js and TypeScript.

- [API and socket reference](docs/API.md)
- [Architecture and decisions](docs/PLAN.md)

## Run it

You need Node.js 22.22.2 or newer and Docker Desktop, running.

```sh
npm install
npm run setup
npm run services:up
npm run seed
npm run dev
```

`setup` creates `server/.env` with fresh secrets. `seed` adds demo users and is optional.

| Address               | What it is                                                                  |
| --------------------- | --------------------------------------------------------------------------- |
| http://localhost:5173 | The app                                                                     |
| http://localhost:8025 | Mailpit, which catches verification and reset emails. None are really sent. |

The demo users are `alice`, `bob`, `carol` and `dave`, all with the password `Password123`. They are
for development only, and `seed` refuses to run in production.

### Try it as two people

Open http://localhost:5173 and http://127.0.0.1:5173. The browser keeps separate cookies for the two
addresses, so you can sign in as a different person in each. The microphone works on both. From
another device you need HTTPS, because browsers only allow the microphone on secure pages.

## Commands

| Command                                 | Purpose                                              |
| --------------------------------------- | ---------------------------------------------------- |
| `npm run dev`                           | Run the server and client with hot reload            |
| `npm run check`                         | Lint, formatting, types, tests and builds            |
| `npm test`                              | Tests only. Needs the Docker database.               |
| `npm run build`                         | Production builds in `server/dist` and `client/dist` |
| `npm start`                             | Run the built server                                 |
| `npm run services:up` / `services:down` | Start or stop MongoDB and Mailpit. Data is kept.     |

Tests create throwaway databases and never touch the development data. Set `TEST_MONGODB_URI` to
use another MongoDB server.

## Configuration

The server reads `server/.env` and refuses to start when something is missing or invalid.
[server/.env.example](server/.env.example) describes every variable.

| Variable                                                     | Required | Purpose                                               |
| ------------------------------------------------------------ | -------- | ----------------------------------------------------- |
| `MONGODB_URI`                                                | yes      | Local MongoDB or an Atlas connection string           |
| `CLIENT_ORIGINS`                                             | yes      | Allowed addresses. Links in emails use the first one. |
| `JWT_ACCESS_SECRET`, `JWT_EMAIL_SECRET`                      | yes      | Two different random strings                          |
| `SMTP_URL`, `MAIL_FROM`                                      | yes      | Outgoing email                                        |
| `NODE_ENV`, `PORT`, `LOG_LEVEL`                              |          | Defaults: `development`, `4000`, `info`               |
| `TRUST_PROXY_HOPS`                                           |          | Number of reverse proxies in front of the server      |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`                     |          | General request limit per IP address                  |
| `BCRYPT_COST`                                                |          | Password hashing cost, at least 12                    |
| `UPLOAD_DIR`                                                 |          | Folder for uploaded files                             |
| `CLIENT_DIST_DIR`                                            |          | Lets the API server also serve the built client       |
| `STUN_URLS`, `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` |          | Servers that help voice calls connect                 |

## Production

1. Run `npm ci` and `npm run build`.
2. Set `NODE_ENV=production`, `CLIENT_DIST_DIR=../client/dist`, `CLIENT_ORIGINS` to your HTTPS
   address, and new secrets. Cookies are then marked `Secure`.
3. Run `npm start` behind a reverse proxy that ends HTTPS and forwards WebSockets, and set
   `TRUST_PROXY_HOPS=1`.
4. Use a real SMTP server, and a TURN server such as coturn. Without TURN, calls fail for people on
   networks that block direct connections.

The client and the API must share one site, because the cookies are `SameSite=Strict`.

### Known limits

- Run one server instance. Presence, active calls and rate limits are kept in memory, so more
  instances would need Redis.
- Uploads are stored on the server's disk. To use S3, implement
  [`StorageProvider`](server/src/storage/StorageProvider.ts).
- Uploaded photos keep their metadata, which can include the place where they were taken.
- Files are checked by type but not scanned for viruses.
- Reports are stored in the `reports` collection. There is no screen for reviewing them.
- Messages are not end-to-end encrypted. Call audio goes directly between the two people, encrypted.

## Security

- Passwords are hashed with bcrypt. Five failed logins lock the account for up to 15 minutes.
- Refresh tokens are stored as hashes and replaced at every use. Using an old one again ends all of
  that person's sessions.
- Logging out, changing the password or removing a device takes effect at once, also for open sockets.
- Login and password reset answer the same way whether or not an account exists.
- Every change needs a CSRF token and an allowed origin. Every request and socket event is validated.
- The type of an uploaded file is read from its content, and only members of the conversation can
  download it.

## Layout

```
client/   React app: auth, chat, calls, settings
server/   Express API and Socket.IO: routes, controllers, services, models, sockets
shared/   Types, limits and validation used by both sides
docs/     API reference and architecture
```
