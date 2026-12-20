# API and socket reference

The exact shapes are in code and shared by both sides: request bodies in
[shared/src/schemas](../shared/src/schemas), responses in
[shared/src/models.ts](../shared/src/models.ts) and socket events in
[shared/src/socket.ts](../shared/src/socket.ts).

## Rules for every request

- Signing in sets two httpOnly cookies: an access token (15 minutes) and a refresh token (7 days).
- `POST`, `PUT`, `PATCH` and `DELETE` need the header `X-CSRF-Token` with the value of the
  `csrf_token` cookie. Any API response sets that cookie if it is missing.
- When a request fails with `401` and code `UNAUTHORIZED`, call `POST /api/auth/refresh` and repeat it once.
- All ids are strings and all dates are ISO 8601.

Errors always look like this. `requestId` matches the `X-Request-Id` header and the server logs.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are invalid",
    "requestId": "0b9f6c1e-...",
    "details": [{ "path": "body.email", "message": "Enter a valid email address" }]
  }
}
```

Codes are listed in [shared/src/api.ts](../shared/src/api.ts).

## Authentication

| Method and path                        | Body                                           | Returns                       |
| -------------------------------------- | ---------------------------------------------- | ----------------------------- |
| `POST /api/auth/register`              | `username`, `email`, `password`, `displayName` | The account. Signs in.        |
| `POST /api/auth/login`                 | `identifier` (email or username), `password`   | The account                   |
| `POST /api/auth/logout`                |                                                | 204                           |
| `POST /api/auth/logout-all`            |                                                | 204                           |
| `POST /api/auth/refresh`               |                                                | 204 and new cookies           |
| `GET /api/auth/me`                     |                                                | The account                   |
| `GET /api/auth/verify-email/:token`    |                                                | 204                           |
| `POST /api/auth/resend-verification`   |                                                | 204                           |
| `POST /api/auth/forgot-password`       | `email`                                        | 204, whether or not it exists |
| `POST /api/auth/reset-password/:token` | `password`                                     | 204. Ends every session.      |
| `PATCH /api/auth/change-password`      | `currentPassword`, `newPassword`               | 204. Ends the other sessions. |
| `GET /api/auth/sessions`               |                                                | Signed-in devices             |
| `DELETE /api/auth/sessions/:id`        |                                                | 204                           |

Everything below needs a signed-in user. Everything except your own account also needs a verified
email address; otherwise the answer is `403` with code `EMAIL_NOT_VERIFIED`.

## Users

| Method and path               | Body                               | Returns                            |
| ----------------------------- | ---------------------------------- | ---------------------------------- |
| `PATCH /api/users/me`         | `displayName?`, `bio?`             | The account                        |
| `DELETE /api/users/me`        | `password`                         | 204                                |
| `POST /api/users/me/avatar`   | Multipart `file`                   | The account                        |
| `DELETE /api/users/me/avatar` |                                    | The account                        |
| `GET /api/users/:id/avatar`   |                                    | The image                          |
| `GET /api/users/search?q=`    |                                    | People by username or display name |
| `GET /api/users/blocked`      |                                    | People you blocked                 |
| `PUT /api/users/:id/block`    |                                    | 204. `DELETE` unblocks.            |
| `POST /api/users/:id/report`  | `reason`, `details?`, `messageId?` | 204                                |

## Conversations, messages and calls

| Method and path                                 | Body or query        | Returns                                  |
| ----------------------------------------------- | -------------------- | ---------------------------------------- |
| `GET /api/conversations`                        |                      | Your conversations, newest first         |
| `POST /api/conversations/direct`                | `userId`             | The conversation, new or existing        |
| `POST /api/conversations/group`                 | `name`, `memberIds`  | The new group                            |
| `GET /api/conversations/:id`                    |                      | The conversation                         |
| `PATCH /api/conversations/:id`                  | `name`               | 204. Admins only.                        |
| `POST /api/conversations/:id/members`           | `userIds`            | 204. Admins only.                        |
| `DELETE /api/conversations/:id/members/:userId` |                      | 204. Admins only.                        |
| `PUT /api/conversations/:id/admins/:userId`     |                      | 204. Admins only. `DELETE` undoes it.    |
| `POST /api/conversations/:id/leave`             |                      | 204                                      |
| `GET /api/conversations/:id/messages`           | `?cursor=&limit=`    | `{ messages, nextCursor }`, newest first |
| `POST /api/conversations/:id/attachments`       | Multipart, see below | The new message                          |
| `GET /api/messages/:id/attachment`              |                      | The file. Supports byte ranges.          |
| `GET /api/calls`                                |                      | Your recent calls                        |
| `GET /api/calls/ice-servers`                    |                      | STUN and TURN servers                    |
| `GET /api/health`                               |                      | Status. No sign-in needed.               |

An attachment upload has the fields `clientId` (a UUID), `kind` (`attachment` or `voice`),
`content?`, `replyTo?`, and for voice messages `durationMs?` and `waveform?` (heights from 0 to 100,
separated by commas). The `file` part comes last.

## Socket events

The socket uses the same access cookie. A missing or expired token fails the connection with the
message `unauthorized`: refresh the session and connect again. The server closes the socket when the
session is revoked.

Wait for `ready` before relying on events, and fetch conversations and messages again each time it
arrives, because events during an interruption are not repeated.

Events from the client are answered with `{ ok: true, data }` or `{ ok: false, error: { code, message } }`.

| Client to server              | Payload                                                      |
| ----------------------------- | ------------------------------------------------------------ |
| `message:send`                | `conversationId`, `clientId`, `content`, `replyTo?`          |
| `message:edit`                | `messageId`, `content`                                       |
| `message:delete`              | `messageId`                                                  |
| `message:react`               | `messageId`, `emoji`, `active`                               |
| `message:read`                | `conversationId`, `messageId`: everything up to this message |
| `message:delivered`           | The same                                                     |
| `typing:start`, `typing:stop` | `conversationId`                                             |
| `call:offer`                  | `callId`, `calleeId`, `sdp`                                  |
| `call:answer`                 | `callId`, `sdp`                                              |
| `call:ice-candidate`          | `callId`, `candidate`                                        |
| `call:reject`                 | `callId`                                                     |
| `call:end`                    | `callId`, `failed?`                                          |
| `call:resume`                 | `callId`, after the socket reconnects during a call          |

`clientId` is a UUID chosen by the sender. Sending the same one again returns the stored message
instead of creating a second one.

| Server to client                    | Payload                                    |
| ----------------------------------- | ------------------------------------------ |
| `ready`                             |                                            |
| `message:new`, `message:edit`       | The message                                |
| `message:delete`                    | `conversationId`, `messageId`, `deletedAt` |
| `message:reaction`                  | `conversationId`, `messageId`, `reactions` |
| `message:read`, `message:delivered` | `conversationId`, `userId`, `upTo`         |
| `typing:start`, `typing:stop`       | `conversationId`, `userId`                 |
| `presence:update`                   | `userId`, `online`, `lastSeenAt`           |
| `conversation:updated`              | The conversation                           |
| `conversation:removed`              | `conversationId`                           |
| `call:offer`                        | `callId`, `caller`, `sdp`                  |
| `call:answer`                       | `callId`, `sdp`                            |
| `call:ice-candidate`                | `callId`, `candidate`                      |
| `call:reject`, `call:busy`          | `callId`                                   |
| `call:end`                          | `callId`, `reason`                         |
