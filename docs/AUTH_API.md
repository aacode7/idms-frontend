# IDMS sign-in and permissions: API contract

This is what the frontend expects from the backend for sign-in, users, project
teams and permissions (FRS sections 1.2, 3.1, 3.3, 3.5 and 5). The frontend for
all of it is built. It switches on by itself as soon as `GET /api/v1/auth/me`
exists. Until then the app works exactly as before.

All paths below start with `/api/v1`. The browser only ever talks to the
Next.js proxy (`app/api/v1/[...path]/route.ts`), which forwards cookies,
`Origin`, `Set-Cookie` and redirects unchanged. No third-party sign-in service
is used: the backend owns users, passwords and sessions. Microsoft 365 is only
an optional login method (see "Microsoft sign-in").

## Decisions already made by the client

| Question | Answer |
| --- | --- |
| Can one person have different roles in different projects? | **Yes.** The role is stored per project membership. |
| Company login (SSO) | **Microsoft 365 / Outlook** (Entra ID). |
| Where do emails go? | **To the user's own email address.** |

Still open: which mailbox **sends** the emails (for example a shared
`idms@<company>` mailbox in Microsoft 365). IT must provide it. Until then,
the backend writes the links to its log.

## Roles

There are five built-in roles (FRS 1.2). `admin` is global only. The other
four are project roles. The Admin can add **custom roles** (FRS 3.3, `GET
/roles`): each has a key like `role_3f9a…`, a name, and a `base_role` (one of
the four project roles) that decides its place in the document workflow. Show
role names from `GET /roles` (`lib/roles.ts`), not from a fixed list.

| Value | Label |
| --- | --- |
| `admin` | Admin |
| `project_manager` | Project Manager |
| `editor` | Editor |
| `reviewer` | Reviewer |
| `approver` | Approver |

Every user has one **main role** (`users.role`). A main role of `admin` makes
the person an Admin everywhere. Inside each project, the person's role comes
from `project_members.role`. That role is what counts in that project, so a
person can be Editor in project A and Reviewer in project B.

## Permissions: the server decides, the frontend only reads

The frontend never re-implements the permission table. The server computes
permission strings and sends them, and the frontend shows or hides buttons
based on them. **Every endpoint must still check permissions itself**: hiding a
button is not security.

Strings the frontend reads today:

| String | Where | Shows |
| --- | --- | --- |
| `users.manage` | `GET /auth/me` → `permissions` | "Manage users" menu and the Users page |
| `projects.create` | `GET /auth/me` → `permissions` | The "Create a project" form |
| `merges.create` | `GET /auth/me` → `permissions` | The "Merge documents" menu, dashboard card and merge page (main role Admin, Project Manager or Editor) |
| `audit.view` | `GET /auth/me` → `permissions` | The "Audit" menu (Admin, or Project Manager in any project) |
| `project.delete` | `ProjectResponse.permissions` | The project's "Delete project" menu |
| `project.team.manage` | `ProjectResponse.permissions` | Adding, removing and re-roling team members |

Suggested defaults, from FRS table 5:

| | Admin | Project Manager | Editor | Reviewer | Approver |
| --- | --- | --- | --- | --- | --- |
| `users.manage` | ✓ | | | | |
| `projects.create` | ✓ | ✓ (by main role) | | | |
| `merges.create` | ✓ | ✓ (by main role) | ✓ (by main role) | | |
| `audit.view` | ✓ | ✓ (PM in any project) | | | |
| See a project | all | member | member | member | member |
| `project.delete` | ✓ | | | | |
| `project.team.manage` | ✓ | ✓ (in that project) | | | |

**Needs the client's decision:** FRS table 5 doesn't cover today's features:
uploading documents, setting the master, merging, editing in ONLYOFFICE,
restoring versions, exporting, and standalone "Merge documents". Until the
client decides, a simple safe default is:

