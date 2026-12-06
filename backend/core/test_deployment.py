from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase
from config.database import database_from_url


class ManagedDatabaseTests(SimpleTestCase):
    def test_managed_url_preserves_escaped_credentials_and_pooling_options(self):
        value = database_from_url('postgresql://app:p%40ss%3Aword@ep-pooler.example.invalid/db?sslmode=require&channel_binding=require')
        self.assertEqual(value['PASSWORD'], 'p@ss:word')
        self.assertEqual(value['NAME'], 'db')
        self.assertTrue(value['DISABLE_SERVER_SIDE_CURSORS'])
        self.assertEqual(value['CONN_MAX_AGE'], 0)
    def test_invalid_urls_do_not_echo_credentials(self):
        for value in ['sqlite:///db', 'postgresql://app:private@host/db?sslmode=disable',
                      'postgresql://app:private@host/db?options=-c', 'postgresql://host/db#fragment']:
            with self.assertRaises(ImproperlyConfigured) as error:
                database_from_url(value)
            self.assertNotIn('private', str(error.exception))
