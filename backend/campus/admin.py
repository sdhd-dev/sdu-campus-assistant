from django.contrib import admin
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
    list_display = ('id', 'room', 'place', 'entrance', 'submitted_by', 'approved', 'created_at')
    list_filter = ('approved', 'created_at')
    list_editable = ('approved',)
    readonly_fields = ('submitted_by', 'created_at', 'preview')
    actions = ['approve_photos']

    @admin.display(description='Photo preview')
    def preview(self, obj):
        if not obj.pk:
            return 'No photo yet.'
        return format_html('<img src="{}" alt="Submitted campus photo" style="max-width:480px;max-height:360px">', reverse('campus-photo-image', args=[obj.pk]))

    @admin.action(description='Approve selected photographs', permissions=['change'])
    def approve_photos(self, request, queryset):
        queryset.update(approved=True)


from django.db import transaction
from .models import RoomDescriptionSuggestion

@admin.register(RoomDescriptionSuggestion)
class RoomDescriptionSuggestionAdmin(admin.ModelAdmin):
    list_display = ('room','submitted_by','reviewed','approved','created_at')
    list_filter = ('reviewed','approved','created_at')
    search_fields = ('room__code','description','submitted_by__email')
    readonly_fields = ('room','submitted_by','description','created_at')
    actions = ('approve_selected','reject_selected')

    @admin.action(description='Approve and publish selected descriptions', permissions=['change'])
    def approve_selected(self, request, queryset):
        with transaction.atomic():
            for item in queryset.select_related('room').select_for_update():
                if not item.reviewed:
                    Room.objects.filter(pk=item.room_id).update(description=item.description)
                    item.reviewed = True
                    item.approved = True
                    item.save(update_fields=('reviewed','approved'))

    @admin.action(description='Reject selected descriptions', permissions=['change'])
    def reject_selected(self, request, queryset):
        queryset.filter(reviewed=False).update(reviewed=True, approved=False)