- Project Manager and Editor in a project may do all of these.
- Reviewer and Approver may only view and download.
- A standalone merge is visible only to the person who created it, and to
  Admins. Only Admins, Project Managers and Editors (by main role) may start
  one; a creator who later becomes a Reviewer or Approver keeps their merges
  view-only.

The frontend needs no change when this table changes. Endpoints answer `403`
when something is not allowed, and the page shows the server's message.

## Sessions

- After a successful login, set two cookies (random 32+ bytes, base64url):
  - access token: `idms_session=…; HttpOnly; SameSite=Lax; Path=/; Secure; Max-Age=900`
  - refresh token: `idms_refresh=…; HttpOnly; SameSite=Lax; Path=/api/v1; Secure; Max-Age=<until the session ends>`

  Make `Secure` configurable: it must be on behind HTTPS. If it is on over
  plain `http://` on a LAN IP, the browser drops the cookies and nobody can log
  in.
- Store only a **hash** of each token (SHA-256): the access token on the
  session (`user_sessions`), the refresh tokens in `session_refresh_tokens`.
- **Session timeout (FRS 3.1), rotating tokens:** the access token is valid for
  15 minutes. When it has expired, any API request with the refresh token is
  still signed in, and the server rotates both tokens: a new access token and a
  new refresh token come back as `Set-Cookie` headers on that response, and the
  used refresh token stops working. The session ends 7 days after login,
  however active the person is (no idle timeout). Both are configurable
  (`IDMS_ACCESS_TOKEN_MINUTES`, `IDMS_REFRESH_TOKEN_DAYS`). The frontend does
  nothing special: the browser keeps the cookies, and a `401` still means
  "signed out".
- **Refresh token reuse:** a used refresh token still signs in requests for 30
  seconds (requests a page sent in parallel). Any later use means it was
  copied: the server revokes the whole session.
- Revoke all of a user's sessions (and so their refresh tokens) when their
  password changes, when they are deactivated, and when their role changes.
- **CSRF:** for `POST`/`PUT`/`PATCH`/`DELETE` with a session cookie, reject
  the request when the `Origin` header is not in `IDMS_CORS_ORIGINS`. The
  proxy forwards `Origin` unchanged. Together with `SameSite=Lax`, this is
  enough. The frontend sends no extra CSRF header.
- An expired or missing session on any protected endpoint returns **`401`**.
  The frontend treats any `401` from a non-`/auth/` endpoint as "session
  ended" and opens the login page. It then brings the user back to the same
  page. **Use `403`, never `401`, for "signed in but not allowed".**

### Endpoints that must stay open (they are called by machines, not people)

These already have their own protection (signed tokens or the ONLYOFFICE JWT)
and must **not** require a session:

- `GET /healthz`
- `POST /integrations/onlyoffice/callback`
- `GET /versions/{id}/editor-content`, `GET /versions/{id}/viewer-content`
  (fetched by the ONLYOFFICE server)
- `PUT|GET /storage/objects` (signed transfer token)
- `GET /integrations/onlyoffice/startup`, `…/toc-plugin/*`, `…/field-plugin/*`,
  `POST …/field-plugin/input-diagnostics` (static plugin files loaded inside
  the editor)

Everything else requires a session.

## Error format

```json
{ "detail": { "code": "account_locked", "message": "Readable sentence." } }
```

