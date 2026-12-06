from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from django.utils import timezone

from .models import CampusPlace, OfficeAssignment, Person, Room


@override_settings(OPENAI_API_KEY='')
@override_settings(UNIVERSITY_STUDENT_DOMAINS=frozenset({"sdu.edu.kz"}), UNIVERSITY_STAFF_DOMAINS=frozenset({"sdu.edu.kz"}))
class UploadedDataChatTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        for command in ['seed_campus', 'seed_campus_places', 'seed_campus_services', 'import_pm_db']:
            call_command(command, stdout=StringIO())
        cls.user = get_user_model().objects.create_user('data-chat@example.invalid', 'Data-chat-tests-927!')

    def setUp(self):
        self.user.profile_type = self.user.verified_affiliation = "STUDENT"
        self.user.university_email = "240000001@sdu.edu.kz"
        self.user.affiliation_verified_at = timezone.now()
        self.user.affiliation_source = "EMAIL"
        self.user.save()
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.user)
        token = self.client.get('/api/auth/me/').data['csrf_token']
        self.client.credentials(HTTP_X_CSRFTOKEN=token)

    def ask(self, message, **context):
        with patch('knowledge.chat.Provider') as provider:
            response = self.client.post('/api/campus/chat/', {'message': message, **context}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        provider.assert_not_called()
        return response.data

    def test_staff_office_in_latin_cyrillic_genitive_and_reverse_order(self):
        for query in ['Какой кабинет у Ali Baigelenov?', 'Какой кабинет у Али Байгеленова?',
                      'Where is the office of Baigelenov Ali?', 'Али Байгеленовтың кабинеті қайда?']:
            with self.subTest(query=query):
                data = self.ask(query)
                self.assertEqual(data['status'], 'answered')
                self.assertEqual(data['results'][0]['name'], 'Ali Baigelenov')
                self.assertIn('I308', data['reply'])
                self.assertEqual(data['context']['type'], 'person')
                self.assertTrue(data['data_sources'])
                self.assertEqual(data['navigation_targets'][0]['type'], 'room')

    def test_followups_use_fresh_offices_and_do_not_invent_personal_contacts(self):
        first = self.ask('Какой кабинет у Али Байгеленова?')
        floor = self.ask('А какой этаж?', context=first['context'])
        self.assertIn('этаж 3', floor['reply'])
        contact = self.ask('Есть опубликованные контакты?', context=first['context'])
        self.assertIn('Личные контакты в данных не указаны', contact['reply'])
        for query in ['Как связаться?', 'Как с ним связаться?', 'Does he have an email?']:
            followup = self.ask(query, context=first['context'])
            self.assertEqual(followup['context'], first['context'])
            self.assertEqual(followup['data_domain'], 'directory')
        route = self.ask('Построй маршрут туда', context=first['context'])
        self.assertEqual(route['navigation_targets'][0]['type'], 'room')
        service = self.ask('Какие контакты и часы работы SSC?', context=first['context'])
        self.assertEqual(service['data_domain'], 'services')
        switched = self.ask('Какой кабинет у Али Байгеленова?', context=service['context'])
        self.assertEqual(switched['context'], first['context'])
        person = Person.objects.get(pk=first['context']['id'])
        office = person.offices.first()
        office.room = Room.objects.get(code='I204')
        office.source_room = 'I204'
        office.save()
        changed = self.ask('А какой этаж?', context=first['context'])
        self.assertIn('I204', changed['reply'])
        self.assertNotIn('I308', changed['reply'])
        no_hours = self.ask('Какие часы приёма?', context=first['context'])
        self.assertIn('Часы приёма сотрудника в данных не указаны', no_hours['reply'])

    def test_unknown_and_voice_like_name_never_gets_an_invented_office(self):
        for query in ['Какой кабинет у Алибы Елены?', 'Где офис преподавателя Несуществующий Человек?']:
            data = self.ask(query)
            self.assertEqual(data['status'], 'not_found')
            self.assertEqual(data['results'], [])
            self.assertEqual(data['navigation_targets'], [])
            self.assertNotIn('I308', data['reply'])

    def test_typo_suggestion_needs_confirmation_even_with_one_candidate(self):
        data = self.ask('Какой кабинет у Ali Baigelinov?')
        self.assertEqual(data['status'], 'clarification')
        self.assertIsNone(data['context'])
        self.assertEqual(data['navigation_targets'], [])
        candidate = next(p for p in data['results'] if p['name'] == 'Ali Baigelenov')
        selected = self.ask(candidate['name'], selection={'type': 'person', 'id': candidate['id']})
        self.assertEqual(selected['status'], 'answered')
        self.assertIn('I308', selected['reply'])

    def test_homonyms_are_not_merged_and_review_records_stay_hidden(self):
        original = Person.objects.get(full_name='Ali Baigelenov')
        other = Person.objects.create(source_key='synthetic-homonym', full_name=original.full_name, source_name=original.source_name, source='Synthetic fixture')
        old = original.offices.first()
        OfficeAssignment.objects.create(source_key='synthetic-homonym-office', person=other, faculty=old.faculty, room=Room.objects.get(code='I204'), source_room='I204')
        data = self.ask('Какой кабинет у Ali Baigelenov?')
        self.assertEqual(data['status'], 'clarification')
        self.assertEqual({r['id'] for r in data['results']}, {original.pk, other.pk})
        original.verification_status = 'REVIEW'
        original.save()
        hidden = self.ask('А какой этаж?', context={'type': 'person', 'id': original.pk})
        self.assertEqual(hidden['status'], 'not_found')

    def test_four_service_cards_supply_contacts_hours_and_notes(self):
        aliases = {'student-service-center': 'SSC', 'international-relations': 'международного отдела',
                   'medical-center': 'медпункта', 'advising-desk': 'Advising Desk'}
        for card in CampusPlace.objects.filter(is_service=True):
            with self.subTest(card=card.slug):
                hours = self.ask(f'Какие часы работы {aliases[card.slug]}?')
                self.assertEqual(hours['data_domain'], 'services')
                self.assertIn(card.opening_hours, hours['reply'])
                self.assertIn(card.working_days, hours['reply'])
                if card.lunch_break:
                    self.assertIn(card.lunch_break, hours['reply'])
                if card.document_collection_hours:
                    self.assertIn(card.document_collection_hours, hours['reply'])
                if card.schedule_note:
                    self.assertIn(card.schedule_note, hours['reply'])
                contacts = self.ask(f'Как связаться с {aliases[card.slug]}?')
                for contact in card.contacts:
                    self.assertIn(contact['value'], contacts['reply'])
                self.assertTrue(contacts['data_sources'])

    def test_service_context_and_multiple_explicit_services(self):
        first = self.ask('Где SSC?')
        followup = self.ask('А какой обед?', context=first['context'])
        self.assertIn(CampusPlace.objects.get(slug='student-service-center').lunch_break, followup['reply'])
        weekend = self.ask('А в субботу?', context=first['context'])
        self.assertEqual(weekend['data_domain'], 'services')
        both = self.ask('До скольки работают ЦОО и Advising Desk в будни?')
        self.assertEqual(both['status'], 'answered')
        self.assertEqual(len(both['results']), 2)
        all_services = self.ask('Покажи контакты всех сервисов')
        self.assertEqual(len(all_services['results']), 4)

    def test_service_data_changes_are_used_on_the_next_question(self):
        first = self.ask('Какие часы работы SSC?')
        card = CampusPlace.objects.get(slug='student-service-center')
        card.opening_hours = '10:00–16:00 (synthetic fixture)'
        card.contacts = [{'label': 'Email', 'value': 'changed@example.invalid'}]
        card.save()
        changed = self.ask('Какие контакты и часы работы SSC?')
        self.assertIn(card.opening_hours, changed['reply'])
        self.assertIn('changed@example.invalid', changed['reply'])
        self.assertNotEqual(first['reply'], changed['reply'])

    def test_no_office_and_missing_service_fields_are_explicit(self):
        person = Person.objects.get(full_name='Ali Baigelenov')
        person.offices.all().delete()
        answer = self.ask('Какой кабинет у Ali Baigelenov?')
        self.assertIn('Кабинет в данных не указан', answer['reply'])
        self.assertEqual(answer['navigation_targets'], [])
        card = CampusPlace.objects.get(slug='student-service-center')
        card.contacts = []
        card.opening_hours = ''
        card.save()
        missing = self.ask('Какие контакты и часы работы SSC?')
        self.assertIn('в данных не указано', missing['reply'])

    def test_anonymous_access_remains_protected(self):
        response = APIClient().post('/api/campus/chat/', {'message': 'Ali Baigelenov'}, format='json')
        self.assertEqual(response.status_code, 401)
