import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.core.serializers.json import DjangoJSONEncoder

from campus.conversation import respond
from knowledge.chat import answer_question
from knowledge.models import Snapshot
from knowledge.provider import Provider, ProviderUnavailable
from knowledge.retrieval import retrieve


class Command(BaseCommand):
    help = "Evaluate 60 fixed KZ/RU/EN questions. Semantic/answer modes make paid OpenAI calls."

    def add_arguments(self, parser):
        parser.add_argument("--lexical-only", action="store_true", help="Offline baseline; no OpenAI requests.")
        parser.add_argument("--answers", action="store_true", help="Also check answer/abstention contracts with OpenAI.")
        parser.add_argument("--snapshot", type=int, help="Draft/retired snapshot allowed only for lexical diagnostics.")
        parser.add_argument("--output", type=Path)
        parser.add_argument("--cases", type=Path, default=Path(__file__).resolve().parents[2] / "evals/golden.json")

    def handle(self, *args, **options):
        if options["answers"] and options["lexical_only"]:
            raise CommandError("--answers cannot be combined with --lexical-only.")
        if options["snapshot"] and not options["lexical_only"]:
            raise CommandError("Explicit snapshots are only available for offline lexical diagnostics.")
        snapshot = (Snapshot.objects.filter(pk=options["snapshot"]).first() if options["snapshot"] else
                    Snapshot.objects.filter(status="active").first())
        if not snapshot:
            raise CommandError("No suitable snapshot. Import/activate the knowledge base first.")
        cases = json.loads(options["cases"].read_text(encoding="utf-8"))
        keys = set(snapshot.entries.values_list("key", flat=True))
        missing = {key for case in cases for key in case["expected_keys"]} - keys
        if missing:
            raise CommandError(f"{len(missing)} gold records missing: review the evaluation set against this snapshot.")
        report = {"snapshot": snapshot.pk, "mode": "lexical_only" if options["lexical_only"] else "semantic_hybrid",
                  "semantic_quality_verified": False, "results": [], "recall_at_5": {},
                  "negative_answers_checked": options["answers"], "completed": False}
        def save_report():
            if options["output"]:
                options["output"].write_text(json.dumps(report, ensure_ascii=False, indent=2, cls=DjangoJSONEncoder), encoding="utf-8")

        provider = None
        try:
            if not options["lexical_only"]:
                provider = Provider()
            for index, case in enumerate(cases, start=1):
                row = {**case, "hit": False if case["answerable"] else None, "retrieved": []}
                if options["answers"]:
                    row["answer_contract_passed"] = False
                stage = "retrieval"
                try:
                    found = retrieve(case["query"], snapshot=snapshot, provider=provider,
                                     lexical_only=options["lexical_only"])
                    row["hit"] = bool({entry.key for entry in found} & set(case["expected_keys"])) if case["answerable"] else None
                    row["retrieved"] = [entry.citation() for entry in found]
                    if options["answers"]:
                        stage = "answer"
                        answer = answer_question(case["query"], campus_lookup=respond)
                        row["answer"] = answer
                        row["answer_contract_passed"] = (
                            answer["status"] == "answered" and bool(answer["sources"]) and answer["language"] == case["language"]
                            if case["answerable"] else answer["status"] in ("not_found", "clarification")
                            and answer["language"] == case["language"])
                except ProviderUnavailable as error:
                    # Save the safe application error, never SDK headers or credentials.
                    row["error"] = {"stage": stage, "message": str(error)}
                report["results"].append(row)
                save_report()
                self.stdout.write(f"[{index}/{len(cases)}] {case['id']}: " + ("error" if "error" in row else "checked"))
        except ProviderUnavailable:
            raise CommandError("OpenAI unavailable; evaluation incomplete. No quality result is claimed.") from None
        finally:
            if provider:
                provider.close()
        for language in ("kk", "ru", "en"):
            rows = [row for row in report["results"] if row["language"] == language and row["answerable"]]
            report["recall_at_5"][language] = sum(row["hit"] for row in rows) / len(rows)
        recall_passed = all(value >= .9 for value in report["recall_at_5"].values())
        report["semantic_quality_verified"] = (not options["lexical_only"] and recall_passed
            and not any(row.get("error", {}).get("stage") == "retrieval" for row in report["results"]))
        report["completed"] = True
        save_report()
        self.stdout.write(json.dumps({key: value for key, value in report.items() if key != "results"}, ensure_ascii=False, indent=2))
        if options["lexical_only"]:
            self.stdout.write("Offline baseline only. Semantic recall and generated answers have NOT been evaluated.")
        elif any("error" in row for row in report["results"]) or not recall_passed or (options["answers"] and not all(row["answer_contract_passed"] for row in report["results"])):
            raise CommandError("Acceptance target not met; inspect the report before release.")