`{"detail": "text"}` (FastAPI's default) also works. The frontend reads
`detail.code` for the cases listed below and shows `detail.message` (or
`detail`) otherwise.

## Auth endpoints

### `GET /auth/providers` (public)

```json
{ "password": true, "microsoft": { "enabled": false } }
```

`microsoft.enabled` is true only when the Entra ID settings are configured.

### `POST /auth/login` (public)

Request: `{ "email": "name@company.com", "password": "…" }`. Treat the email as
case-insensitive and trim it.

| Result | Status | `code` |
| --- | --- | --- |
| Success: sets the cookie, body is the same as `GET /auth/me` | 200 | |
| Wrong email or password (same answer for both; never say which) | 401 | `invalid_credentials` |
| Locked after too many failures | 423 | `account_locked` |
| Deactivated account | 403 | `account_inactive` |
| Too many attempts from this IP | 429 | `rate_limited` |

- **Lockout:** lock after 5 failed attempts in a row for 15 minutes
  (configurable). An admin can unlock earlier (FRS 3.3). A successful login
  resets the counter.
- Still hash a dummy password when the email doesn't exist, so the response
  time does not reveal which emails exist.
- Record `last_login_at` (shown on the Users page).
- Users who are invited but haven't set a password cannot log in: answer
  `invalid_credentials`.

### `POST /auth/logout`

Revokes the current session (found by either cookie) and clears both cookies (`Max-Age=0`). Returns
`204`, also when there is no session.

### `POST /auth/refresh`

Rotates the tokens now and returns the same body as `GET /auth/me`. Needs the
`idms_refresh` cookie and an allowed `Origin`. `401` (both cookies cleared)
when there is no usable refresh token. The web app does not need it: any API
call rotates expired tokens.

### `GET /auth/me`

`200` with the current user, or `401` when there is no valid session.

```json
{
  "id": "uuid",
  "email": "asha.rao@company.com",
  "name": "Asha Rao",
  "role": "admin",
  "permissions": ["users.manage", "projects.create", "merges.create", "audit.view"],
  "session_expires_at": "2026-12-16T10:30:00Z",
  "email_notifications": true,
  "time_zone": "Asia/Kolkata",
  "date_format": "DD-MM-YYYY",
  "signature_updated_at": null
}
```

`session_expires_at`: when the session ends (7 days after login).

Profile (FRS 3.2): `time_zone` (IANA name) and `date_format` (`DD-MM-YYYY`,
`MM/DD/YYYY`, `YYYY-MM-DD` or `DD MMM YYYY`); null means the browser's time
zone and `DD-MM-YYYY`. Every date in the web app uses them (`lib/dates.ts`).
`signature_updated_at` is set while a signature image is saved.

`email_notifications` (FRS 3.2): whether this person gets notification emails.
The Account page shows the switch only when the field is present.

### `PATCH /auth/me`

Request: any of `{ "email_notifications": false, "name": "Asha R.",
"time_zone": "Asia/Kolkata", "date_format": "YYYY-MM-DD" }`. Changes only the
fields sent (null `time_zone` / `date_format` goes back to the default) and
returns the same body as `GET /auth/me`. `401` without a session, `422` with no
field, an unknown time zone or format, or an empty name. Email and role stay
with the Admin.

### `GET`, `PUT`, `DELETE /auth/me/signature`

The signed-in person's own signature image (FRS 3.2), for cover sheets later.
`PUT` sends the file itself as the body with `Content-Type: image/png` or
`image/jpeg` (up to 1 MB, checked against the file's first bytes; `413` when
larger, `422` otherwise) and returns `/auth/me`. `GET` returns the image
(`404` without one); nobody else can read it. `DELETE` removes it.

### `POST /auth/forgot-password` (public)

Request: `{ "email": "…" }`. **Always** returns `202`, whether or not the
email exists. If an active user exists, email them a reset link:
`<public web origin>/reset-password?token=<token>`.

- The token is random (32+ bytes), stored **hashed**, works **once**, and
  expires after **1 hour**.
- A new token cancels the older unused ones.
- Rate-limit this endpoint (for example 5 per email per hour and 20 per IP
  per hour), answering `429`.

### `POST /auth/password-tokens/inspect` (public)

Request: `{ "token": "…" }`. Checks a reset or invitation link before showing
the form. It does **not** use up the token.

- Valid: `200 { "purpose": "reset" | "invite", "email": "…", "name": "…" }`
- Invalid, used or expired: `410` with `code: "invalid_token"`

### `POST /auth/reset-password` (public)

Request: `{ "token": "…", "password": "…" }`. Sets the password, uses up the
token, revokes all of the user's sessions, and returns `204`. The user then
logs in normally. For an `invite` token, this also activates the account.

- Invalid or expired token: `410`, `code: "invalid_token"`
- Weak password: `400`, `code: "weak_password"`, with a readable message.
  Rule: **at least 12 characters**. The frontend shows this rule; the server
  enforces it. Also reject passwords longer than 256 characters, and ideally
  very common ones.

### `POST /auth/change-password` (signed in)

Request: `{ "current_password": "…", "new_password": "…" }`. Returns `204`.
Keep the current session and revoke all others.

- Wrong current password: **`400`** (not 401), `code: "invalid_credentials"`
- Weak password: `400`, `code: "weak_password"`

### Microsoft sign-in (optional, when IT provides the app registration)

- `GET /auth/microsoft/start?next=/path` sends a `302` to Microsoft. Use the
  OpenID Connect authorization-code flow with PKCE, `state` and `nonce`.
- `GET /auth/microsoft/callback`: check `state`, exchange the code, and
  validate the ID token (signature from Entra's JWKS, `iss`, `aud`, `exp`,
  `nonce`, tenant). Then find the user by the token's `oid` (stored after the
  first login) or, the first time, by email.
  - Success: set the `idms_session` cookie and redirect (`302`) to `next`.
    Only accept a `next` that starts with a single `/`.
  - Failure: `302` to `/login?error=sso_failed`,
    `/login?error=sso_no_account` (no IDMS user with that email; nobody is
    created automatically) or `/login?error=sso_inactive`.
