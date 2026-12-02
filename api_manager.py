import threading
import time
from collections import deque
from concurrent.futures import Future
from email.utils import parsedate_to_datetime

import requests


_lock = threading.Lock()
_flights = {}
_cooldown = {}

_gates = {
    "balldontlie": threading.Lock(),
    "nba": threading.Lock()
}

NBA_TIMEOUT = 5
NBA_FAILURE_COOLDOWN = 60

BDL_REQUEST_LIMIT = 5
BDL_REQUEST_WINDOW = 60.5

_bdl_requests = deque()


def _wait_for_bdl_request():

    while True:

        now = time.monotonic()

        while (
            _bdl_requests
            and now - _bdl_requests[0] >= BDL_REQUEST_WINDOW
        ):
            _bdl_requests.popleft()

        if len(_bdl_requests) < BDL_REQUEST_LIMIT:

            _bdl_requests.append(now)
            return

        delay = (
            BDL_REQUEST_WINDOW
            - (now - _bdl_requests[0])
        )

        print(
            "API RATE LIMIT: waiting",
            round(delay, 1),
            "seconds",
            flush=True
        )

        time.sleep(max(delay, 0.01))


def _retry_after(response, default):

    value = (
        response.headers.get("Retry-After")
        if response is not None
        else None
    )

    if value:

        try:
            return max(0, float(value))

        except ValueError:

            try:
                return max(
                    0,
                    parsedate_to_datetime(value).timestamp()
                    - time.time()
                )

            except (ValueError, TypeError, OverflowError):
                pass

    return default


def _run(provider, operation):

    with _gates[provider]:

        max_attempts = 1 if provider == "nba" else 2

        for attempt in range(max_attempts):

            remaining = (
                _cooldown.get(provider, 0)
                - time.monotonic()
            )

            if remaining > 0:

                if provider == "nba":
                    raise requests.HTTPError(
                        "NBA API temporarily unavailable"
                    )

                if remaining > 65:
                    raise requests.HTTPError(
                        "BALLDONTLIE temporarily unavailable"
                    )

                time.sleep(remaining)

            if provider == "balldontlie":
                _wait_for_bdl_request()

            try:
                return operation()

            except requests.RequestException as exc:

                response = exc.response

                status = (
                    response.status_code
                    if response is not None
                    else None
                )

                connection_failure = isinstance(
                    exc,
                    (
                        requests.Timeout,
                        requests.ConnectionError
                    )
                )

                retryable = (
                    status in (429, 500, 502, 503, 504)
                    or connection_failure
                )

                if not retryable:
                    raise

                delay = _retry_after(
                    response,
                    2 ** attempt
                )

                if status == 429:

                    delay = _retry_after(response, 60)

                    _cooldown[provider] = (
                        time.monotonic() + delay
                    )

                elif provider == "nba" and connection_failure:

                    _cooldown[provider] = (
                        time.monotonic()
                        + NBA_FAILURE_COOLDOWN
                    )

                print(
                    "API TEMPORARY FAILURE:",
                    provider,
                    status,
                    "wait:",
                    delay,
                    flush=True
                )

                if attempt == max_attempts - 1:
                    raise

                if delay > 65:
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
        "GET",
        url,
        params=kwargs.get("params")
    ).prepare().url

    def operation():

        response = requests.get(url, **kwargs)

        response.raise_for_status()

        return response

    return _shared(
        "balldontlie",
        key,
        operation
    )


def nba_request(endpoint, **kwargs):

    kwargs["timeout"] = NBA_TIMEOUT

    key = (
        endpoint.__name__,
        tuple(sorted(kwargs.items()))
    )

    return _shared(
        "nba",
        key,
        lambda: endpoint(**kwargs)
    )