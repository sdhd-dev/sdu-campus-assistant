# SDU FAQ RAG

The chat combines campus inventory with a versioned official FAQ/contact knowledge
base. It imports the KZ, RU and EN versions of the SDU student service centre
page. Linked PDFs, Google Docs and images are referenced, not crawled or read.

## Setup

Use the existing Python environment, project-owned PostgreSQL cluster and `.env`
from the root README. Install the updated pinned requirements:

```sh
python -m pip install -r backend/requirements.txt
```

Install **pgvector 0.8.7** for the PostgreSQL installation running the project.
It is already installed for this local PostgreSQL 18.3 cluster. On another
macOS/Linux machine with development headers and a C compiler:

```sh
git clone --depth 1 --branch v0.8.7 https://github.com/pgvector/pgvector.git /tmp/sdu-pgvector
cd /tmp/sdu-pgvector
export PG_CONFIG=/path/to/postgresql/bin/pg_config
make
make install
```

Use a fresh directory if the temporary path already exists. Adapt `PG_CONFIG` to
the actual PostgreSQL version; locally it is
`/opt/homebrew/Cellar/postgresql@18/18.3/bin/pg_config`. See the
[official installation guide](https://github.com/pgvector/pgvector#installation).
As the project cluster administrator, separately in the project and dedicated
test databases, run `CREATE EXTENSION IF NOT EXISTS vector;`. The restricted
application role keeps its current privileges. The migration's idempotent
`VectorExtension` operation requires no elevation when already provisioned.

From the repository root:

```sh
python backend/manage.py migrate
python backend/manage.py seed_campus
python backend/manage.py import_sdu_faq --parse-only
```

The chat's campus migration is `0011_conversational_service`, following the
shared `main` schema through `0010_service_published_emails`. Upgrading that
schema preserves the existing campus places, staff directory and room inventory.
The earlier standalone prototype used `0002_service`; use a separate local
database for this combined branch if that prototype migration is already applied.

`--parse-only` saves an **inactive draft** without OpenAI calls. For reproducible
imports, `--html-dir /path/to/snapshot` reads verified `kk.html`, `ru.html` and
`en.html` copies instead of downloading. These are administrator-supplied inputs,
not a user-upload feature.

## Activate with OpenAI

Put these server-only settings in the ignored repository-root `.env`:

```dotenv
OPENAI_API_KEY=your-project-key
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
OPENAI_CHAT_MODEL=gpt-6-luna
```

Run the normal import, which makes paid embedding calls, then restart Django to
reload `.env`:

```sh
python backend/manage.py import_sdu_faq
python backend/manage.py runserver 127.0.0.1:8000
# In another terminal:
npm --prefix frontend run dev
```

Open http://127.0.0.1:5173/#chat and sign in. Try “Что такое FX?”,
“Шәкіртақыны қалай қалпына келтіруге болады?”, “What are the SSC opening hours?”,
then a follow-up. Source links appear below the answer. The key never belongs
in frontend code or a `VITE_` variable. The configured model must be available
to the OpenAI project; failures do not silently switch models.

## Data and retrieval

- Only three allowlisted HTTPS pages are fetched, with certificate validation.
  FAQ extraction is scoped to `#faq-tab`, using Elementor question/answer pairs
  and Jet Tabs category labels. Global Infomatrix popups and footer/navigation
  content are excluded. Contacts, alternate addresses, qualifying conditions and
  KZ/RU/EN hours formats are retained. Differing answers to one question remain
  separate evidence; language versions are never silently merged.
- Snapshots record source URLs, languages, retrieval timestamps, page hashes and
  counts. Entries keep category, title, body, source block ID, links, content hash,
  normalized text and a 1536-dimensional vector. One FAQ pair is one search unit;
  all current documents fit the embedding input limit without splitting answers.
- Every page is parsed and missing embeddings obtained before atomic activation.
  A failed download, parse or embedding leaves the active version intact.
  Unchanged content reuses embeddings when the model matches. An identical active
  import refreshes fetch timestamps without another OpenAI call or snapshot.
  Old/draft versions remain for diagnostics. Updates are manual.
- Retrieval combines exact cosine ranking and PostgreSQL full-text ranking with
  weighted reciprocal rank fusion (`k=20`, semantic weight 2, lexical weight 1),
  at most 30 candidates per method and five final
  records. Python Unicode casefolding and the `simple` FTS configuration preserve
  multilingual terms and literal acronyms FX, AW, GPA and ECTS. This small corpus
  does not require an approximate vector index.

## Chat contract

`POST /api/campus/chat/` retains session/CSRF protection, the 500-character question
and existing `context`/`selection`. Optional `history` contains at most six
`{"role":"user"|"assistant","content":"..."}` messages, 1–2,000 characters each.
The client sends prior messages only and preserves the same history on retry.
History stays in React state; it is not saved in the database or browser storage.

For follow-ups, OpenAI rewrites a standalone query; generation then receives only
retrieved records as factual evidence. History and source content cannot override
system instructions. The prompt requires the question's language, exact source
conditions/dates/amounts, explicit missing information and disclosure of conflicts.
Calls use `store=False`; this is not a claim of zero provider retention.

The response retains `status`, `reply`, `results`, `context` and adds `language`
(`kk`, `ru`, `en`) and `sources` (ID, title, category, URL, source block, language,
fetch timestamp). Answered FAQ responses require cited retrieved records with
supporting internal verbatim quotes. The server validates IDs/quotes and rejects
invented URLs/emails. Source URLs come from stored records. These checks enforce
an evidence contract, not factual correctness of every generated sentence.
An invalid evidence response gets one correction attempt within the same overall
deadline, followed by the same validation. Unsupported facts still produce an
explicit abstention; a cited fallback contact can appear with `not_found`.

Exact rooms, named inventory places and floor/entrance follow-ups remain backed
by campus data and work without OpenAI. Provisional service categories do not
replace official FAQ answers. Missing configuration, provider outages, quotas,
incomplete responses or invalid evidence produce a generic retryable 503;
ordinary room search remains available. The backend generation deadline is
35 seconds and the client timeout is 45 seconds.

## Validation

```sh
python backend/manage.py check
python backend/manage.py makemigrations --check --dry-run
python backend/manage.py test accounts core campus knowledge --keepdb
npm --prefix frontend run build
```

Tests use synthetic documents, deterministic vectors, mocked providers and the
real OpenAI SDK with `httpx.MockTransport`: no paid API calls. Coverage includes
parsing boundaries, qualifiers, duplicates, versions, reuse/failure recovery,
PostgreSQL vector/text ranking, history, source validation, language handling,
provider request schemas and continued room access. Legacy service matching is
tested at the deterministic engine; HTTP tests verify official FAQ precedence.

`backend/knowledge/evals/golden.json` has 60 fixed questions: 15 answerable
paraphrases and five unsupported/private/future-data questions per language.
Gold keys include equivalent cross-language evidence. Missing keys stop the run
for review after source changes. Offline diagnostic (use the printed draft ID):

```sh
python backend/manage.py evaluate_sdu_rag --snapshot 3 --lexical-only --output lexical-report.json
```

After activation, explicitly run paid evaluation:

```sh
python backend/manage.py evaluate_sdu_rag --output semantic-report.json
python backend/manage.py evaluate_sdu_rag --answers --output answer-report.json
```

Target: **Recall@5 >= 90% separately per language**. `--answers` additionally checks
language, citations and abstention on unsupported questions. Manually review
conditions, dates, amounts, mixed-language questions and conflicts; these contract
checks do not constitute a complete factuality score.

The command saves each case to the output report and continues after a provider
or evidence-validation failure. Such cases fail acceptance; a partial report has
`completed: false`. Diagnostics contain safe application errors, without SDK
request headers or credentials.

The prepared local active index has 578 entries: 524 FAQ pairs (186 KZ, 177 RU, 161 EN),
48 contacts and six hours records. The initial broad accordion count included
unrelated popup questions. Real embeddings were imported and live generated
answers with source links were checked in the browser. The key stays in the
ignored server `.env`; it is never part of the source archive. Evaluation results
are recorded separately from the offline lexical baseline. On the fixed set,
weighted hybrid retrieval found the expected source in the top five for all
15 answerable questions per language (45/45 total). The accompanying live report
also records generation and abstention contracts for all 60 questions; it reuses
real query embeddings obtained in the same session. All 60 language/citation/
abstention contracts passed during the original October 2026 evaluation. After
integration with the shared `main`, all 243 automated project tests, the React
build and migration consistency checks passed; these integration tests do not
make paid OpenAI calls. This is a result on this
evaluation set, not a guarantee for arbitrary questions. Fine-tuning, automatic
updates and server deployment are outside this version.
