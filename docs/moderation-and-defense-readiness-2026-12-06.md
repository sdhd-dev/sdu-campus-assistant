# Moderation, email and defense readiness - 6 December 2026

Submission is 8 December; defense is 14 December. Keep the public URL available
for reviewers. A free plan is not the same as a time-limited trial, but quotas and
third-party availability still need checking before the defense.

## Administrator workflow

Use the deployed site's database, not a local development admin:

- Admin: https://sdu-campus-assistant-jade.vercel.app/admin/
- Pending photos: https://sdu-campus-assistant-jade.vercel.app/admin/campus/campusphoto/?approved__exact=0
- Pending descriptions: https://sdu-campus-assistant-jade.vercel.app/admin/campus/roomdescriptionsuggestion/?reviewed__exact=0

Open a submitted item. Photos have **Approve and publish photo** or **Unpublish
photo**. Descriptions show the current published text and the submitted text,
with **Approve and publish description** and **Reject suggestion** buttons.
The buttons appear above and below the record. Status fields are read-only:
checking `approved` without publishing the room description is no longer possible.
Bulk actions remain available; decisions are recorded in Django Admin history.
Previously reviewed suggestions cannot replay over later published content.

The application account menu shows **Review photos** and **Review descriptions**
only to active Django administrators with each corresponding model permission.
Student or campus Staff affiliation does not grant these permissions. Sign in
again or refresh the application to load the updated account menu after release.

The production read-only check found one active superuser, one approved photo,
and one pending description. The pending description was not approved as part of
this work. Localhost admin and production admin have separate databases/accounts.

## Email delivery

The two actual code messages were in Spam despite SPF, DKIM and DMARC passing.
A different SMTP test from the same sender arrived in Inbox. Authentication is
working; the exact reason for Gmail's classification is not established.
The two existing messages were moved from Spam to Inbox in the owner's mailbox.
This does not guarantee delivery to every recipient's Inbox.

Current sender uses Mail.ru SMTP; Brevo remains an inactive alternative. There is
no background email polling or periodic code sending. Codes are sent on demand.
The interface now explains checking Spam/Junk and using the newest resent code.

For an individual recipient, Gmail recommends marking legitimate mail as not
spam and adding the sender to contacts. An organization-wide allowlist requires
the university's mail administrator. A dedicated verified sender domain can be a
longer-term delivery improvement, but does not guarantee Inbox placement.
No domain was purchased, no provider was switched, and no additional test emails
were sent during this task.

References: [Gmail delivery guidance](https://support.google.com/mail/answer/16457426),
[sender authentication](https://support.google.com/a/answer/81126),
[Mail sending guidance](https://help.mail.ru/mail/letters/sent/send/).

## Idle usage and limits

- Vercel account plan was confirmed as Hobby; the production deployment is READY.
  Keeping a deployment available does not by itself send emails or call OpenAI.
  Requests, function work, deployments and transferred assets consume allowances.
  Hobby currently includes 100 GB fast data transfer; exceeding limits can suspend
  a feature until its usage window resets. Bots and open pages making API requests
  are still usage, even when the owner is not actively using the site.
- Neon Free currently includes 100 CU-hours per project per month and 1 GB Postgres
  storage. Idle compute suspends after five minutes and suspended compute accrues
  no CU-hours. Stored data still occupies the storage allowance. The production
  database measured 18,808,832 bytes, about 19 MB. That measurement is not a reading
  of remaining monthly compute/network allowance.
- OpenAI calls are made by relevant FAQ requests, not by an idle deployment; the
  available API balance was not inspected. SDU Platform is a separate independent
  provider with no availability promise through the defense established here.
- Mail.ru has anti-abuse sending restrictions. No fixed remaining send quota or
  guaranteed delivery rate was established. Its SMTP connection is used on demand;
  merely leaving the website available does not spend a daily email allowance.

Vercel's detailed traffic query was unavailable on Hobby because Observability
Plus was required. Billing charges returned costs_not_found; this is not proof of
zero usage or an exact remaining balance. No paid plan or add-on was activated.

Avoid artificial health checks every minute: they can keep a database active.
Check health, login, an actual verification email and moderation shortly before
submission and defense. Keep a previously verified demo recording as a fallback.
These are recommendations, not newly scheduled automations.

Sources checked 6 December:
[Vercel Hobby](https://vercel.com/docs/plans/hobby),
[Neon plans and idle suspension](https://neon.com/docs/introduction/plans).

## Validation

- 315 related Django accounts/campus/core/sdu_portal tests passed in an isolated
  local PostgreSQL test database. New coverage includes detail and bulk approval,
  rejection, unpublishing, no GET mutation, CSRF, view-only permissions, unchanged
  ordinary account API fields and preventing reviewed suggestions from replaying.
- 36 Vitest tests and the production frontend build passed.
- After the final template refinement, all 8 moderation tests passed again.
- Django system checks passed; no model/schema change is required.
- Actual rendered Django moderation forms were inspected in a browser using
  synthetic fixtures. This was a focused moderation/email UX review, not a new
  acceptance claim for every screen, browser or physical phone.

Existing production campus data and the pending real suggestion were not edited.

Production deployment `dpl_FC5LJe1PDb7TmEaK5eBY5PfFzVFa` reached READY and was
assigned to the existing public domain. A read-only public check signed in with
the existing owner account, opened both queues and the pending description,
confirmed the explicit approve/reject buttons and text comparison, verified the
moderation capabilities in the session API, and signed out. Health returned ok;
the new frontend bundle includes both moderation links. No real suggestion was
approved or rejected, and the existing photo remained approved. Deployment was
performed from the verified working tree. Its corresponding source changes and
this release note are maintained on the GitHub branch `campus-updates`.

The temporary synthetic UI-preview server was stopped after visual verification.
The local PostgreSQL instance, originally stopped, was stopped again after tests
only after confirming it had no other connected clients. Production was left on.
