from django.conf import settings
from django.db import models

class SDUConnection(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='sdu_connection')
    encrypted_token = models.TextField()
    scopes = models.JSONField(default=list)
    expires_at = models.DateTimeField()
    student_id = models.CharField(max_length=80)
    fullname = models.CharField(max_length=255, blank=True)
    email = models.EmailField(blank=True)
    connected_at = models.DateTimeField(auto_now_add=True)

class OAuthAttempt(models.Model):
    state_hash = models.CharField(max_length=64, primary_key=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    session_hash = models.CharField(max_length=64)
    encrypted_verifier = models.TextField()
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True)
    cancelled_at = models.DateTimeField(null=True)

class PendingRevocation(models.Model):
    encrypted_token = models.TextField()
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
