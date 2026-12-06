from django.urls import path
from django.contrib import admin
from campus.catalog_views import catalog
from campus.navigation_views import navigation_inventory
from campus.service_views import services
from campus.photo_views import photos, photo_image
from campus.description_views import room_descriptions
from sdu_portal import views as sdu_views

from accounts.views import (
    current_user, google_link, google_sign_in, login, logout, profile, register, security,
    two_factor_email_code, two_factor_email_disable, two_factor_email_enable, two_factor_resend,
    two_factor_verify, verification,
    verification_cancel, verification_confirm, verification_start,
)
from core.views import health, application_index
from campus.views import search
from campus.chat_views import chat
from campus.map_views import location, map_blocks

urlpatterns = [
    path('', application_index, name='application-index'),
    path("api/sdu/status/", sdu_views.status, name="sdu-status"),
    path("api/sdu/connect/", sdu_views.connect, name="sdu-connect"),
    path("api/sdu/callback/", sdu_views.callback, name="sdu-callback"),
    path("api/sdu/disconnect/", sdu_views.disconnect, name="sdu-disconnect"),
    path("api/sdu/profile/", sdu_views.data, {"kind": "profile"}, name="sdu-profile"),
    path("api/sdu/schedule/", sdu_views.data, {"kind": "schedule"}, name="sdu-schedule"),
    path("api/sdu/transcript/", sdu_views.data, {"kind": "transcript"}, name="sdu-transcript"),
    path("api/campus/navigation/", navigation_inventory, name="campus-navigation"),
    path("api/campus/chat/", chat, name="campus-chat"),
    path("admin/", admin.site.urls),
    path("api/campus/photos/", photos, name="campus-photos"),
    path("api/campus/photos/<int:pk>/image/", photo_image, name="campus-photo-image"),
    path("api/campus/room-descriptions/", room_descriptions, name="room-descriptions"),
    path("api/campus/catalog/", catalog, name="campus-catalog"),
    path("api/campus/services/", services, name="campus-services"),
    path("api/campus/blocks/", map_blocks, name="campus-blocks"),
    path("api/campus/location/", location, name="campus-location"),
    path("api/campus/search/", search, name="campus-search"),
    path("api/health/", health, name="health"),
    path("api/auth/register/", register, name="register"),
    path("api/auth/login/", login, name="login"),
    path("api/auth/google/", google_sign_in, name="google-sign-in"),
    path("api/auth/two-factor/verify/", two_factor_verify, name="two-factor-verify"),
    path("api/auth/two-factor/resend/", two_factor_resend, name="two-factor-resend"),
    path("api/auth/logout/", logout, name="logout"),
    path("api/auth/me/", current_user, name="current-user"),
    path("api/auth/security/", security, name="security"),
    path("api/auth/security/google/", google_link, name="google-link"),
    path("api/auth/security/two-factor/email/code/", two_factor_email_code, name="two-factor-email-code"),
    path("api/auth/security/two-factor/email/enable/", two_factor_email_enable,
         name="two-factor-email-enable"),
    path("api/auth/security/two-factor/email/disable/", two_factor_email_disable,
         name="two-factor-email-disable"),
    path("api/profile/", profile, name="profile"),
    path("api/profile/verification/", verification, name="verification"),
    path("api/profile/verification/start/", verification_start, name="verification-start"),
    path("api/profile/verification/confirm/", verification_confirm, name="verification-confirm"),
    path("api/profile/verification/cancel/", verification_cancel, name="verification-cancel"),
]
