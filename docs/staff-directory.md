# Staff directory and listed offices

The current directory is maintained from the owner-selected **PM DB.xlsx**
snapshot. See [the current import and reconciliation notes](pm-db-import.md).
Published personal contacts can be recorded as label/value/source entries in
Person.contacts through administration. Every entry requires a source; source
refresh preserves these contacts. The workbook itself supplies no personal contacts. On 2026-12-05, the owner
authorized matching the directory against university Google Contacts search:
the initial strict pass added 210 unique complete-name matches with observed
SDU email addresses, Google resource identifiers and the check date. The
subsequent owner-approved rules below brought the current total to 274 email
addresses across 272 records. Cards with no recorded contact
still show “Contact details unavailable.”
The photo-list workflow and verification results below describe the earlier
205-entry dataset. Do not run the old photo importer after the PM import.

## Public interface copy

At the owner's request, public cards show contact values and office details
without Google resource identifiers, spreadsheet ranges, import dates, internal
`BLOCK_*` group codes or raw source strings. These fields remain unchanged in
PostgreSQL, the API, administration and local mapping evidence. Generated 3D-atlas
room-description boilerplate is omitted while manually supplied descriptions are
preserved. Map controls and the 3D viewer keep their behavior; repeated prototype
and survey notes are removed, with concise contextual messages retained when a
room/route location is unavailable. Official FAQ citations remain available via
the chat's collapsed source section.

Staff cards use initials, a name heading, separate office sections and a contact
section. Every published address remains visible; valid emails and phone numbers
are actionable links. Each mapped office offers Show on map and Directions to
that office. The directory uses two columns on desktop and one on phones;
long names and addresses wrap. Staff-group changes apply immediately and reset
pagination while preserving the name query. Clear search resets both filters.

## Owner-approved contact rules — follow-up

After reviewing the first group, the owner approved extra name parts and word
order differences, confirmed the Madina Kenzhegaranova / Madina Kenzhegara and
Kuanyshev Erbolat / Yerbolat Kuanyshev correspondences, excluded numeric account
addresses, and requested all corresponding name-based email addresses rather
than choosing just one. The reviewed policy also handles normal transliteration
and optional middle initials while requiring at least two complete identifying
name tokens. A shared surname or first name alone is insufficient. Different
surnames and duplicate local person records remain unresolved unless confirmed.

The follow-up appended **64 addresses to 62 records**. The working database now
contains **274 emails across 272 directory records**. Zhasdauren Duisebekov and
Almas Sabitov each retain both observed name-based addresses. No numeric addresses
were imported; existing contacts and sources were preserved. All other campus
fields and account preferences matched the new pre-apply snapshot. The full
304-test backend suite passed, including multi-email idempotence and chat output.

Current evidence, owner policy and reports are in the ignored directory
`.local/teacher-email-mapping-20261205/owner-policy-2/`; the earlier parent-directory
report is the historical strict pass. Current categories: 272 matched records,
40 requiring review, 13 with only excluded addresses, and 89 not found. The review
session pointer in the parent directory identifies the latest report and displayed
groups. Replaying the reviewed import adds no duplicate contacts:

```sh
python backend/manage.py map_teacher_emails --directory .local/teacher-email-mapping-20261205/owner-policy-2 --checked-date 2026-12-05 --owner-policy .local/teacher-email-mapping-20261205/owner-policy-2/owner-policy.json --apply
```

## Email mapping — 2026-12-05

All 414 visible staff-directory records were checked (409 distinct full-name
queries, plus 135 fallback searches). The archived REVIEW record was excluded.
Searches used the already connected university Google Contacts account. No email
message bodies, credentials or external language model calls were used. After
Google rate limits, lookups resumed sequentially with pauses; rate-limit errors
were retained as evidence and retried rather than counted as not found.

`campus.contact_mapping` only approves unique complete name matches, allowing
word order, case, accents, apostrophe variants and explicit leading titles.
Transliteration differences, partial names, multiple addresses, repeated local
names, numeric account addresses and saturated search results require review.
An additional homonym observed in another query also prevents automatic import.
No address is derived from a naming pattern. Original identity/office verification
statuses are unchanged; an observed email is not proof of a person's position.

