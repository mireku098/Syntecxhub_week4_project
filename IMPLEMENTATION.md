# Notes App Backend - Implementation Plan and Record

This document records the agreed data design and the implementation currently in the workspace. See `README.md` for setup, API reference, and Postman verification steps.

## Goal

Build a beginner-friendly Mongoose Notes API with accounts, private notes, active and archived lists, and archive restoration. Work was done one component at a time with learner-written code and review.

## Environment

- Node.js, Express, Mongoose, dotenv, bcryptjs, jsonwebtoken, and nodemon.
- CommonJS project; in Windows PowerShell, `npm.cmd run dev` starts nodemon (the `npm.ps1` shim may be blocked by execution policy).
- MongoDB connection comes from `MONGODB_URI`; local development used `mongodb://localhost:27017/syntecxhub_project_db`.
- `PORT` is optional and defaults to 3000.
- `.env` is private and excluded by `.gitignore`.

## Data design

### User

- `username`, `email`, and `password` are required; username and email are unique.
- `password` stores a bcrypt hash, never the plaintext password.
- MongoDB-generated `_id` is the user identifier.
- A `notes` virtual maps User `_id` to Note `userId` and references model `Notes`.
- User JSON serialization removes `password`.

### Note

- MongoDB-generated `_id` is the note identifier.
- `userId` is a required ObjectId reference to the owning User.
- `heading` is required; `content` is optional.
- `archived` defaults to false; `timeArchived` defaults to null.
- Mongoose timestamps provide `createdAt` and `updatedAt`.

## Authentication and ownership

- Registration hashes passwords using bcryptjs.
- Login compares the submitted password with the stored hash, rejects blocked accounts, and issues a JWT containing the user ID and role.
- Auth middleware reads a Bearer token, verifies it with `JWT_SECRET`, loads the current User, rejects blocked/deleted accounts and stale roles, and sets `req.userId` and `req.userRole`.
- `requireAdmin` allows only requests with the verified `admin` role.
- Protected note operations use the verified ID and do not rely on a client-supplied owner ID.
- JWT expiry is three hours after login. This is a fixed token lifetime, not a three-hour inactivity timeout. Tokens are not renewed after activity.

## Implemented API behavior

- Registration and login are in `server.js`.
- Authenticated note endpoints support create, active list, single-note read, update of active notes, archived list, archive, and restore.
- Reads and mutations scope note operations to `_id` and authenticated `userId` as applicable.
- The active list shows IDs, headings, and update times sorted newest first. The archived list shows IDs, headings, and archive times sorted newest first.
- A single note can be read by its owner whether active or archived. Archived notes cannot be edited until restored.
- Archive sets `archived` true and `timeArchived` to now. Restore clears the flag and timestamp; Mongoose updates `updatedAt`.
- Notes use soft archive/restore; there is no permanent note-delete endpoint.
- A virtual `populate()` relationship exists in the model but is not used by an API route yet.
- Routes remain in `server.js`. Moving them to a `routes` folder was discussed and deferred.

## Week 4 role management and audit trail

- User records have `role` (`user` or `admin`, default `user`) and `isBlocked` (default false). Registration does not accept either field from the client.
- Admin-only routes change roles, block/unblock users, delete users and their notes, and search audit logs.
- Role changes, block/unblock actions, and user deletion create AuditLog records with `actorId`, `targetUserId`, `action`, `details`, and timestamps. Passwords and hashes are not logged.
- Deletion prevents deleting the caller's own account and protects the last admin. The audit record is created before deleting the target so the target ID and username detail remain available.
- `GET /admin/audit-logs` supports user (actor or target), action, and UTC date filters; results are sorted newest-first and limited to 100. Actor/target usernames are populated when those accounts still exist.
- First-admin bootstrap is a manual local database update; after changing a role, the user logs in again for a token with the current role.

## Verification record

The learner manually verified the API with Postman. Confirmed for Week 3: registration omits password in its response; duplicate account registration returns 409; login returns a token; note create/list/read/update work; archive removes a note from the active list; restore returns it to active; and a second user's token cannot retrieve the first user's note (404) and sees an empty active list. Week 4 role/block/delete and audit-log endpoints were exercised through Postman; screenshots are in `screenshots/`. The README includes repeatable Postman checks and expected results. No automated test suite was run.

## Follow-up if required

If the assignment requires a true inactivity timeout, implement and document token renewal on activity; the current fixed three-hour JWT expiration does not provide that behavior. The User `notes` virtual populate also remains unused by an API route.
