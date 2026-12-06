"""Conservative, offline mapping of observed Google Contacts results to staff.

Search transliteration is useful for finding candidates, never sufficient to
publish a person's email. Only a unique complete name match may be imported.
"""
from collections import Counter, defaultdict
from datetime import datetime, timezone
from html import escape
import json
import re
import unicodedata

from .name_search import latin_search_key


def clean_name(value):
    value = unicodedata.normalize("NFKC", value).strip()
    return re.sub(r"^(?:(?:dr|prof|professor)\.?\s+)+", "", value, flags=re.I).strip()


def name_key(value):
    value = clean_name(value).casefold().replace("’", "").replace("'", "")
    value = "".join(c for c in unicodedata.normalize("NFKD", value) if not unicodedata.combining(c))
    return tuple(sorted(re.findall(r"[^\W\d_]+", value, flags=re.UNICODE)))


def loose_key(value):
    return tuple(sorted(latin_search_key(clean_name(value)).split()))


def normalize_lookup(row):
    if "response" in row:
        response = row["response"]
        data = response.get("structuredContent", {})
        return {"query": row["query"], "contacts": data.get("contacts", []),
                "error": row.get("error") or ("Lookup failed" if response.get("isError") else None),
                "saturated": len(data.get("contacts", [])) >= 25,
                "queried_at": row.get("queried_at", "")}
    return row


