from pathlib import PurePosixPath
from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible

@deconstructible
class DatabasePhotoStorage(Storage):
    """Private small photographs, served only through the authenticated photo endpoint."""
    def _model(self):
        from .models import StoredPhotoFile
        return StoredPhotoFile
    def _name(self,name):
        path=PurePosixPath(name)
        if path.is_absolute() or '..' in path.parts or not name.startswith('campus/photos/'):
            raise ValueError('Invalid private photo path.')
        return name
    def _open(self,name,mode='rb'):
        if mode not in {'r','rb'}: raise ValueError('Read-only photo stream.')
        try: item=self._model().objects.get(pk=self._name(name))
        except self._model().DoesNotExist: raise FileNotFoundError(name) from None
        return ContentFile(bytes(item.content),name=name)
    def _save(self,name,content):
        name=self._name(name)
        data=b''.join(content.chunks())
        if not data or len(data)>8*1024*1024: raise ValueError('Invalid stored photo size.')
        self._model().objects.create(name=name,content=data,size=len(data))
        return name
    def exists(self,name): return self._model().objects.filter(pk=self._name(name)).exists()
    def size(self,name):
        try: return self._model().objects.only('size').get(pk=self._name(name)).size
        except self._model().DoesNotExist: raise FileNotFoundError(name) from None
    def delete(self,name): self._model().objects.filter(pk=self._name(name)).delete()
    def url(self,name): raise ValueError('Private photos require the authenticated photo endpoint.')
