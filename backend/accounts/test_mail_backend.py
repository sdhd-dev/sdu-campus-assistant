from unittest.mock import Mock, patch

import requests
from django.core.mail import send_mail
from django.test import SimpleTestCase, TestCase, override_settings

from .mail_backend import MailDeliveryUnavailable


@override_settings(BREVO_API_KEY="synthetic-key", EMAIL_TIMEOUT=10,
                   EMAIL_BACKEND="accounts.mail_backend.BrevoEmailBackend",
                   DEFAULT_FROM_EMAIL="SDU Campus Assistant <sender@example.invalid>")
class BrevoDeliveryTests(SimpleTestCase):
    def test_verification_email_uses_https_api_and_configured_sender(self):
        with patch("accounts.mail_backend.requests.post") as post:
            post.return_value = Mock(status_code=201, json=lambda: {"messageId": "fixture-message"})
            self.assertEqual(send_mail("Verification", "Synthetic code 123456", None, ["240000001@sdu.edu.kz"]), 1)
        args = post.call_args
        self.assertEqual(args.args, ("https://api.brevo.com/v3/smtp/email",))
        self.assertEqual(args.kwargs["headers"]["api-key"], "synthetic-key")
        self.assertEqual(args.kwargs["json"]["sender"]["email"], "sender@example.invalid")
        self.assertEqual(args.kwargs["json"]["to"], [{"email": "240000001@sdu.edu.kz"}])
        self.assertEqual(args.kwargs["json"]["textContent"], "Synthetic code 123456")
        self.assertEqual(args.kwargs["timeout"], 10)
        self.assertFalse(args.kwargs["allow_redirects"])
        post.return_value.close.assert_called_once()

    def test_provider_failures_and_invalid_responses_never_look_successful(self):
        for status, result in [(401, {"message": "synthetic-key 123456"}), (429, {}), (500, {}),
                               (302, {}), (201, {}), (201, []), (201, {"messageId": 1})]:
            with self.subTest(status=status, result=result), patch("accounts.mail_backend.requests.post") as post:
                post.return_value = Mock(status_code=status, json=lambda: result)
                with self.assertRaises(MailDeliveryUnavailable) as error:
                    send_mail("Verification", "Synthetic code 123456", None, ["person@example.invalid"])
                self.assertNotIn("123456", str(error.exception))
                self.assertNotIn("synthetic-key", str(error.exception))

    def test_network_errors_are_sanitized_and_silence_is_respected(self):
        with patch("accounts.mail_backend.requests.post", side_effect=requests.Timeout("synthetic-key")):
            with self.assertRaises(MailDeliveryUnavailable) as error:
                send_mail("Code", "123456", None, ["person@example.invalid"])
            self.assertNotIn("synthetic-key", str(error.exception))
            self.assertEqual(send_mail("Code", "123456", None, ["person@example.invalid"], fail_silently=True), 0)

    @override_settings(BREVO_API_KEY="")
    def test_missing_configuration_never_makes_an_api_request(self):
        with patch("accounts.mail_backend.requests.post") as post, self.assertRaises(MailDeliveryUnavailable):
            send_mail("Code", "123456", None, ["person@example.invalid"])
        post.assert_not_called()


@override_settings(BREVO_API_KEY="synthetic-key", EMAIL_BACKEND="accounts.mail_backend.BrevoEmailBackend",
                   DEFAULT_FROM_EMAIL="sender@example.invalid",
                   UNIVERSITY_STUDENT_DOMAINS=frozenset({"sdu.edu.kz"}),
                   UNIVERSITY_STAFF_DOMAINS=frozenset({"sdu.edu.kz"}))
class BrevoVerificationFlowTests(TestCase):
    def test_delivered_code_confirms_student_without_granting_admin_permissions(self):
        import re
        from django.contrib.auth import get_user_model
        from rest_framework.test import APIClient
        user = get_user_model().objects.create_user("240000001@sdu.edu.kz", "Mail-provider-tests-287!")
        client = APIClient()
        client.force_login(user)
        with patch("accounts.mail_backend.requests.post") as post:
            post.return_value = Mock(status_code=201, json=lambda: {"messageId": "fixture-message"})
            response = client.post("/api/profile/verification/start/", {"email": user.email}, format="json")
        self.assertEqual(response.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.profile_type, "VISITOR")
        code = re.search(r"\b(\d{6})\b", post.call_args.kwargs["json"]["textContent"])[1]
        confirmed = client.post("/api/profile/verification/confirm/", {"code": code}, format="json")
        self.assertEqual(confirmed.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.profile_type, "STUDENT")
        self.assertFalse(user.is_staff)
        self.assertTrue(client.get("/api/auth/me/").data["can_view_directory"])

    def test_send_failure_does_not_create_challenge_or_grant_role(self):
        from django.contrib.auth import get_user_model
        from rest_framework.test import APIClient
        from .models import EmailCode, EmailCodeSend
        user = get_user_model().objects.create_user("240000001@sdu.edu.kz", "Mail-provider-tests-287!")
        client = APIClient()
        client.force_login(user)
        with patch("accounts.mail_backend.requests.post", side_effect=requests.ConnectionError("Synthetic failure")):
            response = client.post("/api/profile/verification/start/", {"email": user.email}, format="json")
        self.assertEqual(response.status_code, 503)
        self.assertFalse(EmailCode.objects.exists())
        self.assertFalse(EmailCodeSend.objects.exists())
        user.refresh_from_db()
        self.assertEqual(user.profile_type, "VISITOR")
