from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion

class Migration(migrations.Migration):
    dependencies = [('campus', '0010_service_published_emails'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [migrations.CreateModel(name='CampusPhoto', fields=[
        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
        ('image', models.ImageField(upload_to='campus/photos/%Y/%m/')),
        ('caption', models.CharField(blank=True, max_length=160)),
        ('approved', models.BooleanField(db_index=True, default=False)),
        ('created_at', models.DateTimeField(auto_now_add=True)),
        ('room', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='submitted_photos', to='campus.room')),
        ('place', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='submitted_photos', to='campus.campusplace')),
        ('submitted_by', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
    ], options={'ordering': ['-created_at']}),
    migrations.AddConstraint(model_name='campusphoto', constraint=models.CheckConstraint(condition=(models.Q(room__isnull=False, place__isnull=True) | models.Q(room__isnull=True, place__isnull=False)), name='campus_photo_one_target'))]
