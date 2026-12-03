# PR #18: latest-main and v46 preservation verification

Historical verification before v46 publication. Complete v46 was subsequently published as a234ba5; see the [integration report](v46-integration.md) for the combined branch and current checks.

Verified on 2026-12-03. PR remains unmerged. This follow-up changes documentation
only; it does not import, commit or alter either local v46 source directory.

## Exact commits and integration outcome

| Reference | Commit |
| --- | --- |
| Freshly fetched origin/main and FETCH_HEAD | `585a1b0fb2a36bf816037951b1104f1da9f6d72b` |
| PR #16 merge commit (GitHub API confirms merged) | `585a1b0fb2a36bf816037951b1104f1da9f6d72b` |
| PR #16 head: feature/campus-v46-deploy | `42b170536a405db7fbd7c113562e5f7f0d86cb4b` |
| PR #16 previous base / merge first parent | `94477dcc0fe9fa8ce79f98246a011b21440d5095` |
| PR #18 code head before and after main integration check | `5b23c0e8971aa7b874e028a497866f56b21c532b` |
| Local C:/Projects/sdu-campus-release HEAD and its remote release ref | `42b170536a405db7fbd7c113562e5f7f0d86cb4b` |

`git fetch origin main` completed. GitHub's main ref independently matches the
fetched commit. `git merge-base --is-ancestor origin/main HEAD` exits 0;
`git rev-list --left-right --count origin/main...HEAD` returned `0 1` before this
documentation follow-up. `git merge --no-edit origin/main` returned **Already up
to date**. No commits needed integration, no history was rewritten, no merge
commit was created, and there were **zero actual merge conflicts**. PR #16 was
already part of PR #18's base. No merge into main was performed.

## Root cause: v46 is staged locally, not committed or pushed

The user identified `C:/Projects/sdu-v46` as the extracted complete v46 archive
and `C:/Projects/sdu-campus-release` as its release checkout. Both are accessible.
The former has no Git repository. The latter is on `feature/campus-v46-deploy`,
with **29 staged added/modified files** and HEAD still at `42b1705...`. The live
remote branch hash is also `42b1705...`.

The seven checked source files below have matching Git blob hashes in the
extracted directory, release working tree and release index. The six new files
are absent from release HEAD, PR #16 head, freshly fetched main and PR #18. The
v46 MapPanel differs from the older MapPanel committed in each remote base.

| Path | Matching extracted / working / staged Git blob |
| --- | --- |
| frontend/public/campus/3d/index.html | `14ff07e0f411d831179cb0a126c884cf77384c97` |
| frontend/src/map/roomAtlas.json | `9a67128e486599a7940726ef0865a6a50a4a0a6a` |
| frontend/src/map/routeGraph.js | `645c5e4282a12fac617c1f538b47708b52980763` |
| frontend/src/MapPanel.jsx | `3a209f91e3ec720ebc57b39b021db48dcc256afe` |
| backend/campus/photo_views.py | `035a0ae2baf696e9f938b5daba60f79372614d13` |
| backend/campus/description_views.py | `3feb76e3b9a362c706896b81514deb34d79e4ccf` |
| backend/campus/migrations/0013_room_description_suggestion.py | `a7d539b9262d19ff3dff29d873849f1da8c1ddff` |

All 159 changed files of PR #16 were inspected through paginated GitHub API
results: none was deleted/renamed, and none of the three named 3D/routing files
was included. A branch name containing v46 did not mean the local staged v46
changes were included in its pushed commit. The earlier audit's absence findings
apply to the Git checkout; they do not describe the newly identified ZIP source.

The local release has an unrelated untracked file too; it was not opened or
changed. Neither its staging area nor either source tree was modified. No
credentials, .env contents or database data were read from those directories.

## Feature preservation and future overlap

`git diff --name-status --diff-filter=DR origin/main HEAD` returned no deletions
or renames. Existing Django campus models, admin, URL configuration, map location
API, all campus migrations, schematic SVG, photo gallery and public campus assets
are unchanged byte-for-byte from main in PR #18. MapPanel has a targeted patch
for search selection/cancellation and the Navigator label, not a file replacement.
Its main blob is `3948c143b7bbe32fffb2ccefc370f98addb53665`; PR #18's is
`7c27f5bc973a946439398e51f487ab356554811e`.

The staged v46 files and PR #18 overlap in five paths:

- README.md
- backend/campus/approved_details.py
- backend/requirements.txt
- frontend/src/MapPanel.jsx
- frontend/src/map/map.css

These are **potential integration overlaps**, not observed merge conflicts.
No v46 merge was attempted. Preserve its 3D viewer, room atlas, route graph,
photo/description endpoints, migrations, models and admin during that later
integration; adapt the critical fixes to its actual MapPanel and API contracts.

The Campus Tour placeholder is unchanged in this follow-up. The real viewer is
present in the local v46 source but is not in PR #18's Git tree. Remove the
placeholder and connect the real implementation when that source is published
and integrated; removing it now would not make the absent implementation run.
Per the user's follow-up, wait for their source archive or separately published
branch rather than committing their staged release work.

## Frontend build

Rerun on the verified code head: PASS, Vite 8.4.1, 46 modules; JS 310.73kB
(91.51kB gzip), CSS 33.12kB (7.85kB gzip).

## Frontend tests

PASS: 14 tests in four files (`npm --prefix frontend test`).

## Browser tests

PASS: all three Chrome checks at widths 360, 390 and 1280 against a production
build (`PLAYWRIGHT_CHANNEL=chrome npm --prefix frontend run test:e2e`). API
fixtures are used, so these are not live-backend or v46 viewer tests.

## Backend checks

Django check: PASS, no issues. Migration drift check: PASS, no changes.
Production check: exits 0 with the existing HSTS W005/W021 warnings.

## Backend tests

PASS: 201 tests in 118.383 seconds on the retained audit-only PostgreSQL cluster.
The cluster was stopped successfully afterward. No existing campus database was
accessed, reset or deleted. This suite tests the PR's committed implementation;
it does not establish correctness of uncommitted v46 code or migrations.

## Merge recommendation

Keep PR #18 **unmerged pending v46 publication and integration verification**.
It preserves the current fetched main, but compatibility with the staged v46
implementation is not yet verified. After v46 is published on its own branch,
reconcile the five overlapping files, replace the Tour placeholder with the real
section, and run the combined 3D/routing/upload/moderation acceptance tests plus
all existing suites before merging either line of work.
