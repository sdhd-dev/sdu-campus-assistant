from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion

class Migration(migrations.Migration):
    dependencies = [('campus', '0012_campusphoto_block'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [migrations.CreateModel(name='RoomDescriptionSuggestion', fields=[
        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
        ('description', models.TextField()),
        ('approved', models.BooleanField(default=False)),
        ('reviewed', models.BooleanField(default=False)),
        ('created_at', models.DateTimeField(auto_now_add=True)),
        ('room', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='description_suggestions', to='campus.room')),
        ('submitted_by', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='room_description_suggestions', to=settings.AUTH_USER_MODEL)),
    ], options={'ordering': ['-created_at']})]
