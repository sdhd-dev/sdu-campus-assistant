"""Demonstration categories, deliberately without invented SDU contact details."""
from django.core.management.base import BaseCommand
from django.db import transaction

from campus.models import Service


SERVICES = [
    ("library", "Library / Библиотека", ["library", "библиотека"],
     ["book", "borrow", "reading", "study", "книг", "читать", "чтение"],
     "Книги, учебные материалы и места для самостоятельной работы."),
    ("student-services", "Student Services / Студенческий офис",
     ["student services", "student office", "студенческий офис", "центр обслуживания студентов"],
     ["student card", "id card", "certificate", "enrollment", "справк", "студенческ", "документ"],
     "Вопросы о студенческих документах, справках и студенческом билете."),
    ("it-support", "IT Support / ИТ-поддержка",
     ["it support", "helpdesk", "ит поддержка", "техподдержка"],
     ["wifi", "internet", "password", "network", "интернет", "парол", "сеть"],
     "Помощь с доступом к сети, интернету и учётным записям."),
    ("advisor-desk", "Advisor Desk / Академический консультант",
     ["advisor desk", "advisor", "academic advisor", "эдвайзер", "консультант"],
     ["course", "registration", "academic", "предмет", "курс", "дисциплин", "учебный план"],
     "Вопросы об учебном плане и выборе дисциплин."),
]


class Command(BaseCommand):
    help = "Add four unverified service categories without locations/hours; preserve existing data."

    @transaction.atomic
    def handle(self, *args, **options):
        created = 0
        for slug, name, aliases, keywords, description in SERVICES:
            _, new = Service.objects.get_or_create(slug=slug, defaults={
                "name": name, "aliases": aliases, "keywords": keywords,
                "description": description,
            })
            created += int(new)
        self.stdout.write(self.style.SUCCESS(
            f"Services seeded: {created} new unverified categories; existing records preserved."
        ))
