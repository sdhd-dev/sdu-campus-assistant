from django.db import migrations, models

class Migration(migrations.Migration):
    dependencies = [('campus','0011_campusphoto')]
    operations = [
        migrations.AddField(model_name='campusphoto',name='block_code',field=models.CharField(blank=True,default='',max_length=1,help_text='Block A–I for context-block photos')),
        migrations.RemoveConstraint(model_name='campusphoto',name='campus_photo_one_target'),
        migrations.AddConstraint(model_name='campusphoto',constraint=models.CheckConstraint(
            condition=(models.Q(room__isnull=False,place__isnull=True,block_code='') |
                       models.Q(room__isnull=True,place__isnull=False,block_code='') |
                       models.Q(room__isnull=True,place__isnull=True,block_code__in=list('ABCDEFGHI'))),
            name='campus_photo_one_target')),
    ]