- Settings needed from IT: tenant ID, client ID, client secret, and the
  redirect URL registered as `<public origin>/api/v1/auth/microsoft/callback`.

## Users (Admin only, permission `users.manage`)

```json
{
  "id": "uuid",
  "email": "…",
  "name": "…",
  "role": "editor",
  "status": "active",
  "last_login_at": "2026-12-15T11:40:00Z",
  "created_at": "…"
}
```

`status` is one of `active`, `invited` (no password set yet), `locked` or
`inactive` (deactivated). Users also have `company_id` and `location_id` (null
when not set), from the Admin's lists.

| Endpoint | Does |
| --- | --- |
| `GET /users` | All users. |
| `POST /users` `{name, email, role, company_id?, location_id?}` | Creates an `invited` user and emails an invitation link (`/reset-password?token=…`, purpose `invite`, valid **72 hours**). `201` with the user; `409` if the email exists. The admin never sets or sees a password. |
| `PATCH /users/{id}` `{name?, role?, is_active?, company_id?, location_id?}` | Edits a user. Send only what changes; `null` clears company or location. `422` for an unknown or deactivated role, company or location. `is_active: false` deactivates and signs them out everywhere. Answer `409` when an admin tries to deactivate or demote themselves, or to remove the last active Admin. |
| `POST /users/{id}/unlock` | Clears the lockout; returns the user. |
| `POST /users/{id}/password-reset` | Emails a reset link ("admin password reset", FRS 3.3). `202`. |
| `POST /users/{id}/invite` | Sends a new invitation and cancels older links. `202`. |
| `GET /users/{id}/projects` | Every project (not quick merges): `[{project_id, project_name, role}]`, role null when not a member. |
| `PUT /users/{id}/projects` `{projects: [{project_id, role}]}` | Adds, changes or removes (role `null`) the person in the listed projects, all or nothing. Each change is logged like a Team page change. |

`GET /users/directory?q=text` (Admin, or anyone with `project.team.manage` in
some project) returns active users whose name or email contains `q`, up to 20:
`[{ "id", "name", "email" }]`. The Team page uses it to find people.

Not built: the Excel import of users (FRS 3.3).

## Roles and permissions (FRS 3.3)

