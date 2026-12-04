# Notes API and Role-Based User Management

A REST API for user accounts and private notes, built with Node.js, Express, MongoDB, and Mongoose. It includes JWT authentication, role-protected admin user management, and an audit log for administrative account actions.

## Features

- Registration with bcrypt password hashing.
- Login with a JSON Web Token (JWT).
- Authenticated note operations with ownership checks.
- Separate active and archived note lists.
- Archive and restore behavior with timestamps.
- User roles (`user` and `admin`) and account blocking.
- Admin-only promotion, blocking, deletion, and audit-log search.
- User and note data stored in separate MongoDB collections.

## Requirements

- Node.js and npm.
- MongoDB Community Server or another MongoDB connection string.

## Setup

1. Install dependencies:

   ```powershell
   npm.cmd install
   ```

2. Create a `.env` file in the project root. Example:

   ```env
   MONGODB_URI=mongodb://localhost:27017/syntecxhub_project_db
   JWT_SECRET=replace-with-a-private-random-secret
   PORT=3000
   ```

   Keep `.env` private. It is excluded by `.gitignore`.

3. Start the development server:

   ```powershell
   npm.cmd run dev
   ```

   The server connects to MongoDB before listening. The default base URL is `http://localhost:3000`.

## API reference

Send JSON request bodies with `Content-Type: application/json`. Every `/notes` and `/admin` endpoint requires a valid JWT in the Authorization header. Admin endpoints also require the signed-in user to have the `admin` role:

```text
Authorization: Bearer YOUR_TOKEN
```

| Method | Endpoint | Authentication | Purpose |
| --- | --- | --- | --- |
| GET | `/` | No | Health check |
| POST | `/auth/register` | No | Register an account |
| POST | `/auth/login` | No | Log in and receive a token |
| POST | `/notes` | Yes | Create a note |
| GET | `/notes` | Yes | List active notes for the signed-in user |
| GET | `/notes/archived` | Yes | List archived notes for the signed-in user |
| GET | `/notes/:id` | Yes | Get one owned note by ID, active or archived |
| PATCH | `/notes/:id` | Yes | Update heading and/or content of an active note |
| PATCH | `/notes/:id/archive` | Yes | Archive an active note |
| PATCH | `/notes/:id/restore` | Yes | Restore an archived note |
| PATCH | `/admin/users/:id/role` | Admin | Promote or demote a user |
| PATCH | `/admin/users/:id/block` | Admin | Block or unblock a user |
| DELETE | `/admin/users/:id` | Admin | Delete a user and their notes |
| GET | `/admin/audit-logs` | Admin | Search audit records |

### Admin request examples

Change a user's role:

```json
{
  "role": "admin"
}
```

Block or unblock a user (use a JSON Boolean, not a quoted string):

```json
{
  "isBlocked": true
}
```

Delete a user and their notes with `DELETE /admin/users/:id`; no body is needed.

Search audit logs with optional query parameters:

```text
GET /admin/audit-logs?userId=<user-id>&action=role_changed&from=2026-12-01&to=2026-12-04
```

`userId` matches either the actor or target. Dates use `YYYY-MM-DD` in UTC, and `to` includes the whole date. Results are newest first and limited to 100.

### Request examples

Register:

```json
{
  "username": "Mickey",
  "email": "mickey@example.com",
  "password": "your-password"
}
```

Login:

```json
{
  "email": "mickey@example.com",
  "password": "your-password"
}
```

Create a note:

```json
{
  "heading": "My first note",
  "content": "A little note content"
}
```

Update only the content (heading can also be updated; send either or both):

```json
{
  "content": "Updated note content"
}
```

Archive, restore, list, and read requests do not require a JSON body.

## Postman test guide and expected results

Use `http://localhost:3000` as the base URL. For authenticated requests, choose **Authorization > Bearer Token** and paste only the token value returned by login. Postman adds the `Bearer` prefix. Do not include quotation marks.

1. **Health check** - Send `GET /`. Expect **200** and `{"status":"ok"}`.

2. **Register** - Send `POST /auth/register` with the registration body above. Expect **201** and a user object with `_id`, username, and email; it must not contain `password`. Repeat with the same username or email: expect **409**.

3. **Login** - Send `POST /auth/login` with the registered email and password. Expect **200**, a `token`, and safe user details. A missing field returns **400**; a wrong email/password returns **401**.

