
"""Bounded retries and in-flight request sharing for read-only API calls."""

import threading
import time
from concurrent.futures import Future
from email.utils import parsedate_to_datetime
import requests


_lock = threading.Lock()
_flights = {}
_cooldown = {}

_gates = {
    'balldontlie': threading.Lock(),
    'nba': threading.Lock()
}

NBA_TIMEOUT = 5
NBA_FAILURE_COOLDOWN = 60


def _retry_after(response, default):
    value = response.headers.get('Retry-After') if response is not None else None

    if value:
        try:
            return max(0, float(value))
        except ValueError:
            try:
                return max(
                    0,
                    parsedate_to_datetime(value).timestamp() - time.time()
                )
            except (ValueError, TypeError, OverflowError):
                pass

    return default


def _run(provider, operation):
    with _gates[provider]:

        max_attempts = 1 if provider == 'nba' else 2

        for attempt in range(max_attempts):

            remaining = _cooldown.get(provider, 0) - time.monotonic()

            if remaining > 3:
                raise requests.HTTPError(
                    f'{provider} temporary cooldown active'
                )

            if remaining > 0:
                time.sleep(remaining)

            try:
                return operation()

            except requests.RequestException as exc:

                response = exc.response
                status = response.status_code if response is not None else None

                connection_failure = isinstance(
                    exc,
                    (requests.Timeout, requests.ConnectionError)
                )

                retryable = (
                    status in (429, 500, 502, 503, 504)
                    or connection_failure
                )

                if not retryable:
                    raise

                delay = _retry_after(response, 2 ** attempt)

                if status == 429:
                    delay = _retry_after(response, 60)
                    _cooldown[provider] = time.monotonic() + delay

                elif provider == 'nba' and connection_failure:
                    _cooldown[provider] = (
                        time.monotonic() + NBA_FAILURE_COOLDOWN
                    )

                    print(
                        'NBA API UNAVAILABLE:',
                        'cooldown for',
                        NBA_FAILURE_COOLDOWN,
                        'seconds',
                        flush=True
                    )

                print(
                    'API TEMPORARY FAILURE:',
                    provider,
                    status,
                    'wait:',
                    delay,
                    flush=True
                )

                if attempt == max_attempts - 1 or delay > 3:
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
        print('API SHARED REQUEST:', provider, flush=True)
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

    key = requests.Request(
        'GET',
        url,
        params=kwargs.get('params')
    ).prepare().url

    def operation():
        response = requests.get(url, **kwargs)
        response.raise_for_status()
        return response

    return _shared('balldontlie', key, operation)


def nba_request(endpoint, **kwargs):

    kwargs['timeout'] = NBA_TIMEOUT

    key = (
        endpoint.__name__,
        tuple(sorted(kwargs.items()))
    )

    return _shared(
        'nba',
        key,
        lambda: endpoint(**kwargs)
    )