`GET /roles` (signed in) lists every role: the five built-in ones first.

```json
{
  "key": "role_3f9a2c1b7d4e", "name": "Senior Reviewer", "base_role": "reviewer",
  "built_in": false, "is_active": true, "customized": false,
  "permissions": ["comment.close", "comment.create"],
  "locked": ["content.read", "project.read", "workflow.review"],
  "editable": true, "user_count": 0, "member_count": 2
}
```

`permissions` are the switched-on editable ones; `locked` come with the role
(viewing, and the workflow steps of the base role). Admin only:

| Endpoint | Does |
| --- | --- |
| `POST /roles` `{name, base_role, permissions?}` | New custom role; starts with the base role's permissions. `409` for a duplicate name. |
| `PATCH /roles/{key}` `{name?, is_active?, permissions?, reset?}` | Rename or (de)activate a custom role (deactivating answers `409` while anyone holds it); change permissions; `reset: true` gives a built-in role its defaults. Admin and built-in names cannot change (`409`). |
| `GET`, `POST /companies`, `/locations` | Lists with `user_count`; add `{name}` (`409` for a duplicate). |
| `PATCH /companies/{id}`, `/locations/{id}` | `{name?, is_active?}`. Never deleted. |

`/auth/me` also returns `company_name` and `location_name`. Project members
include `base_role`, so the workflow's assignee lists can offer custom roles.

## Project team

`ProjectResponse` (from `GET /projects` and `GET /projects/{id}`) gets two new
fields:

```json
{ "my_role": "project_manager", "permissions": ["project.team.manage"] }
```

`my_role` is `null` for an Admin who isn't a member. `GET /projects` returns
only the projects the user may see: all projects for an Admin, otherwise the
projects they are a member of. A non-member asking for a project gets `404`,
so the API doesn't reveal that the project exists. Creating a project makes the
creator its Project Manager (unless they are an Admin).

| Endpoint | Does |
| --- | --- |
| `GET /projects/{id}/members` | `[{ "user": {id, name, email}, "role": "editor", "added_at": "…" }]`, readable by any member. |
| `PUT /projects/{id}/members/{user_id}` `{role}` | Adds the person or changes their role; returns the member. Needs `project.team.manage`. |
| `DELETE /projects/{id}/members/{user_id}` | Removes them; `204`. Needs `project.team.manage`. Past work and versions stay. |

The FRS allows more than one Project Manager per project.

### Projects and team (FRS 3.5)

`ProjectResponse` also carries the project details and options (`project_number`,
`customer_name`, `customer_type_id`/`_name`, `revision_pattern_id`/`_name`,
`end_user_name`/`_location`, `affiliate_name`/`_location`, `po_number`, `remarks`,
`cover_sheet`, `section_replacement`, `placeholder_replacement`), `status`
(`active`, `on_hold`, `completed`), `archived_at`, `read_only_reason` (null while the
project can change), `member_count` and `default_reviewer_id`/`default_approver_id`.
On Hold, Completed and archived projects drop every change permission from
`permissions`; a refused change answers `409` `{code: "project_read_only", message}`.

| Endpoint | Does |
| --- | --- |
| `GET /projects?archived=true` | Archived projects only (the default list leaves them out). |
| `PATCH /projects/{id}` | Details and options; only the fields sent change. Needs `project.edit`. |
| `POST /projects/{id}/status` `{status, reason}` | Status change with a reason. Needs `project.edit`. |
| `GET /projects/{id}/status-history` | `[{from_status, to_status, reason, actor_name, occurred_at}]`, newest first. |
| `POST /projects/{id}/archive`, `/restore` | Admin only. |
| `POST /projects/{id}/clone` `{name}` | New project with the same details, options, team and defaults (no documents). Needs `projects.create`. |
| `GET`, `PUT /projects/{id}/defaults` | `{reviewer_id, approver_id, scopes: [{scope_id, scope_name, reviewer_id, approver_id}]}`. PUT needs `project.team.manage`. |
| `GET`, `PUT /documents/{id}/options` | `{section_replacement, placeholder_replacement}` (null follows the project) plus `effective_*`. PUT needs `project.edit`. |
| `GET /customer-types`, `/revision-patterns`, `/scopes` | Signed in. Admin adds and changes them like companies. |

