"""Keep database/session outages distinct from anonymous or invalid sessions."""
import logging
from django.db import DatabaseError
from rest_framework.response import Response
from rest_framework.views import exception_handler


def api_exception_handler(exc, context):
    if isinstance(exc, DatabaseError):
        logging.getLogger('core').warning('database_unavailable')
        return Response({'detail': 'The campus service is temporarily unavailable.'},
                        status=503, headers={'Cache-Control': 'no-store'})
    return exception_handler(exc, context)