def make_plan(people, raw_lookups, checked_date):
    lookups = {}
    for raw in raw_lookups:
        row = normalize_lookup(raw)
        linked = set(row.get("person_ids", [])) | set(lookups.get(row["query"], {}).get("person_ids", []))
        if row["query"] not in lookups or not row.get("error") or lookups[row["query"]].get("error"):
            lookups[row["query"]] = row
        lookups[row["query"]]["person_ids"] = sorted(linked)
    owners, known_emails = defaultdict(set), defaultdict(set)
    for person in people:
        for name in [person["full_name"], person["source_name"]]:
            if name_key(name):
                owners[name_key(name)].add(person["id"])
        for contact in person["contacts"]:
            if "@" in contact["value"]:
                known_emails[contact["value"].casefold()].add(person["id"])
    rows = []
    for person in people:
        primary = clean_name(person["full_name"])
        direct = lookups.get(primary)
        # Fallback queries are explicitly linked to staff IDs in the saved evidence.
        searches = [row for row in lookups.values() if row["query"] == primary or person["id"] in row.get("person_ids", [])]
        candidates = {}
        for search in searches:
            if search.get("error"):
                continue
            for candidate in search.get("contacts", []):
                candidate = {k: candidate.get(k) if isinstance(candidate.get(k), str) else "" for k in ["id", "name", "email"]}
                key = (candidate["id"], candidate["email"].casefold())
                if key not in candidates:
                    candidates[key] = {k: candidate.get(k, "") for k in ["id", "name", "email"]}
                    candidates[key]["queries"] = []
                candidates[key]["queries"].append(search["query"])
        keys = {name_key(person["full_name"]), name_key(person["source_name"])} - {()}
        exact = [c for c in candidates.values() if name_key(c["name"]) in keys]
        emails = {c["email"].casefold() for c in exact}
        row = {"person_id": person["id"], "name": person["full_name"], "source_name": person["source_name"],
               "role": person["role"], "offices": person.get("offices", []), "status": "not_found",
               "reason": "No candidate returned by completed searches", "candidates": list(candidates.values()),
               "queries": [r["query"] for r in searches], "contact": None}
        if not direct or direct.get("error"):
            row.update(status="lookup_error" if direct else "not_searched", reason="Primary search could not complete" if direct else "Primary search has not run")
        elif not exact and any(r.get("error") for r in searches):
            row.update(status="lookup_error", reason="A fallback search could not complete")
        elif any(r.get("saturated") for r in searches):
            row.update(status="review", reason="Search result limit reached; uniqueness cannot be established")
        elif any(len(owners[key]) > 1 for key in keys):
            row.update(status="review", reason="Complete name belongs to multiple database records")
        elif not exact and candidates:
            row.update(status="review", reason="Candidate name differs; transliteration, initials or partial matches require review")
        elif exact and len(emails) != 1:
            row.update(status="review", reason="Multiple email addresses match the complete name")
        elif exact:
            email = next(iter(emails))
            candidate = exact[0]
            if sum(len(part) > 1 for part in name_key(candidate["name"])) < 2:
                row.update(status="review", reason="Incomplete name is insufficient to establish identity")
            elif not re.fullmatch(r"[^@\s,;]+@(?:[a-z0-9-]+\.)*sdu\.edu\.kz", email):
                row.update(status="review", reason="Email is absent, invalid or outside the SDU domain")
            elif not re.fullmatch(r"people/[a-zA-Z0-9_-]+", candidate["id"]):
                row.update(status="review", reason="Missing Google resource identifier")
            elif re.fullmatch(r"\d{5,}", email.partition("@")[0]):
                row.update(status="review", reason="Numeric account address requires confirmation of staff identity")
            elif known_emails[email] - {person["id"]}:
                row.update(status="review", reason="Email already belongs to another database record")
            else:
                row.update(status="matched", reason="Unique complete name, independent of word order; SDU email observed in Google Contacts",
                    contact={"label": "University email", "value": email,
                             "source": f"SDU Google Workspace contact search (Google Contacts); {candidate['id']}; checked {checked_date}"})
        rows.append(row)
    proposed = defaultdict(list)
    for row in rows:
        if row["status"] == "matched":
            # A homonym observed in any other query still invalidates uniqueness.
            keys = {name_key(row["name"]), name_key(row["source_name"])} - {()}
            observed = {c["email"].casefold(): c for c in row["candidates"] if name_key(c["name"]) in keys}
            for search in lookups.values():
                if search.get("error"):
                    continue
                for candidate in search.get("contacts", []):
                    name, email = candidate.get("name"), candidate.get("email")
                    if isinstance(name, str) and isinstance(email, str) and name_key(name) in keys:
                        observed.setdefault(email.casefold(), {"id": candidate.get("id", ""), "name": name, "email": email, "queries": [search["query"]]})
            if len(observed) > 1:
                for candidate in observed.values():
                    if not any(c["id"] == candidate["id"] and c["email"] == candidate["email"] for c in row["candidates"]):
                        row["candidates"].append(candidate)
                row.update(status="review", reason="Multiple email addresses match the complete name", contact=None)
                continue
            proposed[row["contact"]["value"]].append(row)
    for group in proposed.values():
        if len(group) > 1:
            for row in group:
                row.update(status="review", reason="Same email proposed for multiple database records", contact=None)
    return {"version": 1, "checked_date": checked_date, "created_at": datetime.now(timezone.utc).isoformat(),
            "source": "Observed Google Contacts searches using the university Google account",
            "policy": "Unique complete name only. No fuzzy matches, email patterns or inferred identities are imported.",
            "summary": dict(Counter(row["status"] for row in rows)), "rows": rows}


