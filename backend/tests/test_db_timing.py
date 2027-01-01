import contextvars
from concurrent.futures import ThreadPoolExecutor

import httpx

from app.core import db_timing
from app.core.http_retry import RetryOnceTransport


def test_calls_from_a_worker_thread_count_for_the_request():
    transport = RetryOnceTransport(httpx.MockTransport(lambda request: httpx.Response(200)))
    use = db_timing.start_request()

    with ThreadPoolExecutor(1) as pool:
        context = contextvars.copy_context()
        pool.submit(context.run, transport.handle_request, httpx.Request("GET", "http://db/x")).result()

    assert use.calls == 1
    assert use.seconds >= 0
