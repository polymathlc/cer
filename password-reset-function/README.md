# Password reset (polymath-password-reset)

Zhi Kai, 14 Dec 2026: *"Make it so that parents who did not sign up using this can reset
their password themselves, even if they use Google account sign in they can click a forget
password button and admin@polymathlc.com.sg will send them a password reset link. So they
can set their own password."*

Endpoint: `https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset`
(POST JSON, only from `https://polymathlc.com.sg`, `https://www.polymathlc.com.sg` and
`https://polymathlc.github.io`).

| action    | body                       | answer |
|-----------|----------------------------|--------|
| `request` | `{ id }` username or email | always `202 { accepted: true, kind }`, found or not |
| `check`   | `{ token }`                | `{ ok, label, username, google, created, minutesLeft }` or `410 { ok:false, error }` |
| `set`     | `{ token, password }`      | `{ ok, signInEmail, label, username }` or `410 { ok:false, error }` |

Who gets what:
- **An email address**: its own account (password, Google or both). Plus every centre-username
  child whose enrolment record (`studentAccess.parentEmail`) is this address. Plus, when the
  address has a pending Polymath Online invitation and no account, a new account so the parent
  can set a password at once. One email, one button per account.
- **A centre username**: its *current* sign-in (the highest `.rN` an admin reset made), with the
  link sent to the parent email on its enrolment record. No record, no email (same answer).
- **A Google account**: the password is *added* to the same account; Google keeps working.

The email comes from `Polymath Learning Centre <admin@polymathlc.com.sg>` (reply-to the same)
through the Trigger Email extension, like every portal email. Links open
`polymathlc.com.sg/student/reset-password.html#t=…`, last 60 minutes and work once; only their
SHA-256 is stored.

Where things are kept (no rules change needed: the live Polymath Online rules already close
these to every browser):
- `mail/polymath-online-password-reset-*`: the email
- `onlineSettings/passwordReset/tokens/{sha256}`: one row per link (removed 2 days later)
- `onlineSettings/passwordReset/limits/*`: 3 requests per account per hour, 12 per IP per hour,
  30 password saves per IP per hour, 400 requests a day in all
- `onlineSettings/passwordReset/smokeMail/*`: the live check's emails (`@polymath-smoke.invalid`)

Deploy: `.github/workflows/password-reset.yml` runs the tests on every PR, and on main deploys
this codebase alone and runs `tools/password-reset-live.mjs` against the real project.
Redeploy by hand: GitHub → Actions → Password reset → Run workflow.

Browser side: `student/password-reset.js` (the `Forgot password?` panel on /student,
`student-account.js`), `student/reset-password.html`, and `student/email-sign-in.js` (the
"Sign in with email" dialog in every app, which falls back to Firebase's own email only when
this service cannot be reached).
