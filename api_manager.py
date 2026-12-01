"""Bounded retries and in-flight request sharing for read-only API calls."""
import threading
import time
from concurrent.futures import Future
from email.utils import parsedate_to_datetime
import requests

_lock = threading.Lock()
_flights = {}
_cooldown = {}
_gates = {'balldontlie': threading.Lock(), 'nba': threading.Lock()}


def _retry_after(response, default):
    value = response.headers.get('Retry-After') if response is not None else None
    if value:
        try:
            return max(0, float(value))
        except ValueError:
            try:
                return max(0, parsedate_to_datetime(value).timestamp() - time.time())
            except (ValueError, TypeError, OverflowError):
                pass
    return default


def _run(provider, operation):
    with _gates[provider]:
        for attempt in range(2):
            remaining = _cooldown.get(provider, 0) - time.monotonic()
            if remaining > 3:
                raise requests.HTTPError(f'{provider} rate-limit cooldown active')
            if remaining > 0:
                time.sleep(remaining)
            try:
                return operation()
            except requests.RequestException as exc:
                response = exc.response
                status = response.status_code if response is not None else None
                retryable = status in (429, 500, 502, 503, 504) or isinstance(exc, (requests.Timeout, requests.ConnectionError))
                if not retryable:
                    raise
                delay = _retry_after(response, 2 ** attempt)
                if status == 429:
                    # Unknown provider quota: conservative cooldown if no header.
                    delay = _retry_after(response, 60)
                    _cooldown[provider] = time.monotonic() + delay
                print('API TEMPORARY FAILURE:', provider, status, 'wait:', delay)
                if attempt == 1 or delay > 3:
                    raise
                time.sleep(delay)


def _shared(provider, key, operation):
    key = (provider, key)
    with _lock:
        future = _flights.get(key)
        owner = future is None
        if owner:
            future = Future()
            _flights[key] = future
    if not owner:
        print('API SHARED REQUEST:', provider)
        return future.result()
    try:
        result = _run(provider, operation)
        future.set_result(result)
        return result
    except BaseException as exc:
        future.set_exception(exc)
        raise
    finally:
        with _lock:
            _flights.pop(key, None)


def balldontlie_get(url, **kwargs):
    key = requests.Request('GET', url, params=kwargs.get('params')).prepare().url
    def operation():
        response = requests.get(url, **kwargs)
        response.raise_for_status()
        return response
    return _shared('balldontlie', key, operation)


def nba_request(endpoint, **kwargs):
    key = (endpoint.__name__, tuple(sorted(kwargs.items())))
    return _shared('nba', key, lambda: endpoint(**kwargs))
