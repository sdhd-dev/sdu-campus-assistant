from django.contrib import admin, messages
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import HttpResponseRedirect
from django.urls import reverse
from django.utils.html import format_html
from .models import Block, Entrance, Room, CampusPlace, DirectoryFaculty, Person, OfficeAssignment

@admin.register(CampusPlace)
class CampusPlaceAdmin(admin.ModelAdmin):
    list_display = ("slug", "name", "category", "verification_status", "verified_at")
    list_filter = ("category", "verification_status", "is_service")
    search_fields = ("slug", "name")
    def get_readonly_fields(self, request, obj=None):
        return ("slug",) if obj else ()

admin.site.register([Block, Entrance, Room])


class OfficeInline(admin.TabularInline):
    model = OfficeAssignment
    extra = 0
    autocomplete_fields = ("room",)


@admin.register(Person)
class PersonAdmin(admin.ModelAdmin):
    list_display = ("full_name", "role", "verification_status")
    list_filter = ("verification_status", "role", "offices__faculty")
    search_fields = ("full_name", "source_name")
    readonly_fields = ("search_name", "search_original", "search_transliterated")
    inlines = (OfficeInline,)

    def get_readonly_fields(self, request, obj=None):
        fields = ("search_name", "search_original", "search_transliterated")
        return fields + ("source_key",) if obj else fields


admin.site.unregister(Room)


@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    search_fields = ("code", "name")


admin.site.register(DirectoryFaculty)

from .models import CampusPhoto

@admin.register(CampusPhoto)
class CampusPhotoAdmin(admin.ModelAdmin):
    change_form_template = 'admin/campus/moderation_change_form.html'
    list_display = ('id', 'thumbnail', 'target', 'caption', 'submitted_by', 'approved', 'created_at')
    list_display_links = ('id', 'thumbnail', 'target')
    list_filter = ('approved', 'created_at')
    search_fields = ('caption', 'room__code', 'place__name', 'submitted_by__email')
    readonly_fields = ('target', 'caption', 'submitted_by', 'created_at', 'approved')
    fields = readonly_fields
    actions = ['approve_photos', 'unpublish_photos']
    list_select_related = ('room', 'place', 'entrance', 'submitted_by')

    def has_add_permission(self, request):
        return False

    @admin.display(description='Location')
    def target(self, obj):
        return obj.room or obj.place or obj.entrance or f'Block {obj.block_code}'

    def changeform_view(self, request, object_id=None, form_url='', extra_context=None):
        return super().changeform_view(request, object_id, form_url, {
            **(extra_context or {}), 'moderation_kind': 'photo',
            'show_save': False, 'show_save_and_continue': False, 'show_save_and_add_another': False,
        })

    def response_change(self, request, obj):
        if '_approve' in request.POST or '_unpublish' in request.POST:
            if not self.has_change_permission(request, obj):
                raise PermissionDenied
            self._publish(request, CampusPhoto.objects.filter(pk=obj.pk), '_approve' in request.POST)
            return HttpResponseRedirect(request.path)
        return super().response_change(request, obj)

    def _publish(self, request, queryset, approved):
        changed = 0
        with transaction.atomic():
            for photo in queryset.select_related(None).select_for_update().filter(approved=not approved):
                photo.approved = approved
                photo.save(update_fields=('approved',))
                self.log_change(request, photo, 'Photograph approved.' if approved else 'Photograph returned to pending review.')
                changed += 1
        self.message_user(request, f'{changed} photograph(s) ' + ('approved and published.' if approved else 'returned to pending review.'), messages.SUCCESS, fail_silently=True)

    @admin.display(description='Photo')
    def thumbnail(self, obj):
        return format_html(
            '<img src="{}" alt="Review submitted campus photo" loading="lazy" '
            'style="width:120px;height:90px;object-fit:contain">',
            reverse('campus-photo-image', args=[obj.pk]),
        )

    @admin.action(description='Approve selected photographs', permissions=['change'])
    def approve_photos(self, request, queryset):
        self._publish(request, queryset, True)

    @admin.action(description='Unpublish selected photographs (return to pending)', permissions=['change'])
    def unpublish_photos(self, request, queryset):
        self._publish(request, queryset, False)


from .models import RoomDescriptionSuggestion

@admin.register(RoomDescriptionSuggestion)
class RoomDescriptionSuggestionAdmin(admin.ModelAdmin):
    change_form_template = 'admin/campus/moderation_change_form.html'
    list_display = ('room','submitted_by','reviewed','approved','created_at')
    list_filter = ('reviewed','approved','created_at')
    search_fields = ('room__code','description','submitted_by__email')
    readonly_fields = ('room', 'submitted_by', 'created_at', 'current_description', 'description', 'reviewed', 'approved')
    fields = readonly_fields
    actions = ('approve_selected','reject_selected')
    list_select_related = ('room', 'submitted_by')

    def has_add_permission(self, request):
        return False

    @admin.display(description='Currently published description')
    def current_description(self, obj):
        return obj.room.description or 'No published description.'

    def changeform_view(self, request, object_id=None, form_url='', extra_context=None):
        return super().changeform_view(request, object_id, form_url, {
            **(extra_context or {}), 'moderation_kind': 'description',
            'show_save': False, 'show_save_and_continue': False, 'show_save_and_add_another': False,
        })

    def response_change(self, request, obj):
        if '_approve' in request.POST or '_reject' in request.POST:
            if not self.has_change_permission(request, obj):
                raise PermissionDenied
            self._review(request, RoomDescriptionSuggestion.objects.filter(pk=obj.pk), '_approve' in request.POST)
            return HttpResponseRedirect(request.path)
        return super().response_change(request, obj)

    def _review(self, request, queryset, approve):
        changed = 0
        with transaction.atomic():
            for item in queryset.select_related('room').select_for_update():
                if not item.reviewed:
                    if approve:
                        Room.objects.filter(pk=item.room_id).update(description=item.description)
                    item.reviewed = True
                    item.approved = approve
                    item.save(update_fields=('reviewed', 'approved'))
                    self.log_change(request, item, 'Description approved and published.' if approve else 'Description rejected; published text unchanged.')
                    changed += 1
        self.message_user(request, f'{changed} description(s) ' + ('approved and published.' if approve else 'rejected. Published descriptions were not changed.'), messages.SUCCESS, fail_silently=True)

    @admin.action(description='Approve and publish selected descriptions', permissions=['change'])
    def approve_selected(self, request, queryset):
        self._review(request, queryset, True)

    @admin.action(description='Reject selected descriptions', permissions=['change'])
    def reject_selected(self, request, queryset):
        self._review(request, queryset, False)
