"""Bound provider fetches. A per-host pacer replaces the extra sleep after every source."""

from __future__ import annotations

import os
import threading
import time
import urllib.parse
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import TypeVar

T = TypeVar("T")
R = TypeVar("R")


def fetch_concurrency(env: dict[str, str] | None = None) -> int:
    raw = (env if env is not None else os.environ).get("GROW_TRACK_FETCH_CONCURRENCY", "4")
    try:
        value = int(str(raw).strip() or "4")
    except ValueError:
        value = 4
    return min(6, max(1, value))


def source_host(source: dict) -> str:
    provider = str(source.get("provider") or "unknown")
    try:
        from ingest.providers import list_url

        host = urllib.parse.urlparse(list_url(source)).hostname
        return host or provider
    except (KeyError, TypeError, ValueError):
        return provider


def checkpoint_done(saved: dict, resume_id: str | None) -> set[str]:
    """Skip sources only when the caller passes the same run id. A missing id skips nothing."""
    if not resume_id or saved.get("run_id") != resume_id:
        return set()
    return {str(item) for item in saved.get("done") or []}


class HostPacer:
    """Spaces request starts on one host. In-flight requests on other hosts still overlap."""

    def __init__(self, interval_s: float, sleep: Callable[[float], None] | None = None, clock: Callable[[], float] | None = None) -> None:
        self.interval = max(0.0, float(interval_s))
        self._sleep = sleep or time.sleep
        self._lock = threading.Lock()
        self._clock = clock or time.monotonic
        self._next = 0.0

    def wait(self) -> None:
        with self._lock:
            now = self._clock()
            delay = self._next - now
            if delay < 0:
                delay = 0.0
            self._next = (now if self._next < now else self._next) + self.interval
        if delay > 0:
            self._sleep(delay)


def run_bounded(items: Iterable[T], worker: Callable[[T], R], concurrency: int) -> list[R]:
    work = list(items)
    limit = min(6, max(1, concurrency), max(1, len(work)))
    if len(work) <= 1 or limit == 1:
        return [worker(item) for item in work]
    results: list[R] = [None] * len(work)  # type: ignore[list-item]
    with ThreadPoolExecutor(max_workers=limit) as pool:
        futures = {pool.submit(worker, item): index for index, item in enumerate(work)}
        for future in as_completed(futures):
            results[futures[future]] = future.result()
    return results


def run_guarded(
    items: Iterable[T],
    worker: Callable[[T], R],
    concurrency: int,
    allow_start: Callable[[], bool],
) -> list[R | None]:
    """Run workers until allow_start is false. In-flight work finishes. Later items stay None."""
    work = list(items)
    results: list[R | None] = [None] * len(work)
    if not work or not allow_start():
        return results
    limit = min(6, max(1, concurrency), len(work))
    next_index = 0
    lock = threading.Lock()

    def pull() -> int | None:
        nonlocal next_index
        with lock:
            if next_index >= len(work) or not allow_start():
                return None
            index = next_index
            next_index += 1
            return index

    def thread_main() -> None:
        while True:
            index = pull()
            if index is None:
                return
            results[index] = worker(work[index])

    if limit == 1:
        thread_main()
        return results
    threads = [threading.Thread(target=thread_main) for _ in range(limit)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    return results