Existing projects have no members when this goes live, so only Admins see them
at first. An Admin adds the teams.

### Cover sheets (FRS 3.4)

The Admin uploads Word files with `<Field Name>` or `{{Field Name}}` placeholders: a generic sheet and
optionally one per project (Admin → Cover sheets, `/admin/cover-sheets`). The sheet is
never stored in a document: "With cover sheet" on the document page downloads the Word
file or makes a PDF (download or in-page preview) with the sheet in front, filled from the
project's current details. Projects with `cover_sheet: "skip"` use none.

| Endpoint | Does |
| --- | --- |
| `GET /cover-sheets` | Admin. `{generic, projects: [{project_id, project_name, sheet}], supported_fields: [{name, source, aliases}]}`. |
| `PUT`, `DELETE /cover-sheets/generic` | Admin. PUT body: the DOCX file, `?filename=`. Answers the sheet `{id, filename, fields, unknown_fields, uploaded_by_name, created_at, …}`. |
| `PUT`, `DELETE /projects/{id}/cover-sheet` | Admin. The project's own sheet. |
| `GET /projects/{id}/cover-sheet` | Members. `{option, applies: "skip" \| "project" \| "generic" \| "none", own, generic}`. |
| `GET /cover-sheets/{id}/file` | Admin. The uploaded template (logged, then redirected). |
| `GET /documents/{id}/versions/{vid}/download-with-cover` | Clean DOCX with the cover sheet; `409 no_cover_sheet` when skipped, none uploaded or not a merged document. |
| `POST /versions/{vid}/exports` `{cover_sheet: true}` | PDF job with the cover sheet; then `GET /jobs/{id}/download` (or `?inline=true` to show it in the page, not logged as a download). |

## Audit (FRS 3.2: "logged with user and time")

Write an `auth_events` row for: successful and failed logins, logouts,
lockouts and unlocks, password resets and changes, invitations, user changes,
and team changes. Store `user_id`, the acting user, the IP, the user agent and
the time. Never store passwords or tokens. Fields that hold a person's name
today (`created_by`, `IDMS_DEFAULT_ACTOR`) should be filled from the signed-in
user instead.

## Email

Send over SMTP with STARTTLS, using these settings: `IDMS_SMTP_HOST` (Microsoft
365: `smtp.office365.com`, port 587), `IDMS_SMTP_USER`, `IDMS_SMTP_PASSWORD`,
`IDMS_MAIL_FROM` and `IDMS_PUBLIC_URL` (used to build the links). When SMTP
isn't configured (local development), log the link instead of sending it.
Emails go to the user's own address. Keep them short: what happened, the link,
and how long it stays valid.

## First Admin

Create the first Admin with a command-line script, for example
`python -m app.scripts.create_admin --email … --name …`. It prints a one-time
set-password link. There is no public sign-up page.

## Password storage

Use a slow hash: **Argon2id** (`argon2-cffi`), or the Python standard
library's `hashlib.scrypt` with n=2^15, r=8, p=1, a random 16-byte salt, and
the parameters stored with the hash. Compare in constant time
(`hmac.compare_digest`).

## Frontend reference

- `lib/auth/api.ts`: every call above, and the error parsing
- `lib/auth/session.tsx`: session check, the 401 → login redirect, the user
  context
- `app/(auth)/…`: login, forgot password, reset/set password
- `app/(workspace)/admin/users`, `…/projects/[id]/team`, `…/account`
- `tests/auth.spec.ts`: the expected behaviour against a mocked API

test
