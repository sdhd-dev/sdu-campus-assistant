"""Server-only delivery of verification emails through the Brevo HTTPS API."""
from email.utils import parseaddr

import requests
from django.conf import settings
from django.core.mail.backends.base import BaseEmailBackend


class MailDeliveryUnavailable(OSError):
    """Safe error: never includes provider responses, recipients, codes or API keys."""


class BrevoEmailBackend(BaseEmailBackend):
    def send_messages(self, email_messages):
        sent = 0
        for message in email_messages or []:
            if not message.recipients():
                continue
            try:
                self._send(message)
            except MailDeliveryUnavailable:
                if not self.fail_silently:
                    raise
            else:
                sent += 1
        return sent

    def _send(self, message):
        key = settings.BREVO_API_KEY
        if not key or message.attachments:
            raise MailDeliveryUnavailable("Email delivery is not configured for this message.")
        name, address = parseaddr(message.from_email)
        payload = {"sender": {"name": name or "SDU Campus Assistant", "email": address},
                   "to": [{"email": parseaddr(email)[1]} for email in message.to],
                   "subject": message.subject, "textContent": message.body}
        if message.content_subtype == "html":
            payload["htmlContent"] = payload.pop("textContent")
        for field in ("cc", "bcc"):
            if getattr(message, field):
                payload[field] = [{"email": parseaddr(email)[1]} for email in getattr(message, field)]
        if message.reply_to:
            payload["replyTo"] = {"email": parseaddr(message.reply_to[0])[1]}
        response = None
        try:
            response = requests.post(
                "https://api.brevo.com/v3/smtp/email", json=payload,
                headers={"api-key": key, "Accept": "application/json"},
                timeout=settings.EMAIL_TIMEOUT, allow_redirects=False,
            )
            if response.status_code != 201:
                raise MailDeliveryUnavailable("Email delivery is temporarily unavailable.")
            result = response.json()
            if not isinstance(result, dict) or not isinstance(result.get("messageId"), str) or not result["messageId"]:
                raise MailDeliveryUnavailable("Email delivery could not be confirmed.")
        except (requests.RequestException, ValueError, TypeError):
            raise MailDeliveryUnavailable("Email delivery is temporarily unavailable.") from None
        finally:
            if response is not None:
                response.close()
