# Conversational Campus Search

The official FAQ RAG now extends this first-version inventory conversation.
See [RAG setup and current API additions](rag.md). Service keyword examples below
describe the legacy deterministic engine; the chat prioritizes official FAQ
evidence and requires OpenAI configuration for those questions.

Implements: “As a user, I want to ask campus location and service questions in a
conversation so that I can find information using everyday language.”

This feature is based on `feature/room-building-search` (commit
`c2c3ff75f0e1fe4b1127216ba6261ae5c199e327`), which already contains accounts,
the Home screen and campus inventory. `main` currently contains only a README;
merge the inventory foundation before merging this feature into `main`.

## Run locally

Use the Python environment, PostgreSQL database and `.env` described in the root
README. From the repository root:

```sh
python backend/manage.py migrate
python backend/manage.py seed_campus
python backend/manage.py seed_services
npm --prefix frontend ci
```

Start Django and Vite in separate terminals:

```sh
python backend/manage.py runserver 127.0.0.1:8000
npm --prefix frontend run dev
```

Open http://127.0.0.1:5173, sign in and choose **Ask the campus assistant** on Home,
or open `#chat`. Try:

1. `Где E204?` → block E, floor 2 and the existing inventory confidence.
2. `А какой вход?` → the main entrance, using E204 as context.
3. `How do I get to barrel D2?` → E221, floor 2, using the recorded barrel alias.
4. `Where is the library?` → the service record and its available location.
5. `When does it open?` → recorded hours, or an explicit unknown-hours answer.
6. `I need help with Wi-Fi` → the IT support category.
7. `Where is E999?` → not found; no room is inferred or created.

**Новый диалог** clears messages and context. Messages live only in React state
and disappear when leaving or refreshing the chat. The server stores no chat
transcript; no authentication tokens or messages are written to localStorage.

## Service data

Migration `campus/0002_service.py` adds `Service`: unique slug, name, aliases,
keywords, description, optional room, free-text location, opening hours, contact,
source URL and a verification flag. The existing room/block schema and search
endpoint are unchanged.

`seed_services` adds four **unverified demonstration categories**: Library,
Student Services, IT Support and Advisor Desk. These are example service
classifications, not an official SDU directory. Their locations, hours and
contacts are deliberately blank. The assistant marks them provisional and does
not invent those details. Repeating the command preserves manual corrections.

Before using the service directory as university information, the project team
must confirm service names and supply authoritative locations, hours, contacts
and source URLs. Edit records through Django's ORM or the team's data-import
workflow. Set `verified=True` only after checking the record. A linked room's
provisional status is still disclosed independently of the service status.

## API

`POST /api/campus/chat/` uses the existing signed-in session and CSRF convention.
Send JSON with `Content-Type: application/json` and `X-CSRFToken` from the current
session response:

```json
{"message": "Where is E204?"}
```

Response shape (IDs depend on the database):

```json
{
  "status": "answered",
  "reply": "...location and confidence text...",
  "results": [{"id": 1, "type": "room", "code": "E204", "floor": 2}],
  "context": {"type": "room", "id": 1}
}
```

The actual result includes the existing room/block serialization: entrance,
source, provisional status, etc. A service includes its description, location,
hours, contact, source, provisional flag and optional serialized room.

For follow-ups, pass the previous response's context:

```json
{"message": "What floor is it on?", "context": {"type": "room", "id": 1}}
```

`status` is `answered`, `clarification` or `not_found`. Multiple matches return
up to five choices with no active context. The UI sends the chosen result's
reference in `selection`; this is also resolved against the current inventory.
Deleted records and new unknown topics do not reuse an old answer. Send no
context to start a separate conversation. No server-side conversation identifier
or growing history payload is needed.

Messages must be nonempty strings of at most 500 characters. References must
contain a type (`room`, `block`, `service`) and a positive 64-bit integer ID.
Invalid JSON fields return 400, anonymous/expired sessions with a valid CSRF token
return 401, missing/invalid CSRF returns 403, unsupported methods return 405 and
inventory database failures return retryable 503. Responses are not cached.

## Matching and limits

This is a deterministic first version supporting common Russian and English
campus questions, without external LLM calls, API keys or additional runtime
dependencies. It recognizes explicit room codes, barrel aliases, blocks, names
and service keywords. Intent words identify location, floor, entrance, hours and
contact questions. A small Russian suffix normalizer covers common inflections.
Broader paraphrases depend on adding aliases/keywords; this is not a general
purpose language model. Kazakh and other languages are not yet supported.

Only follow-up questions with no new topic may reuse the selected entity. Each
turn reads current database records. Queries use bound SQL parameters, individual
JSON alias/keyword elements and bounded result sets, following the existing
C-locale Cyrillic matching convention. Unknown room codes never create inventory.
The assistant reports entrance recommendations already present in the project;
it does not calculate a route, walking distance or shortest path.

The UI provides loading feedback, disabled duplicate submission, an abort on
unmount, a 15-second request deadline, retry without duplicating the question,
an accessible conversation log, labelled form, keyboard submission, example
questions, follow-up buttons and a link back to ordinary room search. It limits
one open conversation to about 50 turns and prompts for a new dialogue afterward.

## Validation

```sh
python backend/manage.py check
python backend/manage.py makemigrations --check --dry-run
python backend/manage.py test accounts core campus --keepdb
npm --prefix frontend run build
```

The conversation tests cover RU/EN room questions, aliases, block entrances,
follow-ups, service names and needs, service hours/contacts, unknown details and
confidence, ambiguous selection, missing/deleted context, result limits,
authentication, CSRF, payload validation, database failures and idempotent seeding.
They use a dedicated test database; example hours and contacts in fixtures do
not populate the development or production directory.