def write_reports(plan, directory):
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "mapping.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
    sections = []
    match_title = "Соответствия по утверждённым правилам" if plan.get("version") == 2 else "Однозначные совпадения"
    for status, title in [("review", "Нужна ваша проверка"), ("lookup_error", "Поиск не завершён из-за ошибки сервиса"),
                          ("not_found", "Адрес не найден"), ("excluded", "Числовые и другие неименные адреса исключены"),
                          ("not_searched", "Поиск ещё не выполнен"), ("matched", match_title)]:
        rows = [row for row in plan["rows"] if row["status"] == status]
        entries = []
        for row in rows:
            candidates = "<br>".join(escape(f"{c['name']} — {c['email']} ({c['id']})") for c in row["candidates"]) or "—"
            offices = ", ".join(o["room"] for o in row["offices"])
            reasons = {
                "No candidate returned by completed searches": "Завершённые поиски не вернули кандидатов.",
                "Primary search could not complete": "Основной поиск не завершён из-за ошибки сервиса.",
                "Primary search has not run": "Основной поиск ещё не выполнен.",
                "A fallback search could not complete": "Дополнительный поиск не завершён из-за ошибки сервиса.",
                "Search result limit reached; uniqueness cannot be established": "Достигнут лимит результатов; однозначность не установлена.",
                "Complete name belongs to multiple database records": "В нашей базе несколько записей с этим полным именем.",
                "Candidate name differs; transliteration, initials or partial matches require review": "Имя отличается: транслитерация, инициалы или частичное совпадение требуют проверки.",
                "Multiple email addresses match the complete name": "Полному имени соответствуют несколько email.",
                "Incomplete name is insufficient to establish identity": "Неполного имени недостаточно для установления соответствия.",
                "Email is absent, invalid or outside the SDU domain": "Адрес отсутствует, некорректен или находится вне домена SDU.",
                "Missing Google resource identifier": "Нет идентификатора записи Google.",
                "Numeric account address requires confirmation of staff identity": "У адреса числовой идентификатор: нужно подтвердить, что это аккаунт сотрудника.",
                "Email already belongs to another database record": "Адрес уже связан с другой записью нашей базы.",
                "Same email proposed for multiple database records": "Один адрес предложен нескольким записям нашей базы.",
                "Unique complete name, independent of word order; SDU email observed in Google Contacts": "Уникальное полное совпадение имени; адрес SDU получен из Google Contacts.",
                "Owner-approved name-based address selection; all corresponding emails retained": "Соответствие по утверждённым правилам; сохранены все подходящие именные адреса.",
                "Only numeric or non-name-based addresses returned; excluded by owner": "Найдены только числовые или неименные адреса; исключены по указанию владельца.",
            }
            entries.append(f"<tr><td>{row['person_id']}</td><td><b>{escape(row['name'])}</b><br>{escape(row['source_name'])}<br><small>{escape(offices)}</small></td><td>{candidates}</td><td>{escape(reasons.get(row['reason'], row['reason']))}</td></tr>")
        sections.append(f"<details {'open' if status in ('review', 'lookup_error') else ''}><summary>{title}: {len(rows)}</summary><div class='table-wrap'><table><thead><tr><th>ID</th><th>Наш справочник / кабинет</th><th>Найденные записи Google</th><th>Результат проверки</th></tr></thead><tbody>{''.join(entries)}</tbody></table></div></details>")
    html = "<!doctype html><html lang='ru'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Почты преподавателей SDU</title><style>body{font:15px/1.6 system-ui;margin:32px auto;max-width:1300px;padding:0 20px;background:#f4f7f7;color:#16333e}h1{line-height:1.2}details{margin:20px 0;padding:18px;background:white;border:1px solid #dbe6e5;border-radius:14px}summary{font-weight:700;cursor:pointer}.table-wrap{overflow:auto}table{border-collapse:collapse;width:100%;margin-top:14px;font-size:13px}td,th{text-align:left;vertical-align:top;padding:12px;border-bottom:1px solid #e3ebeb;overflow-wrap:anywhere}th{background:#eaf2f0}small{color:#61787d}</style>"
    imported = plan.get("import_result")
    import_note = (f"<p><strong>В базе подтверждено наличие {imported.get('total_matched_emails', len(imported['imported']) + len(imported['unchanged']))} сопоставленных email у {len(imported['imported']) + len(imported['unchanged'])} записей.</strong> Последний запуск: добавлено адресов {len(imported.get('added_contacts', imported['imported']))}. Все новые адреса имеют источник и дату проверки.</p>" if imported else "<p>Это план сопоставления; статус фактической записи в базу в нём не зафиксирован.</p>")
    policy_note = ("Дополнительные части имени, порядок слов и обычная транслитерация учитываются по утверждённым правилам. Именные почты сохраняются все; числовые адреса исключены. Подтверждения владельца сохранены в файле политики." if plan.get("version") == 2 else "Полное совпадение имени — правило сопоставления, а не дополнительное подтверждение должности владельца аккаунта.")
    html += f"<h1>Почты преподавателей и сотрудников SDU</h1><p>Дата проверки: {escape(plan['checked_date'])}. Записей: {len(plan['rows'])}. Адреса получены поиском Google Contacts, а не выведены из шаблонов.</p>" + import_note + f"<p>{policy_note} Спорные записи требуют решения пользователя.</p>" + "".join(sections) + "</html>"
    (directory / "review.html").write_text(html, encoding="utf-8")