The ignored local evidence and report live at
`.local/teacher-email-mapping-20261205/`: `teachers-before.json`, query results,
`mapping.json`, `review.html`, `first-import-result.json`, `import-history.jsonl`,
`db-before-apply.json`, and `verification.json`. Contact data is not copied into
versioned seed files. The HTML report lists every disputed/unmatched record,
its stored office, and observed candidates. Its review decisions are not applied.

Rebuild a review plan from cached connector results:

```sh
python backend/manage.py map_teacher_emails --directory .local/teacher-email-mapping-20261205 --checked-date 2026-12-05
```

Add `--apply` to append the approved contacts. Applying requires the saved
identities to remain current and preserves pre-existing contacts. A changed
contact or collision aborts the transaction. Repeating the completed import
added zero entries and recognized all 210 as already present. Import history
preserves each applied run. A separate verification compared all campus fields
and account preferences before/after and confirmed only the intended contacts
changed. All 294 backend tests passed; the final 14 mapping/import tests also
cover replay history and the source-backed chat answer.

The following sections describe the historical photo-list implementation.

## Scope and source quality

The directory extends the existing session-protected campus search and 2D map.
There is no 3D or chatbot implementation to extend; no new AI service is added.
All UI labels and explanatory messages are English. Display names use Latin
letters; existing Latin spellings remain unchanged. Cyrillic/Kazakh names use
deterministic transliteration with their order and initials preserved. This is a
display convention, not verified official Latin spelling. Dr is a separate title;
the original line remains in source_name. At the owner's explicit request,
undefined roles are assigned TEACHER; existing defined roles are preserved.
This classification comes from the owner's instruction, not photo evidence.

The supplied teachers_campus_assistant.md transcribes three photographs.
The photographs themselves were not attached, so no spelling or allocation was
independently checked. All 205 named entries are included as LISTED at the owner's
request, including 52 with unresolved notes in teachers-review.json. LISTED does
not mean verified spelling or current occupancy. Source data and review reasons
remain stored. At the owner's request, cards omit the office-list, provisional-room,
provisional-entrance and room-position qualification captions.
The last two G-407 names retain spelling and office-association review notes.
The obscured D-213/1 line has no recoverable name and is not a person record.
PED, WE and room-purpose labels are never imported as people; office hours
on the source sheet is a room purpose, not an opening schedule.

Versioned files in backend/campus/data/:

- teachers-source.md: unchanged supplied source, including its embedded prompt
  (the importer does not execute that prompt).
- teachers.json: curated importable records with stable source keys.
- teachers-review.json: included names with unresolved source review notes.
- build_teacher_dataset.py: reproducible extraction with per-name review reasons.

The source identifies image(4).png, image(5).png, image(6).png collectively.
Per-record image attribution is unknown; source_image remains empty rather than
inventing a mapping. Obtain originals to resolve the 52 review entries and record
the actual image and verification evidence before releasing corrections.

## Models and mapping

DirectoryFaculty and Person are in the existing campus app. OfficeAssignment
provides the many-to-many person/room association, faculty, source room label,
door and alternate label. A name is not a globally unique person identifier.
Search does not merge homonyms. Stable import keys identify source entries;
manual people use a separate unique source_key. Review people are excluded from
search and room/map cards even if an administrator creates them.

Faculty mapping is explicit: SSBL -> D/G, SITAM -> F/I. The owner clarified SITAM
as School of IT and Applied Mathematics on 2026-10-15. Migration 0007 updates
both F/I block labels and the directory faculty name to this designation.

Room uses the existing schema (G206, F213, I204). The source label G-206 or
F-213/2 remains on the office association. Door suffixes /1, /2, /3 mean
right, central, left. Hall labels remain HALL. D-212 keeps alternate label
213/3 without creating another person or assuming D213 is the same office.
G-214 is on floor 2. Existing rooms/aliases are reused; new source-listed offices
use STAFF_OFFICE with provisional source provenance. Existing kinds, descriptions,
entrances and manually corrected records are preserved.