4. **Create a note** - Send authenticated `POST /notes`. Expect **201**, a generated `_id`, the authenticated user's `userId`, `archived: false`, `timeArchived: null`, and timestamps. Omitting `heading` returns **400**.

5. **List active notes** - Send authenticated `GET /notes`. Expect **200** with an array containing the user's active notes (IDs, headings, and `updatedAt`), sorted newest update first. No active notes returns `[]`.

6. **Read one note** - Send authenticated `GET /notes/<note-id>`. Expect **200** with full note details. A malformed ID returns **400**; an unknown or other user's ID returns **404**.

7. **Update a note** - Send authenticated `PATCH /notes/<note-id>` with `{"content":"Updated note text"}` or a new heading. Expect **200**, the same `_id`, updated fields, and a newer `updatedAt`. An empty body or blank heading returns **400**. Archived notes cannot be edited and return **404**.

8. **Archive a note** - Send authenticated `PATCH /notes/<note-id>/archive` with no body. Expect **200**, `archived: true`, and a `timeArchived` date. It should no longer appear in `GET /notes`.

9. **List archived notes** - Send authenticated `GET /notes/archived`. Expect **200** with archived note IDs, headings, and `timeArchived`, most recently archived first.

10. **Restore a note** - Send authenticated `PATCH /notes/<note-id>/restore` with no body. Expect **200**, `archived: false`, `timeArchived: null`, and a refreshed `updatedAt`. It should disappear from `/notes/archived` and reappear in `/notes`.

11. **Check ownership** - Register and log in as a second user. With the second user's token, request the first user's note ID: expect **404**. `GET /notes` for the second user should not include the first user's note (and returns `[]` if they have none).

12. **Check authentication** - Call a protected endpoint without a token or with an invalid/expired token. Expect **401** with `{"error":"Authentication required"}`.

Registration assigns the `user` role and `isBlocked: false`; clients cannot choose these fields. The first admin must be promoted manually in the local MongoDB database, then log in again. Login JWTs contain the user ID and role and expire three hours after login. Protected middleware checks current database status and role against the token, so blocked accounts are rejected and role changes require a fresh login. The three-hour expiry is a fixed lifetime, not an inactivity timeout.

### Week 4 Postman checks

1. With a regular user's token, call `PATCH /admin/users/<id>/role` with `{"role":"admin"}`. Expect **403**.
2. As admin, change a test user's role. Expect **200** and an audit record with `action: "role_changed"`. The changed user must log in again to receive a token with the new role.
3. As admin, call `PATCH /admin/users/<id>/block` with `{"isBlocked":true}`. Expect **200**. The blocked user's login and existing protected requests should return **403**. Send `false` to unblock.
4. As admin, call `DELETE /admin/users/<test-user-id>`. Expect **200**; the user and their notes should be deleted and an audit record with `action: "user_deleted"` should remain.
5. As admin, call `GET /admin/audit-logs` with no filters, then with `userId`, `action`, `from`, and `to`. Expect **200** with matching records. Invalid IDs, dates, or actions return **400**.
6. Call an admin endpoint, including `/admin/audit-logs`, with a regular user's token. Expect **403**.

## Screenshots

Postman result screenshots are available in the [`screenshots`](screenshots/) directory. They include Week 3 note operations and Week 4 role, block, deletion, and audit results:

- [`updateapi.png`](screenshots/updateapi.png)
- [`archiveapi.png`](screenshots/archiveapi.png)
- [`archivedlist.png`](screenshots/archivedlist.png)
- [`restore.png`](screenshots/restore.png)
- [`updateRole.png`](screenshots/updateRole.png)
- [`blockUser.png`](screenshots/blockUser.png)
- [`deleteUser.png`](screenshots/deleteUser.png)
- [`deleteaudit.png`](screenshots/deleteaudit.png)

## Project structure

```text
server.js
models/
  User.js
  Notes.js
  AuditLog.js
middleware/
  auth.js
  requireAdmin.js
screenshots/
```

Routes currently live in `server.js`. The User model also defines a virtual relationship to notes for Mongoose `populate()`; the API does not currently expose a route that uses it. Audit records store actor/target IDs, action, details, and timestamps. Never put passwords or password hashes in audit details.
