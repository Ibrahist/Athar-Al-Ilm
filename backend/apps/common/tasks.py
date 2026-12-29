"""Celery tasks for cross-cutting concerns. Auto-discovered via
app.autodiscover_tasks() (see backend/celery_app.py)."""
import logging

import requests
from celery import shared_task
from django.conf import settings

logger = logging.getLogger(__name__)

_MAX_RETRIES = 3
_RETRY_BASE_SECONDS = 60


@shared_task(bind=True, ignore_result=True, max_retries=_MAX_RETRIES)
def dispatch_frontend_rebuild(self):
    """Fire a GitHub Actions workflow_dispatch for deploy.yml, rebuilding the
    prerendered frontend against current content. Scheduled (debounced) from
    config.rebuild.schedule_rebuild() whenever published content changes.

    Transient failures (network errors, 429, 5xx) are retried a bounded number
    of times. Logs carry the HTTP status or exception class only, never the
    token or the request headers."""
    token = settings.GITHUB_DEPLOY_TOKEN
    repo = settings.GITHUB_REPO
    if not token or not repo:
        return
    try:
        response = requests.post(
            f'https://api.github.com/repos/{repo}/actions/workflows/deploy.yml/dispatches',
            headers={
                'Authorization': f'Bearer {token}',
                'Accept': 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
            },
            json={'ref': 'main'},
            timeout=10,
        )
    except requests.RequestException as exc:
        _retry_or_give_up(self, f'request error: {type(exc).__name__}')
        return

    if response.status_code == 204:
        return
    reason = f'HTTP {response.status_code}'
    if response.status_code == 429 or response.status_code >= 500:
        _retry_or_give_up(self, reason)
        return
    logger.error('frontend rebuild dispatch rejected: %s (not retrying)', reason)


def _retry_or_give_up(task, reason):
    attempt = task.request.retries + 1
    if task.request.retries < _MAX_RETRIES:
        logger.warning('frontend rebuild dispatch failed (%s), retry %s of %s', reason, attempt, _MAX_RETRIES)
        raise task.retry(countdown=_RETRY_BASE_SECONDS * (2 ** task.request.retries))
    logger.error('frontend rebuild dispatch gave up after %s attempts (%s)', attempt, reason)