Missing room links are allowed. Linked rooms open the existing building-level
map selection; unlinked offices show Map location not recorded, with no active
map action. No exact room positions, routes, contact details or schedules are inferred.

## Local installation

Use only the project's local PostgreSQL environment; never target production.
Activate the existing virtual environment and run from the repository root:

```sh
python backend/manage.py migrate
# For a new, empty campus installation only:
python backend/manage.py seed_campus
python backend/manage.py import_teachers --dry-run
python backend/manage.py import_teachers
python backend/manage.py import_teachers
```

The import is transactional. Dry-run performs the same work and rolls back
records; PostgreSQL sequence numbers can advance. Repeated imports use stable
source keys and preserve every existing person's and assignment's fields, not
just names. They neither delete records nor overwrite manual corrections.
Ambiguous room aliases abort the transaction for review.
The second run should report zero new people, offices and rooms.

For a changed transcription, review dataset diffs and stable keys before import:
do not reorder people or reuse old keys for a different person. Existing
records are deliberately not upgraded automatically; reconcile changes in admin.
The importer prints creation and preservation counts.

## Search and API

GET /api/campus/search/?q=Aleksei&page=1 optionally accepts faculty=SSBL or SITAM.
Staff Directory also passes type=person so its results contain people only;
Home and Map keep the combined search.
The existing 80-character query, 1-100 page, 1-50 page_size limits and session
authentication remain. A faculty filter limits results to people in that faculty;
without it all existing search types remain enabled.

Person search uses Unicode NFKC/casefold and collapsed whitespace, with exact
display/source-name matches ranked before partial names. Original Cyrillic names
remain searchable. A derived Latin search key accepts common cross-script
variants (Aleksei/Aleksey, Q/K, Kh/H). These keys retrieve candidates only;
they never merge or identify two people.
Results have type=person, id, name, title, source_name, role, source,
source_image, verification_status, offices and map_available. Each office has
source_room, door, faculty, alternative_label, room (id/code/block/floor or null),
map_available and the occupancy qualification. Multiple offices produce separate
map actions in one person card. Deleted room links do not delete the person.

Room search and GET /api/campus/location/?type=room&id=... include people listed
for that office. Search batches office/person/faculty loading using prefetch;
catalog uses the same prefetch and serialization. Person result pagination is
merged deterministically with existing room, block and facility results.

Open #directory from Home, or type a name into Search or Campus Map.
In Search, select a faculty and press Search. The query, page and applied
faculty filter persist in the hash. Person cards use a shared component in Search
and Map search; Show on map opens the existing room identifier. The room card
shows the same listed people, including their separate door labels.

## Verification

```sh
python backend/manage.py check
python backend/manage.py makemigrations --check --dry-run
python backend/manage.py test accounts core campus --keepdb
npm --prefix frontend run build
```

Directory tests cover curated/review separation, names and Dr, Unicode/case,
partial names, shared rooms, homonyms, multiple offices, no map link, faculty
filters, pagination, sessions, G-214 floor, door labels, idempotence, dry-run,
manual preservation and constant serialization query counts.

Local verification on 2026-10-15: the initial import added 153 people and 53 rooms.
The owner-requested complete list then added 52 people/office assignments and
5 rooms, reaching 205 people and 205 office assignments. Existing names were
transliterated with original source names retained, and undefined roles became
TEACHER. A repeated complete import created zero records and preserved 205 people.
All 186 accounts/core/campus tests, Django system checks, migration consistency
checks and the frontend production build passed on the completed implementation.
Chromium checked person search -> office/map -> refresh, search on the map,
directory entry, F-213/3 left-door label, faculty filtering and URL restoration,
390px search and map overflow, existing E204/Barrel D2/Library search, and no
JavaScript page errors. A temporary local QA account was used and removed.

Remaining verification work: original photographs, the 52 included flagged entries, exact
image attribution, current office allocation, D-212/213/3 relationship, SITAM's
official expanded name, and any unpublished contact or reception information.
