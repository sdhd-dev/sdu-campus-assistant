"""Apply the owner's reviewed matching rules to cached, observed email evidence."""
from collections import Counter, defaultdict
import re

from .contact_mapping import clean_name, loose_key, make_plan, name_key, normalize_lookup
from .name_search import latin_search_key


def name_based_email(candidate):
    email = (candidate.get("email") or "").casefold()
    if not re.fullmatch(r"[a-z]+(?:[._'-][a-z]+)*@(?:[a-z-]+\.)*sdu\.edu\.kz", email):
        return False
    parts = re.split(r"[._'-]", email.partition("@")[0])
    shared = {"help", "info", "office", "admin", "support", "contact", "service", "services", "mail", "test", "noreply"}
    if any(part in shared for part in parts):
        return False
    if len(parts) >= 2 and any(len(part) > 1 for part in parts):
        # The address may retain an older surname; identity is checked separately.
        return True
    local = re.sub(r"[^a-z]", "", latin_search_key(email.partition("@")[0]))
    tokens = [word for word in loose_key(candidate.get("name") or "") if len(word) > 1]
    full = [word for word in tokens if word in local]
    if len(set(full)) >= 2:
        return True
    return False


def complete_name_match(person, candidate, policy):
    if candidate["id"] in policy.get("confirmed_candidates", {}).get(str(person["id"]), []):
        return "Owner-confirmed spelling/name variation"
    for original in [person["full_name"], person["source_name"]]:
        for key in [name_key, loose_key]:
            required = Counter(token for token in key(original) if len(token) > 1)
            available = Counter(token for token in key(candidate["name"]) if len(token) > 1)
            # One first name or initials alone cannot establish correspondence.
            if sum(required.values()) < 2:
                continue
            if not (required - available):
                return "Owner rule: complete name retained; order, transliteration and extra name parts accepted"
    return None


def make_reviewed_plan(people, raw_lookups, checked_date, policy):
    plan = make_plan(people, raw_lookups, checked_date)
    plan.update(version=2, policy=policy["description"])
    by_id = {p["id"]: p for p in people}
    owners = defaultdict(set)
    for person in people:
        for name in [person["full_name"], person["source_name"]]:
            if loose_key(name):
                owners[loose_key(name)].add(person["id"])
    # Include complete-name homonyms observed in other searches as candidates too.
    observed = {}
    for raw in raw_lookups:
        lookup = normalize_lookup(raw)
        if lookup.get("error"):
            continue
        for candidate in lookup.get("contacts", []):
            if all(isinstance(candidate.get(k), str) for k in ["id", "name", "email"]):
                observed[(candidate["id"], candidate["email"].casefold())] = {
                    **{k: candidate[k] for k in ["id", "name", "email"]}, "queries": [lookup["query"]]}
    known = defaultdict(set)
    for person in people:
        for contact in person["contacts"]:
            known[contact["value"].casefold()].add(person["id"])
    for row in plan["rows"]:
        person = by_id[row["person_id"]]
        row["contacts"] = []
        row["excluded_candidates"] = []
        if row["status"] in ("lookup_error", "not_searched"):
            continue
        candidates = {(c["id"], c["email"].casefold()): c for c in row["candidates"]}
        for key, candidate in observed.items():
            if complete_name_match(person, candidate, policy):
                candidates.setdefault(key, candidate)
        row["candidates"] = list(candidates.values())
        selected = {}
        for candidate in row["candidates"]:
            if not name_based_email(candidate):
                row["excluded_candidates"].append({**candidate, "reason": "Numeric, non-name-based, invalid or non-SDU address excluded by owner"})
                continue
            reason = complete_name_match(person, candidate, policy)
            if reason and re.fullmatch(r"people/[a-zA-Z0-9_-]+", candidate["id"]):
                selected.setdefault(candidate["email"].casefold(), (candidate, reason))
        row["candidates"] = [c for c in row["candidates"] if name_based_email(c)]
        duplicate = any(owners[loose_key(name)] - {person["id"]} for name in [person["full_name"], person["source_name"]])
        if duplicate and (row["candidates"] or row["status"] == "review"):
            row.update(status="review", reason="Complete name belongs to multiple database records", contact=None)
        elif selected:
            if any(known[email] - {person["id"]} for email in selected):
                row.update(status="review", reason="Email already belongs to another database record", contact=None)
                continue
            contacts = [{"label": "University email", "value": email,
                         "source": f"SDU Google Contacts; {candidate['id']}; checked {checked_date}; owner-approved matching rules 2026-12-05"}
                        for email, (candidate, reason) in selected.items()]
            row.update(status="matched", reason="Owner-approved name-based address selection; all corresponding emails retained",
                       contacts=contacts, contact=contacts[0])
        elif row["candidates"]:
            row.update(status="review", reason="Candidate name differs; transliteration, initials or partial matches require review", contact=None)
        elif row["excluded_candidates"]:
            row.update(status="excluded", reason="Only numeric or non-name-based addresses returned; excluded by owner", contact=None)
        else:
            row.update(status="not_found", reason="No candidate returned by completed searches", contact=None)
    proposed = defaultdict(list)
    for row in plan["rows"]:
        if row["status"] == "matched":
            for contact in row["contacts"]:
                proposed[contact["value"]].append(row)
    for rows in proposed.values():
        if len({row["person_id"] for row in rows}) > 1:
            for row in rows:
                row.update(status="review", reason="Same email proposed for multiple database records", contact=None, contacts=[])
    plan["summary"] = dict(Counter(row["status"] for row in plan["rows"]))
    plan["email_count"] = sum(len(row["contacts"]) for row in plan["rows"] if row["status"] == "matched")
    return plan
