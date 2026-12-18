"""Thread-safe Server-Sent Events (SSE) real-time broker and database change watcher."""
from collections import deque
from datetime import datetime, timezone, timedelta
import json
import logging
import queue
import threading
import time

from database import DATABASE_URL, get_db_connection

logger = logging.getLogger(__name__)

BANGKOK_TZ = timezone(timedelta(hours=7))


def _iso_now():
    return datetime.now(BANGKOK_TZ).isoformat(timespec="seconds")


class RealtimeBroker:
    """In-memory pub/sub broker for Server-Sent Events (SSE) with optional DB watcher."""

    def __init__(self, history_size=50, db_poll_interval=8.0):
        self._lock = threading.Lock()
        self._subscribers = set()
        self._on_publish_hooks = []
        self._event_id = 0
        self._history = deque(maxlen=history_size)
        self._last_event = None
        self._db_poll_interval = db_poll_interval
        self._last_db_signature = None
        self._watcher_started = False
        self._watcher_thread = None

    def register_hook(self, fn):
        with self._lock:
            self._on_publish_hooks.append(fn)

    def _compute_db_signature(self):
        """Lightweight aggregate signature across core tables to catch direct DB/CLI changes."""
        try:
            with get_db_connection(DATABASE_URL) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT
                            (SELECT COUNT(*) FROM publications) AS pub_cnt,
                            (SELECT COALESCE(MAX(EXTRACT(EPOCH FROM updated_at))::BIGINT, 0) FROM publications) AS pub_upd,
                            (SELECT COUNT(*) FROM research_projects) AS proj_cnt,
                            (SELECT COALESCE(MAX(EXTRACT(EPOCH FROM updated_at))::BIGINT, 0) FROM research_projects) AS proj_upd,
                            (SELECT COUNT(*) FROM project_extensions) AS ext_cnt,
                            (SELECT COUNT(*) FROM researchers) AS res_cnt,
                            (SELECT COUNT(*) FROM departments) AS dept_cnt,
                            (SELECT COUNT(*) FROM import_batches) AS batch_cnt,
                            (SELECT COALESCE(MAX(EXTRACT(EPOCH FROM updated_at))::BIGINT, 0) FROM kpi_targets) AS kpi_upd;
                        """
                    )
                    row = cur.fetchone()
                    if not row:
                        return None
                    return (
                        int(row["pub_cnt"] or 0),
                        int(row["pub_upd"] or 0),
                        int(row["proj_cnt"] or 0),
                        int(row["proj_upd"] or 0),
                        int(row["ext_cnt"] or 0),
                        int(row["res_cnt"] or 0),
                        int(row["dept_cnt"] or 0),
                        int(row["batch_cnt"] or 0),
                        int(row["kpi_upd"] or 0),
                    )
        except Exception as exc:
            logger.debug(f"Realtime DB signature check skipped: {exc}")
            return None

    def _ensure_watcher(self):
        with self._lock:
            if self._watcher_started:
                return
            self._watcher_started = True
        self._watcher_thread = threading.Thread(
            target=self._watch_db_loop,
            name="realtime-db-watcher",
            daemon=True,
        )
        self._watcher_thread.start()

    def _watch_db_loop(self):
        while True:
            time.sleep(self._db_poll_interval)
            with self._lock:
                has_clients = len(self._subscribers) > 0
            if not has_clients:
                continue

            current_sig = self._compute_db_signature()
            if current_sig is None:
                continue

            changed_entities = []
            with self._lock:
                prev_sig = self._last_db_signature
                self._last_db_signature = current_sig

            if prev_sig is not None and current_sig != prev_sig:
                if current_sig[0] != prev_sig[0] or current_sig[1] != prev_sig[1]:
                    changed_entities.append("publications")
                if (
                    current_sig[2] != prev_sig[2]
                    or current_sig[3] != prev_sig[3]
                    or current_sig[4] != prev_sig[4]
                ):
                    changed_entities.append("projects")
                if current_sig[5] != prev_sig[5] or current_sig[6] != prev_sig[6]:
                    changed_entities.append("researchers")
                if current_sig[7] != prev_sig[7]:
                    changed_entities.append("import")
                if current_sig[8] != prev_sig[8]:
                    changed_entities.append("kpi")

                entity = changed_entities[0] if len(changed_entities) == 1 else "database"
                self.publish(
                    entity=entity,
                    action="external_sync",
                    summary="ตรวจพบการอัปเดตข้อมูลในฐานข้อมูลโดยตรง ระบบซิงก์ข้อมูลล่าสุดอัตโนมัติ",
                    meta={"entities": changed_entities or ["database"]},
                    refresh_signature=False,
                )

    def subscribe(self, last_event_id=None):
        """Register a new SSE subscriber queue and return (client_queue, missed_events)."""
        self._ensure_watcher()
        q = queue.Queue(maxsize=100)
        missed = []
        with self._lock:
            if self._last_db_signature is None:
                # Seed baseline signature lazily on first subscriber
                pass
            self._subscribers.add(q)
            if last_event_id is not None:
                for ev in self._history:
                    if ev["id"] > last_event_id:
                        missed.append(ev)

        if self._last_db_signature is None:
            sig = self._compute_db_signature()
            if sig is not None:
                with self._lock:
                    if self._last_db_signature is None:
                        self._last_db_signature = sig
        return q, missed

    def unsubscribe(self, q):
        with self._lock:
            self._subscribers.discard(q)

    def publish(self, entity, action, summary="", record_id=None, meta=None, refresh_signature=True):
        """Publish a real-time change event to all connected SSE subscribers."""
        if refresh_signature:
            sig = self._compute_db_signature()
            if sig is not None:
                with self._lock:
                    self._last_db_signature = sig

        with self._lock:
            self._event_id += 1
            event = {
                "id": self._event_id,
                "entity": entity,
                "action": action,
                "record_id": record_id,
                "summary": summary or f"อัปเดตข้อมูล {entity}",
                "timestamp": _iso_now(),
                "meta": meta or {},
            }
            self._history.append(event)
            self._last_event = event
            subscribers = list(self._subscribers)
            hooks = list(self._on_publish_hooks)

        for hook in hooks:
            try:
                hook(event)
            except Exception:
                pass

        for q in subscribers:
            try:
                q.put_nowait(event)
            except queue.Full:
                try:
                    q.get_nowait()
                    q.put_nowait(event)
                except Exception:
                    pass
        return event

    def get_status(self):
        with self._lock:
            return {
                "enabled": True,
                "transport": "sse",
                "subscribers": len(self._subscribers),
                "last_event_id": self._event_id,
                "last_event": self._last_event,
                "server_time": _iso_now(),
            }

    @staticmethod
    def format_sse(event_name, payload, event_id=None):
        lines = []
        if event_id is not None:
            lines.append(f"id: {event_id}")
        if event_name:
            lines.append(f"event: {event_name}")
        data_str = json.dumps(payload, ensure_ascii=False, default=str)
        lines.append(f"data: {data_str}")
        return "\n".join(lines) + "\n\n"


realtime_broker = RealtimeBroker()
