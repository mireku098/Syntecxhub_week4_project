# Week 4 - Role-Based User Management and Audit Trail

This document summarizes the Week 4 additions to the Notes API: user roles, blocked accounts, admin-only user management, and an audit log stored in MongoDB. The existing Notes API is described in `README.md`.

## Week 4 requirements completed

- Added `role` and `isBlocked` fields to the User model.
- Added the user's role to the JWT at login.
- Added authentication checks for missing/invalid tokens, deleted accounts, blocked accounts, and tokens whose role no longer matches the current database role.
- Added middleware that restricts selected routes to admins.
- Added admin endpoints to promote/demote, block/unblock, and delete users.
- Added an AuditLog model and an admin-only endpoint to search logs by user, action, and date range.

## User model changes

`models/User.js` now includes:

| Field | Type | Behavior |
| --- | --- | --- |
| `role` | String | Enum: `user` or `admin`; defaults to `user` |
| `isBlocked` | Boolean | Defaults to `false` |

The registration route does not accept role or block status from the client, so a new account is a regular, unblocked user. Passwords continue to be stored as bcrypt hashes and are not returned in user responses.

## Authentication and admin authorization

Login returns a JWT containing the user's MongoDB ID and role. `middleware/auth.js` verifies the token, loads the current user, rejects blocked/deleted accounts, and rejects tokens with a role that is stale compared with the database. It sets `req.userId` and `req.userRole` for later middleware and routes.

`middleware/requireAdmin.js` checks `req.userRole`. Admin endpoints use both middlewares in this order:

```js
auth, requireAdmin
```

Expected access errors:

- Missing, invalid, or expired token: **401 Authentication required**.
- Token role no longer matches the database role: **401 Please log in again**.
- Blocked account: **403 Account is blocked**.
- Valid non-admin token on an admin route: **403 Admin access required**.

Login tokens expire three hours after issue. This is a fixed lifetime, not an inactivity timeout. The current implementation does not renew tokens after activity.

### First admin setup

The public registration route intentionally cannot create admins. For local development, promote the first admin directly in MongoDB Compass by changing that user's `role` to `admin` and keeping `isBlocked` as Boolean `false`. Then log in again to receive a token with the updated role. Do not expose a public self-promotion endpoint.

## Admin API

Base URL for local development: `http://localhost:3000`.

Set Postman Authorization to **Bearer Token** for each admin request and paste only the token value. Do not include quotation marks. Admin routes require a valid admin token.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| PATCH | `/admin/users/:id/role` | Promote or demote a user |
| PATCH | `/admin/users/:id/block` | Block or unblock a user |
| DELETE | `/admin/users/:id` | Delete a user and their notes |
| GET | `/admin/audit-logs` | Search audit entries |

### Change role

`PATCH /admin/users/<user-id>/role`

```json
{
  "role": "admin"
}
```

Allowed roles are `user` and `admin`. Expect **200** with the updated role. Invalid role or user ID returns **400**; missing user returns **404**. A role change invalidates the target user's existing token; they must log in again.

### Block or unblock a user

`PATCH /admin/users/<user-id>/block`

```json
{
  "isBlocked": true
}
```

Send the JSON Boolean `false` to unblock. Expect **200** with the updated block status. Invalid ID or non-Boolean value returns **400**; missing user returns **404**. An admin cannot block their own account. A blocked user's login and existing protected requests return **403**.

### Delete a user

`DELETE /admin/users/<user-id>` has no request body. It deletes the user's notes, records a `user_deleted` audit entry, and deletes the user. Expect **200**. Invalid ID returns **400**, missing user returns **404**, and an admin cannot delete their own account or the last admin account.

The audit record keeps the target ID and username in its details. When fetching logs, the deleted target no longer exists to populate, so the populated `targetUserId` may be `null`.

## Audit trail

`models/AuditLog.js` stores:

- `actorId`: User ID of the person who performed the action.
- `targetUserId`: User ID of the account affected.
- `action`: constrained action name.
- `details`: short description; never store passwords or password hashes here.
- `createdAt` and `updatedAt`: supplied by Mongoose timestamps.

The current admin routes record `role_changed`, `user_blocked`, `user_unblocked`, and `user_deleted` actions.

### Search logs

`GET /admin/audit-logs` supports optional query parameters:

| Query parameter | Meaning |
| --- | --- |
| `userId` | Match logs where this user is either the actor or target |
| `action` | Match an allowed action exactly |
| `from` | Start date, `YYYY-MM-DD`, inclusive in UTC |
| `to` | End date, `YYYY-MM-DD`, inclusive in UTC |

Example:

```text
GET /admin/audit-logs?userId=<user-id>&action=role_changed&from=2026-12-01&to=2026-12-04
```

Expect **200** with matching entries, sorted newest first and limited to 100. Invalid user IDs, dates, or action names return **400**. A regular user token returns **403**.

## Postman verification checklist

1. Log in as a regular user and call `PATCH /admin/users/<id>/role` with `{"role":"admin"}`. Expect **403 Admin access required**.
2. Log in as an admin and promote a test user. Expect **200** and a MongoDB audit record with `action: "role_changed"`. Log in as the promoted user again and confirm the new token has the updated role.
3. Block a test user with `{"isBlocked":true}`. Expect **200**. Try that user's existing token against a protected endpoint and try logging in; both should return **403**. Unblock with `{"isBlocked":false}`.
4. Delete a disposable test user. Expect **200**. Confirm the user and their notes are gone and an audit entry with `action: "user_deleted"` remains.
5. As admin, fetch logs without filters, then use `userId`, `action`, and date filters. Expect matching results. Use an invalid filter value and expect **400**.
6. Use a regular user's token on `/admin/audit-logs`; expect **403**.

These checks were performed manually in Postman. No automated test suite was run.

## Week 4 screenshots

Screenshots of Postman results are stored in `screenshots/`:

- [`updateRole.png`](screenshots/updateRole.png)
- [`blockUser.png`](screenshots/blockUser.png)
- [`deleteUser.png`](screenshots/deleteUser.png)
- [`deleteaudit.png`](screenshots/deleteaudit.png)

The same directory also contains Week 3 note API screenshots.
