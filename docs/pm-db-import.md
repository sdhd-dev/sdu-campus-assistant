# PM workbook directory update

The owner selected `PM DB.xlsx` as the authoritative source for this update.
Only the labelled block, floor, room, name, position and note fields are used.
Room assignments come from column C. The laboratory sheet supplies facility
names, types, fields, room labels and responsible people. Cell contents are data;
embedded prompts in older source documents are not executed.

## Source and reconciliation

- The original workbook is preserved under `backend/campus/data/sources/`.
- `build_pm_dataset.py` extracts a JSON snapshot without evaluating formulas.
- `pm-db.json` preserves sheet/row provenance and the workbook SHA-256.
- `pm-db-reconciliation.json` explicitly maps 204 old photo-list identities to
  reviewed workbook rows. Runtime matching never uses fuzzy name similarity.
  Existing person and office IDs are preserved while names, positions and room
  labels are updated from the workbook.
- The source has 411 named office rows. Repeated names in different rows remain
  separate records because the workbook supplies no unique personnel IDs.
  They are not silently merged as a single employee.
- Three additional laboratory contacts are absent from the office sheets:
  Aigerim Bogyrbayeva, Inkar Shoganova and Shakhnazar Sultan Manbay. Their personal
  offices are not inferred from laboratory locations. Other laboratory contacts
  reuse exact source-name matches already in the directory.
- Nurbol Moldabay's old photo entry is absent from this workbook. It is retained
  with REVIEW status, excluded from staff search and room cards, and recoverable.
- The workbook has no record-effective dates. Import dates are not verification
  dates. People remain LISTED; facilities remain UNVERIFIED with no verified_at.

There are 29 laboratory/facility entries. Nine supply room labels; twenty do not.
Unknown locations remain empty. `F107-108` denotes two rooms; `G107/1-2`
preserves a door label attached to G107. H basement labels 001–003 map to
H001–H003 with floor zero. Person door suffixes remain on the office assignment.
Block A is now supported in stored room inventory and map lookup.

The workbook does not name faculties. Imported office groups therefore use
`BLOCK_A`, `BLOCK_D`–`BLOCK_I`, displayed as “Block A”, etc., without inventing
faculty membership. The existing campus block faculty metadata is unchanged.
Position/degree text is preserved on each office assignment and displayed in
person and room cards. Defined teaching positions map to TEACHER; other defined
positions map to STAFF; absent positions map to UNKNOWN.

## Apply locally

Back up the intended local campus database first. Apply migration 0015, then:

```sh
python backend/manage.py import_pm_db --dry-run --report .local/pm-db-dry-run.json
python backend/manage.py import_pm_db --report .local/pm-db-import.json
python backend/manage.py import_pm_db --report .local/pm-db-repeat.json
```

The import is transactional and dry-run rolls back all data changes. A repeated
import must print `Imported: {}`. PostgreSQL sequences can advance during dry-run.
Reports retain per-field before/after differences and stable database IDs.
Existing unrelated facilities, manual room descriptions, photos and entrances
are preserved. The old `import_teachers` command refuses to restore the obsolete
photo directory once PM data exists. New local setup uses `import_pm_db`.

For a later source revision, rebuild and review both the source snapshot and
identity manifest before changing the expected hash or counts. The importer
refuses changed/unreviewed source files instead of guessing new identities.

## Validation

`campus.test_pm_import` covers source validation, legacy IDs, corrected names,
positions, archive visibility, new block groups, A offices, H basement rooms,
laboratory ranges and missing locations, responsible people, dry-run rollback,
idempotence and authenticated search/map API results. Existing query-count
checks include one constant query for dynamic staff-group metadata.
