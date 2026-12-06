# Shared SDU domain: automatic Student / Staff roles

The current policy uses the exact configured university domain plus the mailbox
before `@`. There are three roles: Student, Staff and Visitor. Staff includes
teachers; it never grants Django administration permissions.

With `sdu.edu.kz` in both domain lists:

| Address | Role after email confirmation |
| --- | --- |
| `240000001@sdu.edu.kz` | Student: the mailbox contains only student-ID digits. |
| `aliya.surname@sdu.edu.kz` | Staff: a named mailbox containing letters, optionally separated by dots, underscores or hyphens. |
| A personal address, another university's `edu.kz`, an unlisted subdomain, or an ambiguous mixed mailbox | Visitor; no automatic university role. |

Addresses and configured domains ignore case. Matching is exact, not a suffix
check for all of `edu.kz`. Separate student/staff domains remain supported.

```dotenv
UNIVERSITY_STUDENT_DOMAINS=sdu.edu.kz
UNIVERSITY_STAFF_DOMAINS=sdu.edu.kz
```

## Confirmation and onboarding

Registration does not prove ownership. On sign-in, an unverified university
account sees a verification dialog with its address prefilled and role detected.
The user chooses Send code, receives the existing six-digit, expiring, single-use
code, and confirms it. Until then, the account has Visitor access. Closing the
dialog leaves access unchanged and a Verify email link remains on Home.

`POST /api/profile/verification/start/` accepts `{email}` and detects the role.
For compatibility `{email, role}` is also accepted, but only if the requested role
matches the mailbox policy. A numeric student address cannot request Staff.
The server saves the detected role with the pending challenge and checks the
address policy again on confirmation. Existing rate limits, CSRF, digest storage,
expiry, duplicate-address protection and wrong-code limits remain in effect.

A verified member may choose Visitor and return to their proven role later.
Choosing Visitor immediately hides the directory and does not reopen onboarding.
Removing verification also revokes access immediately. Old shared-domain proofs
whose selected role contradicts the mailbox no longer grant directory access;
the user must confirm the correct role.

## Directory privacy

Visitor accounts cannot request the staff-only search endpoint, faculty filters,
or person results. Room cards expose no assigned people. Service cards keep
public service contacts and hours, while hiding staff lists. Chat refuses teacher
lookups and replayed person references without returning names, offices, contacts,
sources or navigation targets. Nested serialization uses a request-scoped,
fail-closed permission that is reset after each request.

The public 3D HTML contains geometry and room labels, with embedded people and
legacy directory imports removed from the asset itself. Directory links and
teacher prompts are hidden for Visitor accounts. A direct `#directory` link
explains that an SDU email must be confirmed. Campus Tour, navigation, room search
and public campus services remain available.

Verified students see a suggestion to connect their student portal on Home.
The existing SDU connection flow obtains consent before reading the student's
schedule and providing links to known campus rooms. No connection is made by
simply confirming email.

## External verification

Development's console email backend prints codes locally. Delivery to real
mailboxes requires a configured [Brevo sender](email-delivery.md) or SMTP sender. Code tests use an isolated mail
outbox and do not prove real email delivery. A real student login and consent
remain necessary to validate live portal data.
