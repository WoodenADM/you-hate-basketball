
import threading

from concurrent.futures import ThreadPoolExecutor


# Limit simultaneous background API jobs.

_executor = ThreadPoolExecutor(max_workers=2)

_task_lock = threading.Lock()

_tasks = {}

MAX_TASKS = 32


def submit_background_task(
    task_key,
    function,
    *args,
    **kwargs
):

    with _task_lock:

        existing_task = _tasks.get(task_key)

        # Prevent duplicate active requests.

        if existing_task is not None:

            if not existing_task.done():

                print(
                    "BACKGROUND TASK ALREADY RUNNING:",
                    task_key
                )

                return existing_task

        # Remove completed tasks when necessary.

        if len(_tasks) >= MAX_TASKS:

            for key in list(_tasks):

                if _tasks[key].done():

                    del _tasks[key]

        if len(_tasks) >= MAX_TASKS:

            raise RuntimeError(
                "Background task queue is full"
            )

        print(
            "BACKGROUND TASK SUBMITTED:",
            task_key
        )

        future = _executor.submit(
            function,
            *args,
            **kwargs
        )

        _tasks[task_key] = future

        return future


def get_background_task_status(task_key):

    with _task_lock:

        future = _tasks.get(task_key)

    if future is None:

        return {
            "status": "not_found"
        }

    if future.cancelled():

        return {
            "status": "cancelled"
        }

    if not future.done():

        return {
            "status": (
                "running"
                if future.running()
                else "queued"
            )
        }

    try:

        future.result()

        return {
            "status": "complete"
        }

    except Exception:

        return {
            "status": "error",
            "error": "Statistics retrieval failed"
        }
