# User-to-User Messaging (`Online > Messages...`)

webMARS supports optional direct messaging between authenticated BackMars users,
with plain-text messages, symbolic project links, private project copy
attachments, and configurable dual auto-expiration.

## Limits & Defaults

| Setting | Value |
| --- | --- |
| Message body | Plain text only, up to **1000 Unicode characters** |
| Recipient lookup | Unique **username** (`alice`, `@alice`) or numeric **user ID** (`42`, `#42`) |
| Expiration after sending | **Enabled by default (`7` days)**; configurable `1..90` days or disabled (`null`) |
| Expiration after reading | **Enabled by default (`60` minutes)**; configurable `1..1440` minutes (presets `5m`, `30m`, `1h`, `24h`) or disabled (`null`) |
| Public library attachment | Symbolic link only (`{ kind: "public", slug, revision, title }`) |
| Built-in example attachment | Symbolic link only (`{ kind: "example", exampleId, title }`) |
| Private project attachment | Full validated copy (`{ kind: "private", name, description, fileCount, sizeBytes, project }`, max `128` files / `1 MiB`) |
| Rate limit | `60` messages per user per hour |

When both timers are active, reading an unread message computes
`readAt + deleteAfterReadMinutes` and sets `expiresAt` to the **earlier** of the
existing send-expiration timestamp and the new post-read deadline.

## REST API (BackMars)

All endpoints require an authenticated session cookie (`401` when anonymous).
All responses are JSON and expired rows are purged automatically before queries.

### `GET /api/messages/users/lookup?q=<id-or-username>`
Resolves a recipient by positive integer ID (leading `#` accepted) or
case-insensitive unique username (leading `@` accepted). Returns minimal public
identity fields only (never email):
```json
{ "user": { "id": 42, "username": "alice" } }
```

### `GET /api/messages/conversations`
Returns active conversations for the current user, ordered by most recent
message, including `peer`, `unreadCount`, and `lastMessage` summary (private
attachment file payloads are omitted from list views to keep payloads light).

### `GET /api/messages/conversations/<peer_id>`
Returns active non-expired messages between the current user and `peer_id`.
Opening the thread atomically marks incoming unread messages as read, sets
`readAt`, and applies `deleteAfterReadMinutes` when enabled.
Returns `{ peer, messages, markedReadCount, serverTime }`.

### `GET /api/messages/<message_id>/attachment`
Returns the full attachment payload (`{ attachment }`) for an active message
where the current user is the sender or recipient (`404` otherwise, including
for expired or deleted messages and unrelated third-party users).

### `POST /api/messages`
Request body:
```json
{
  "recipientId": 42,
  "body": "Check this recursion example!",
  "attachment": { "kind": "example", "exampleId": "factorial", "title": "Factorial" },
  "expireAfterDays": 7,
  "deleteAfterReadMinutes": 60
}
```
`recipientUsername` may be supplied instead of `recipientId`. Either
`expireAfterDays` or `deleteAfterReadMinutes` (or both) may be `null` to
disable that auto-expiration rule. Returns `201 { message, recipient }`.

### `DELETE /api/messages/<message_id>[?forEveryone=1]`
Soft-deletes the message for the caller; when the sender passes
`forEveryone=1`, deletes the row for both parties immediately.
