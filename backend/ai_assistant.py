"""AI Assistant in Business Intelligence v3 — Smart Grounded RAG, Semantic Search, Voice & Gemini Function Calling.

Key Capabilities:
  - Direct, concise executive answers (no filler overview when data doesn't exist).
  - Honest out-of-scope & no-match handling ("เรื่องไหนไม่มีข้อมูลก็ตอบตรงๆ ว่าไม่มี").
  - Multi-entity extraction: 2+ departments comparison (grouped_bar), 2+ years comparison,
    yearly trends (line), researcher profile, cross-language semantic topic search.
  - Multi-turn conversation memory via structured `context` echoed back by the UI.
  - Structured Executive Report cards (`metrics` + `chart` + `table` + `alerts`).
  - Dedicated natural `speech_text` (1-3 crisp spoken sentences in Thai or English).
  - Real multi-step Gemini Function Calling agent over read-only DB tools when GEMINI_API_KEY
    is configured (max 3 tool rounds, graceful fallback to local RAG on 429/error).
  - PostgreSQL `ai_chat_logs` persistence + `/api/ai/history` endpoint.
  - Lightweight per-IP sliding-window rate limiter on `/api/ai/chat` and `/api/ai/speak`.
"""

from __future__ import annotations

from collections import deque
import json
import logging
import os
import re
import threading
import time
from typing import Any, Callable
from urllib.parse import quote

from flask import Blueprint, Response, current_app, jsonify, request

from ai_semantic import (
    get_semantic_status,
    semantic_search,
    sync_embeddings_batch,
)
from ai_voice import (
    clean_speech_text as _voice_clean_speech_text,
    get_voice_status,
    synthesize_speech,
    transcribe_audio,
)
from database import DATABASE_URL, get_db_connection

logger = logging.getLogger(__name__)

ai_bp = Blueprint("ai_assistant", __name__, url_prefix="/api/ai")

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
MAX_GEMINI_TOOL_ROUNDS = 3
CHAT_RATE_LIMIT = max(1, int(os.getenv("AI_CHAT_RATE_LIMIT") or "30"))
SPEAK_RATE_LIMIT = max(1, int(os.getenv("AI_SPEAK_RATE_LIMIT") or "40"))
RATE_LIMIT_WINDOW_SEC = 60.0

_rate_limit_lock = threading.Lock()
_rate_limit_buckets: dict[str, deque[float]] = {}
_chat_logs_lock = threading.Lock()
_chat_logs_table_ready = False

# Department alias matcher (order matters: check longer/specific Thai keywords first)
DEPT_ALIASES: list[tuple[list[str], str]] = [
    (["วิทยาการคอมพิวเตอร์", "คอมพิวเตอร์", "วิทย์คอม", "คอมฯ", "computer science", " cs ", "(cs)", " cs,"], "CS"),
    (["คณิตศาสตร์", "mathematics", "math", " ma ", "(ma)", " ma,"], "MA"),
    (["เคมีอุตสาหกรรม", "industrial chemistry", "เคมี", "chemistry", " ic ", "(ic)", " ic,"], "IC"),
    (["เทคโนโลยีชีวภาพ", "ชีวภาพ", "biotechnology", "biotech", " bt ", "(bt)", " bt,"], "BT"),
    (["เครื่องมือวัด", "อิเล็กทรอนิกส์", "instrumentation", "electronics", " imi ", "(imi)", " imi,"], "IMI"),
    (["สถิติประยุกต์", "applied statistics", "สถิติ", "statistics", "stat", " as ", "(as)", " as,"], "AS"),
    (["อุตสาหกรรมเกษตร", "เกษตร", "อาหาร", "agro", "food", "environment", " afet ", "(afet)", " afet,"], "AFET"),
    (["สำนักงานคณบดี", "dean office", "เจ้าหน้าที่สำนักงาน", " do ", "(do)"], "DO"),
]

OUT_OF_SCOPE_KEYWORDS = [
    "อากาศ", "ฝนตก", "ฝนจะตก", "พยากรณ์", "weather", "temperature",
    "ราคาทอง", "หุ้น", "bitcoin", "crypto", "forex", "stock",
    "สูตรอาหาร", "ทำกับข้าว", "กินอะไรดี", "recipe",
    "ผลบอล", "ฟุตบอล", "แทงบอล", "หวย", "ลอตเตอรี่", "football", "lottery",
    "ดูดวง", "horoscope", "ราศี", "แต่งกลอน", "เล่านิทาน", "joke", "มุกตลก",
    "เงินเดือน", "salary", "เกรดนักศึกษา", "gpa", "ลงทะเบียนเรียน",
]

DOMAIN_SIGNAL_KEYWORDS = [
    "วิจัย", "ทุน", "งบ", "โครงการ", "บทความ", "ตีพิมพ์", "วารสาร", "ประชุมวิชาการ",
    "proceeding", "article", "publication", "journal", "scopus", "kpi", "ตัวชี้วัด",
    "เป้าหมาย", "แผน", "อาจารย์", "นักวิจัย", "บุคลากร", "ภาควิชา", "สาขา", "หน่วยงาน",
    "คณะ", "q1", "q2", "q3", "q4", "quartile", "percentile", "sdg", "doi",
    "สำนักพิมพ์", "publisher", "ขยายเวลา", "เลยกำหนด", "ปิดทุน", "ปิดโครงการ", "หน่วยวิจัย",
    "รายงาน", "กราฟ", "สรุป", "ภาพรวม", "เปรียบเทียบ", "เทียบ", "แนวโน้ม", "ปี",
    "research", "grant", "budget", "project", "paper", "faculty", "department",
    "researcher", "overdue", "extended", "deadline", "trend", "compare", "report",
    "chart", "summary", "overview", "unit", "industry", "international", "ff", "new",
    "know", "basic", "phd", "postdoc", "มจพ", "kmutnb",
]

THAI_PREFIX_RE = re.compile(r"^(?:รศ\.ดร\.|ผศ\.ดร\.|ศ\.ดร\.|อ\.ดร\.|ดร\.|รศ\.|ผศ\.|ศ\.|อาจารย์|อ\.|คุณ|นาย|นางสาว|นาง)\s*")

GENERIC_STOPWORDS = {
    "ขอ", "ช่วย", "หน่อย", "ครับ", "ค่ะ", "นะคะ", "นะ", "ได้ไหม", "ไหม", "มั้ย", "บ้าง",
    "มี", "กี่", "อะไร", "ไหน", "ใคร", "อย่างไร", "ยังไง", "เท่าไหร่", "เท่าไร", "มากสุด",
    "มากที่สุด", "เยอะสุด", "สูงสุด", "น้อยสุด", "อันดับ", "สรุป", "ข้อมูล", "ดู", "ขอดู",
    "แสดง", "บอก", "ถาม", "เรื่อง", "เกี่ยวกับ", "ด้าน", "ของ", "ใน", "กับ", "และ", "หรือ",
    "ให้", "เป็น", "คือ", "จาก", "ที่", "แล้ว", "ก็", "ด้วย", "ล่ะ", "รายงาน", "กราฟ",
    "บทความ", "งานวิจัย", "ผลงาน", "ตีพิมพ์", "โครงการ", "ทุน", "ทุนวิจัย", "ค้นหา", "หา",
    "please", "show", "me", "the", "a", "an", "of", "in", "for", "about", "what", "which",
    "who", "how", "many", "list", "find", "search", "papers", "publications", "projects",
    "grants", "research", "with", "from", "on", "is", "are", "was", "were", "by", "to",
    "give", "summary", "report", "chart", "graph", "compare", "vs", "and", "or",
}


# ============================================================================
# CONFIG HELPERS (Never leak secrets)
# ============================================================================

def _gemini_key() -> str:
    return (os.getenv("GEMINI_API_KEY") or "").strip()


def _gemini_model() -> str:
    return (os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL


# ============================================================================
# TEXT / LANGUAGE / ENTITY HELPERS
# ============================================================================

def _detect_reply_lang(message: str, ui_lang: str) -> str:
    has_thai = bool(re.search(r"[ก-๛]", message or ""))
    has_latin_words = len(re.findall(r"[A-Za-z]{2,}", message or "")) >= 2
    if ui_lang == "en" and not has_thai:
        return "en"
    if has_latin_words and not has_thai:
        return "en"
    return "th"


def _clean_dept_label(name: str | None) -> str:
    if not name:
        return "ไม่ระบุหน่วยงาน"
    s = str(name).strip().replace("ภาควิชา", "").strip()
    s = re.sub(r"\s*\([A-Z]+\)\s*$", "", s).strip()
    return s or name


def _format_thb(amount: float | int | None, lang: str = "th") -> str:
    val = float(amount or 0)
    if lang == "en":
        if val >= 1_000_000:
            return f"{val / 1_000_000:,.2f}M THB"
        return f"{val:,.0f} THB"
    if val >= 1_000_000:
        return f"{val / 1_000_000:,.2f} ล้านบาท"
    return f"{val:,.0f} บาท"


def _clean_speech_text(text: str, max_len: int = 500) -> str:
    return _voice_clean_speech_text(text, max_len=max_len)


def _extract_years(message: str) -> list[str]:
    """Extract all Buddhist/CE years mentioned in order (deduplicated)."""
    low = (message or "").lower()
    if any(k in low for k in ["ทั้งหมด", "สะสม", "ทุกปี", "รวมทุกปี", "all years", "overall"]):
        return ["ALL"]

    years: list[str] = []
    for m in re.finditer(r"(25[5-7]\d)", message or ""):
        y = m.group(1)
        if y not in years:
            years.append(y)
    for m in re.finditer(r"(20[1-2]\d)", message or ""):
        y = str(int(m.group(1)) + 543)
        if y not in years:
            years.append(y)
    if not years:
        if any(k in low for k in ["ปีนี้", "ปัจจุบัน", "this year"]):
            years.append("2569")
        elif any(k in low for k in ["ปีก่อน", "ปีที่แล้ว", "last year"]):
            years.append("2568")
    return years


def _extract_departments(message: str, available_depts: list[str]) -> list[str]:
    """Extract 0, 1, or multiple official departments referenced in a question."""
    padded = f" {(message or '').lower()} "
    matched_codes: list[str] = []
    for keywords, code in DEPT_ALIASES:
        if any(k in padded for k in keywords) and code not in matched_codes:
            matched_codes.append(code)
    result: list[str] = []
    for code in matched_codes:
        for dept in available_depts:
            if f"({code})" in dept.upper() and dept not in result:
                result.append(dept)
    return result


THAI_FILLER_PHRASES = [
    "มีบทความที่เกี่ยวกับ", "มีงานวิจัยที่เกี่ยวกับ", "มีโครงการที่เกี่ยวกับ",
    "มีบทความเกี่ยวกับ", "มีงานวิจัยเกี่ยวกับ", "มีโครงการเกี่ยวกับ", "มีข้อมูลเกี่ยวกับ",
    "บทความเกี่ยวกับ", "งานวิจัยเกี่ยวกับ", "โครงการเกี่ยวกับ", "ผลงานเกี่ยวกับ",
    "มีผลงานตีพิมพ์อะไรบ้าง", "มีผลงานอะไรบ้าง", "มีทุนอะไรบ้าง", "มีโครงการอะไรบ้าง",
    "มีผลงานอะไร", "ผลงานอะไรบ้าง", "อะไรบ้าง", "บ้างไหมครับ", "บ้างไหมคะ", "บ้างไหม",
    "บ้างมั้ย", "ได้ไหมครับ", "ได้ไหม", "ได้มั้ย", "กี่เรื่อง", "กี่โครงการ",
    "ขอดูประวัติผลงานของ", "ขอดูประวัติของ", "ประวัติผลงานของ", "ขอดูข้อมูลของ",
    "ผลงานของ", "ข้อมูลของ", "ประวัติของ", "รายงานสรุป", "เกี่ยวกับ", "งานวิจัย",
    "บทความ", "ผลงาน", "ตีพิมพ์", "โครงการ", "ทุนวิจัย", "อาจารย์", "นักวิจัย",
    "รศ.ดร.", "ผศ.ดร.", "ศ.ดร.", "อ.ดร.", "ดร.", "ขอดู", "ค้นหา", "แสดง", "ช่วย",
    "หน่อย", "ครับ", "ค่ะ", "นะคะ", "เรื่อง", "ด้าน", "ไหม", "มั้ย", "หา",
]


def _extract_topic_terms(message: str) -> str:
    """Pull meaningful search phrase after stripping Thai/English conversational stopwords (handles spaceless Thai)."""
    s = (message or "").strip()
    s = re.sub(r"[?？!！\"'“”‘’()\[\]{}]", " ", s)
    s = re.sub(r"\b25[5-7]\d\b|\b20[1-2]\d\b", " ", s)
    # Strip known Thai filler phrases longest-first so spaceless Thai queries yield clean keywords/names
    for phrase in THAI_FILLER_PHRASES:
        if phrase in s:
            s = s.replace(phrase, " ")
    s = re.sub(r"^\s*มี\s*", " ", s)
    tokens = re.findall(r"[A-Za-z0-9ก-๛.-]+", s)
    kept = []
    for tok in tokens:
        low = tok.lower().strip(".-")
        if not low or len(low) < 2 or low in GENERIC_STOPWORDS:
            continue
        kept.append(tok.strip())
    return " ".join(kept[:5]).strip()


def _is_out_of_scope(message: str) -> bool:
    low = (message or "").lower()
    if any(k in low for k in DOMAIN_SIGNAL_KEYWORDS):
        return False
    return any(k in low for k in OUT_OF_SCOPE_KEYWORDS)


def _is_greeting_or_help(message: str) -> bool:
    low = re.sub(r"[!?.,\s]+", " ", (message or "").strip().lower())
    greetings = {"สวัสดี", "สวัสดีครับ", "สวัสดีค่ะ", "หวัดดี", "hi", "hello", "hey", "ช่วยอะไรได้บ้าง", "ทำอะไรได้บ้าง", "help"}
    if low in greetings:
        return True
    if any(k in low for k in ["ทำอะไรได้บ้าง", "ถามอะไรได้บ้าง", "what can you do", "how to use"]):
        return True
    return False


# ============================================================================
# RATE LIMITER & CHAT LOGGING HELPERS
# ============================================================================

def _client_ip() -> str:
    return (request.remote_addr or "unknown").strip() or "unknown"


def _check_rate_limit(scope: str, client_ip: str, limit: int, window_sec: float = RATE_LIMIT_WINDOW_SEC) -> tuple[bool, int]:
    """Sliding-window in-memory per-IP rate limiter. Returns (allowed, retry_after_sec)."""
    now = time.monotonic()
    cutoff = now - window_sec
    bucket_key = f"{scope}:{client_ip}"
    with _rate_limit_lock:
        if len(_rate_limit_buckets) > 2048:
            stale = [k for k, dq in _rate_limit_buckets.items() if not dq or dq[-1] <= cutoff]
            for k in stale:
                _rate_limit_buckets.pop(k, None)
        dq = _rate_limit_buckets.get(bucket_key)
        if dq is None:
            dq = deque()
            _rate_limit_buckets[bucket_key] = dq
        while dq and dq[0] <= cutoff:
            dq.popleft()
        if len(dq) >= limit:
            retry_after = max(1, int(window_sec - (now - dq[0])) + 1)
            return False, retry_after
        dq.append(now)
        return True, 0


def _reset_rate_limits() -> None:
    """Clear in-memory rate-limit state (primarily for automated tests)."""
    with _rate_limit_lock:
        _rate_limit_buckets.clear()


def _ensure_chat_logs_table() -> bool:
    """Create `ai_chat_logs` table idempotently (safe if called repeatedly)."""
    global _chat_logs_table_ready
    if _chat_logs_table_ready:
        return True
    with _chat_logs_lock:
        if _chat_logs_table_ready:
            return True
        try:
            with get_db_connection(DATABASE_URL) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        CREATE TABLE IF NOT EXISTS ai_chat_logs (
                            id SERIAL PRIMARY KEY,
                            session_id VARCHAR(64),
                            question TEXT,
                            answer TEXT,
                            intent VARCHAR(64),
                            mode VARCHAR(32),
                            filters_json JSONB,
                            latency_ms INT,
                            created_at TIMESTAMPTZ DEFAULT NOW()
                        );
                        """
                    )
                    cur.execute(
                        "CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_created_at ON ai_chat_logs (created_at DESC);"
                    )
                    cur.execute(
                        "CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_session_id ON ai_chat_logs (session_id);"
                    )
                conn.commit()
            _chat_logs_table_ready = True
            return True
        except Exception as e:
            logger.warning("Could not ensure ai_chat_logs table: %s", e)
            return False


def _log_chat_interaction(
    session_id: str | None,
    question: str,
    answer: str,
    intent: str | None,
    mode: str,
    filters_used: dict[str, Any] | None,
    latency_ms: int,
) -> None:
    """Persist chat Q&A to PostgreSQL non-fatally."""
    global _chat_logs_table_ready
    try:
        if not _ensure_chat_logs_table():
            return
        sid = (session_id or "").strip()[:64] or None
        clean_intent = (intent or "").strip()[:64] or None
        clean_mode = (mode or "local_rag").strip()[:32]
        filters_payload = json.dumps(filters_used or {}, ensure_ascii=False, default=str)
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO ai_chat_logs (session_id, question, answer, intent, mode, filters_json, latency_ms)
                    VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s);
                    """,
                    (sid, question, answer, clean_intent, clean_mode, filters_payload, max(0, int(latency_ms))),
                )
            conn.commit()
    except Exception as e:
        _chat_logs_table_ready = False
        logger.warning("Failed to log AI chat interaction: %s", e)


# ============================================================================
# READ-ONLY DATABASE & INTERNAL API TOOLS
# ============================================================================

def _internal_get(path: str) -> dict[str, Any] | list[Any] | None:
    try:
        with current_app.test_client() as client:
            resp = client.get(path)
            if resp.status_code == 200:
                return resp.get_json(silent=True)
    except Exception as e:
        logger.warning("Internal GET %s failed: %s", path, e)
    return None


def _get_analytics(year_be: str = "ALL", dept_name: str | None = None) -> dict[str, Any]:
    qs = f"year={quote(year_be or 'ALL')}"
    if dept_name and dept_name.upper() != "ALL":
        qs += f"&department={quote(dept_name)}"
    return (_internal_get(f"/api/dashboard/analytics?{qs}") or {})  # type: ignore[return-value]


def _query_top_researchers(year_be: str, dept_name: str | None, limit: int = 8) -> list[dict[str, Any]]:
    clauses = ["r.is_internal = TRUE"]
    params: list[Any] = []
    if year_be != "ALL":
        try:
            clauses.append("EXTRACT(YEAR FROM p.published_date) = %s")
            params.append(int(year_be) - 543)
        except ValueError:
            pass
    if dept_name:
        clauses.append("d.name = %s")
        params.append(dept_name)
    params.append(limit)
    sql = f"""
        SELECT
            r.id,
            TRIM(CONCAT(COALESCE(r.academic_position, ''), ' ', COALESCE(r.full_name_th, r.full_name_en, ''))) AS display_name,
            COALESCE(d.name, 'ไม่ระบุภาควิชา') AS department_name,
            COUNT(DISTINCT p.id) AS publication_count,
            COUNT(DISTINCT CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q1' THEN p.id END) AS q1_count
        FROM researchers r
        JOIN publication_authors pa ON pa.researcher_id = r.id
        JOIN publications p ON p.id = pa.publication_id
        LEFT JOIN departments d ON d.id = r.department_id
        WHERE {' AND '.join(clauses)}
        GROUP BY r.id, r.academic_position, r.full_name_th, r.full_name_en, d.name
        ORDER BY publication_count DESC, q1_count DESC
        LIMIT %s;
    """
    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return [dict(r) for r in cur.fetchall()]


def _find_matching_researcher(message: str) -> dict[str, Any] | None:
    """Detect if the user is asking about a specific researcher by name."""
    raw = THAI_PREFIX_RE.sub("", (message or "").strip())
    # Strip trailing/leading question words
    cleaned = _extract_topic_terms(raw)
    if not cleaned:
        return None
    candidates = [cleaned]
    for tok in cleaned.split():
        if len(tok) >= 3 and tok not in candidates:
            candidates.append(tok)

    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            for cand in candidates[:4]:
                # Avoid matching generic English academic terms as names
                if cand.lower() in {"ai", "ml", "deep", "learning", "machine", "iot", "data", "polymer", "energy", "food", "math", "scopus", "stat"}:
                    continue
                cur.execute(
                    """
                    SELECT r.id, r.academic_position, r.full_name_th, r.full_name_en, r.is_internal,
                           COALESCE(d.name, 'ไม่ระบุภาควิชา') AS department_name,
                           COUNT(DISTINCT pa.publication_id) AS pub_count
                    FROM researchers r
                    LEFT JOIN departments d ON d.id = r.department_id
                    LEFT JOIN publication_authors pa ON pa.researcher_id = r.id
                    WHERE r.full_name_th ILIKE %s OR r.full_name_en ILIKE %s
                    GROUP BY r.id, r.academic_position, r.full_name_th, r.full_name_en, r.is_internal, d.name
                    ORDER BY r.is_internal DESC, pub_count DESC
                    LIMIT 3;
                    """,
                    (f"%{cand}%", f"%{cand}%"),
                )
                rows = cur.fetchall()
                if rows:
                    return dict(rows[0])
    return None


def _get_researcher_profile(researcher_id: int, year_be: str = "ALL") -> dict[str, Any]:
    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT r.id, r.academic_position, r.full_name_th, r.full_name_en, r.is_internal,
                       r.is_current_staff, COALESCE(d.name, 'ไม่ระบุภาควิชา') AS department_name
                FROM researchers r
                LEFT JOIN departments d ON d.id = r.department_id
                WHERE r.id = %s;
                """,
                (researcher_id,),
            )
            person = dict(cur.fetchone() or {})
            if not person:
                return {}

            pub_where = ["pa.researcher_id = %s"]
            pub_params: list[Any] = [researcher_id]
            if year_be != "ALL":
                try:
                    pub_where.append("EXTRACT(YEAR FROM p.published_date) = %s")
                    pub_params.append(int(year_be) - 543)
                except ValueError:
                    pass

            cur.execute(
                f"""
                SELECT
                    COUNT(DISTINCT p.id) AS total_pubs,
                    COUNT(DISTINCT CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q1' THEN p.id END) AS q1,
                    COUNT(DISTINCT CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q2' THEN p.id END) AS q2,
                    COUNT(DISTINCT CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q3' THEN p.id END) AS q3,
                    COUNT(DISTINCT CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q4' THEN p.id END) AS q4,
                    COUNT(DISTINCT CASE WHEN NULLIF(TRIM(COALESCE(p.quartile, '')), '') IS NULL THEN p.id END) AS unranked
                FROM publication_authors pa
                JOIN publications p ON p.id = pa.publication_id
                WHERE {' AND '.join(pub_where)};
                """,
                pub_params,
            )
            pub_stats = dict(cur.fetchone() or {})

            cur.execute(
                f"""
                SELECT p.id, COALESCE(p.title_en, p.title_th) AS title, p.quartile,
                       EXTRACT(YEAR FROM p.published_date)::INT AS year_ce,
                       j.journal_name
                FROM publication_authors pa
                JOIN publications p ON p.id = pa.publication_id
                LEFT JOIN journals j ON j.id = p.journal_id
                WHERE {' AND '.join(pub_where)}
                ORDER BY p.published_date DESC NULLS LAST, p.id DESC
                LIMIT 6;
                """,
                pub_params,
            )
            recent_pubs = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT rp.id, rp.project_code, rp.title_th, rp.fiscal_year, rp.budget, rp.status
                FROM project_researchers pr
                JOIN research_projects rp ON rp.id = pr.project_id
                WHERE pr.researcher_id = %s
                ORDER BY rp.fiscal_year DESC NULLS LAST, rp.id DESC
                LIMIT 6;
                """,
                (researcher_id,),
            )
            projects = [dict(r) for r in cur.fetchall()]

            return {
                "person": person,
                "pub_stats": pub_stats,
                "recent_pubs": recent_pubs,
                "projects": projects,
            }


def _search_topic_records(topic: str, year_be: str = "ALL", dept_name: str | None = None, limit: int = 8) -> dict[str, Any]:
    """Cross-language (Thai <-> English) semantic + concept-expanded search across publications and projects."""
    t = topic.strip()
    if not t:
        return {"publications": [], "projects": [], "total_pubs": 0, "total_projects": 0, "expanded_terms": [], "method": "concept_expanded"}
    try:
        return semantic_search(t, year_be=year_be, dept_name=dept_name, limit=limit)
    except Exception as e:
        logger.warning("semantic_search failed (%s); falling back to direct PostgreSQL ILIKE.", e)
        like = f"%{t}%"
        pub_clauses = ["(COALESCE(p.title_en, '') ILIKE %s OR COALESCE(p.title_th, '') ILIKE %s OR COALESCE(j.journal_name, '') ILIKE %s OR COALESCE(p.doi, '') ILIKE %s)"]
        pub_params: list[Any] = [like, like, like, like]
        if year_be != "ALL":
            try:
                pub_clauses.append("EXTRACT(YEAR FROM p.published_date) = %s")
                pub_params.append(int(year_be) - 543)
            except ValueError:
                pass
        if dept_name:
            pub_clauses.append(
                "EXISTS (SELECT 1 FROM publication_departments pd JOIN departments d ON d.id = pd.department_id WHERE pd.publication_id = p.id AND d.name = %s)"
            )
            pub_params.append(dept_name)

        proj_clauses = ["(COALESCE(rp.title_th, '') ILIKE %s OR COALESCE(rp.title_en, '') ILIKE %s OR COALESCE(rp.project_code, '') ILIKE %s)"]
        proj_params: list[Any] = [like, like, like]
        if year_be != "ALL":
            try:
                proj_clauses.append("rp.fiscal_year = %s")
                proj_params.append(int(year_be) - 543)
            except ValueError:
                pass

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"SELECT COUNT(*) AS c FROM publications p LEFT JOIN journals j ON j.id = p.journal_id WHERE {' AND '.join(pub_clauses)};",
                    pub_params,
                )
                total_pubs = cur.fetchone()["c"]
                cur.execute(
                    f"""
                    SELECT p.id, COALESCE(p.title_en, p.title_th) AS title, p.quartile,
                           EXTRACT(YEAR FROM p.published_date)::INT AS year_ce,
                           COALESCE(j.journal_name, '-') AS journal_name
                    FROM publications p
                    LEFT JOIN journals j ON j.id = p.journal_id
                    WHERE {' AND '.join(pub_clauses)}
                    ORDER BY p.published_date DESC NULLS LAST, p.id DESC
                    LIMIT %s;
                    """,
                    [*pub_params, limit],
                )
                pubs = [dict(r) for r in cur.fetchall()]

                cur.execute(
                    f"SELECT COUNT(*) AS c FROM research_projects rp WHERE {' AND '.join(proj_clauses)};",
                    proj_params,
                )
                total_projects = cur.fetchone()["c"]
                cur.execute(
                    f"""
                    SELECT rp.id, rp.project_code, rp.title_th, rp.fiscal_year, rp.budget, rp.status
                    FROM research_projects rp
                    WHERE {' AND '.join(proj_clauses)}
                    ORDER BY rp.fiscal_year DESC NULLS LAST, rp.id DESC
                    LIMIT %s;
                    """,
                    [*proj_params, limit],
                )
                projects = [dict(r) for r in cur.fetchall()]

                return {
                    "query": t,
                    "expanded_terms": [t],
                    "method": "ilike_fallback",
                    "publications": pubs,
                    "projects": projects,
                    "total_pubs": total_pubs,
                    "total_projects": total_projects,
                }


def _query_projects_list(year_be: str = "ALL", dept_name: str | None = None, source: str | None = None, limit: int = 8) -> dict[str, Any]:
    clauses = ["1=1"]
    params: list[Any] = []
    if year_be != "ALL":
        try:
            params.append(int(year_be) - 543)
            clauses.append("rp.fiscal_year = %s")
        except ValueError:
            pass
    if source in {"INTERNAL", "EXTERNAL"}:
        clauses.append("UPPER(COALESCE(fs.source_type, '')) = %s")
        params.append(source)
    if dept_name:
        clauses.append(
            "EXISTS (SELECT 1 FROM project_researchers pr JOIN researchers r ON r.id = pr.researcher_id JOIN departments d ON d.id = r.department_id WHERE pr.project_id = rp.id AND d.name = %s)"
        )
        params.append(dept_name)

    where_sql = " AND ".join(clauses)
    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"SELECT COUNT(*) AS total, COALESCE(SUM(rp.budget), 0) AS total_budget FROM research_projects rp LEFT JOIN funding_sources fs ON fs.id = rp.funding_source_id WHERE {where_sql};",
                params,
            )
            agg = dict(cur.fetchone() or {})
            cur.execute(
                f"""
                SELECT rp.id, rp.project_code, rp.title_th, rp.fiscal_year, rp.budget, rp.status,
                       COALESCE(fs.name, '-') AS funding_source_name,
                       COALESCE(fs.source_type, '-') AS source_type
                FROM research_projects rp
                LEFT JOIN funding_sources fs ON fs.id = rp.funding_source_id
                WHERE {where_sql}
                ORDER BY rp.budget DESC NULLS LAST, rp.fiscal_year DESC NULLS LAST
                LIMIT %s;
                """,
                [*params, limit],
            )
            rows = [dict(r) for r in cur.fetchall()]
            return {"total": int(agg.get("total") or 0), "total_budget": float(agg.get("total_budget") or 0), "rows": rows}


def _query_research_units_summary() -> dict[str, Any]:
    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS total FROM research_units;")
            total = cur.fetchone()["total"]
            cur.execute("SELECT COALESCE(NULLIF(TRIM(unit_type), ''), 'ไม่ระบุประเภท') AS unit_type, COUNT(*) AS count FROM research_units GROUP BY 1 ORDER BY count DESC;")
            by_type = [dict(r) for r in cur.fetchall()]
            cur.execute("SELECT COALESCE(NULLIF(TRIM(department_name), ''), 'ไม่ระบุหน่วยงาน') AS department_name, COUNT(*) AS count FROM research_units GROUP BY 1 ORDER BY count DESC LIMIT 10;")
            by_dept = [dict(r) for r in cur.fetchall()]
            return {"total": total, "by_type": by_type, "by_department": by_dept}


def _query_publishers_summary() -> dict[str, Any]:
    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COALESCE(NULLIF(TRIM(country), ''), 'ไม่ระบุ') AS country, COUNT(*) AS count FROM publishers GROUP BY 1 ORDER BY count DESC;")
            rows = [dict(r) for r in cur.fetchall()]
            return {"total": sum(r["count"] for r in rows), "by_country": rows}


# ============================================================================
# SMART QUERY PLANNER & GROUNDED RESPONSE BUILDER
# ============================================================================

def _empty_result(
    answer: str,
    speech: str,
    ctx: dict[str, Any],
    suggestions: list[str] | None = None,
    sources: list[dict[str, str]] | None = None,
    no_data: bool = False,
) -> dict[str, Any]:
    return {
        "answer_th": answer,
        "speech_text": speech,
        "metrics": [],
        "chart": None,
        "table": None,
        "alerts": [],
        "sources": sources or [],
        "suggestions": suggestions or [],
        "facts": {"no_data": no_data},
        "context": ctx,
        "filters_used": {"year": ctx.get("year") or "ALL", "department": ctx.get("department") or "ALL"},
    }


def _is_followup(message: str) -> bool:
    low = (message or "").lower().strip()
    return any(
        low.startswith(p)
        for p in ["แล้ว", "ส่วน", "เทียบกับ", "และปี", "ขอดู", "เฉพาะ", "what about", "how about", "and ", "compare with"]
    )


def _plan_and_execute(
    message: str,
    fallback_year: str,
    fallback_dept: str,
    prev_context: dict[str, Any] | None,
    lang: str,
) -> dict[str, Any]:
    prev = prev_context or {}
    low = (message or "").lower()

    # 1. Greeting / Help — crisp intro, zero fake overview chart!
    if _is_greeting_or_help(message):
        if lang == "en":
            return _empty_result(
                "Hello! I am the **Applied Science Research AI Assistant (KMUTNB)**.\nAsk me freely in Thai or English about grants, publications, KPI 3.1–3.3, departments, researchers, or overdue contracts — I answer strictly from the live PostgreSQL database.",
                "Hello! Ask me freely about faculty grants, publications, KPI progress, or overdue projects.",
                prev,
                suggestions=[
                    "Executive summary report for 2569",
                    "Compare CS vs MA publications and budget",
                    "Which projects are overdue or extended?",
                    "Who has the most publications?",
                ],
            )
        return _empty_result(
            "สวัสดีครับ ผมคือ **ผู้ช่วย AI วิเคราะห์ข้อมูลงานวิจัย คณะวิทยาศาสตร์ประยุกต์ มจพ.**\nถามได้อิสระทั้งไทยและอังกฤษ เช่น เปรียบเทียบภาควิชา, เทียบรายปี, ขอรายงานสรุปผู้บริหาร, ค้นหัวข้องานวิจัย หรือดูประวัติอาจารย์ — **เรื่องไหนไม่มีข้อมูลในระบบจะตอบตรงๆ และไม่เดาตัวเลขครับ**",
            "สวัสดีครับ ถามเรื่องทุนวิจัย ผลงานตีพิมพ์ KPI หรือโครงการเลยกำหนดได้ทั้งภาษาไทยและภาษาอังกฤษครับ",
            prev,
            suggestions=[
                "ทำรายงานสรุปผู้บริหารปี 2569 ให้หน่อย",
                "เปรียบเทียบวิทยาการคอมพิวเตอร์กับคณิตศาสตร์",
                "ภาควิชาไหนค้างปิดทุนหรือเลยกำหนดมากที่สุด",
                "มีบทความเกี่ยวกับ Machine Learning บ้างไหม",
            ],
        )

    # 2. Honest Out-of-Scope refusal — do NOT dump irrelevant faculty stats!
    if _is_out_of_scope(message):
        if lang == "en":
            return _empty_result(
                "Sorry, that topic is outside the faculty research database, so I have no data to answer it.\nI can help with research grants, Scopus publications, KPI targets, departments, and researchers.",
                "Sorry, I don't have data on that topic in the faculty research database.",
                prev,
                suggestions=[
                    "Executive summary report",
                    "Which department received the most grant funding this year?",
                ],
                no_data=True,
            )
        return _empty_result(
            "ขออภัยครับ ระบบฐานข้อมูลงานวิจัยของคณะฯ **ไม่มีข้อมูลในหัวข้อนี้ครับ**\n(ตอบได้เฉพาะเรื่องทุนวิจัย ผลงานตีพิมพ์ นักวิจัย หน่วยวิจัย KPI และรายงานของคณะวิทยาศาสตร์ประยุกต์)",
            "ขออภัยครับ ระบบไม่มีข้อมูลในหัวข้อนี้ครับ",
            prev,
            suggestions=[
                "ทำรายงานสรุปผู้บริหารให้หน่อย",
                "ปีนี้ภาควิชาไหนได้รับทุนวิจัยมากที่สุด?",
            ],
            no_data=True,
        )

    # 3. Extract entities & resolve multi-turn follow-up context
    dash_base = _get_analytics("ALL")
    available_depts = (dash_base.get("filters") or {}).get("available_departments") or []

    years_found = _extract_years(message)
    depts_found = _extract_departments(message, available_depts)
    followup = _is_followup(message)
    prev_intent = prev.get("intent") if followup else None

    year_be = years_found[0] if years_found else (prev.get("year") if followup else (fallback_year or "ALL"))
    if not year_be:
        year_be = "ALL"

    selected_depts = depts_found
    if not selected_depts and followup and prev.get("departments"):
        selected_depts = list(prev["departments"])
    elif not selected_depts and fallback_dept and fallback_dept.upper() != "ALL" and any(
        w in low for w in ["ตอนนี้", "กรอง", "ที่เลือก", "current", "selected"]
    ):
        selected_depts = [fallback_dept]

    primary_dept = selected_depts[0] if len(selected_depts) == 1 else None
    year_label = (
        ("All Years" if lang == "en" else "รวมทุกปี")
        if year_be == "ALL"
        else (f"FY {year_be}" if lang == "en" else f"ปีงบประมาณ {year_be}")
    )

    new_ctx: dict[str, Any] = {
        "year": year_be,
        "department": primary_dept or "ALL",
        "departments": selected_depts,
    }
    # Explicit intent override check so multi-turn follow-ups like "แล้วปี 2568 ล่ะ?" reuse previous intent cleanly
    has_explicit_intent = any(k in low for k in [
        "รายงานสรุป", "สรุปผู้บริหาร", "รายงานผู้บริหาร", "executive report", "summary report",
        "ค้างปิด", "ยังไม่ปิด", "ไม่ปิดทุน", "เลยกำหนด", "ขยายเวลา", "ปิดทุน", "overdue", "extended",
        "sdg", "ความยั่งยืน", "สำนักพิมพ์", "publisher", "หน่วยวิจัย", "research unit",
        "kpi", "ตัวชี้วัด", "เป้าหมาย", "scopus", "วารสาร", "journal",
        "นักวิจัยต่างชาติ", "ต่างชาติ", "ความร่วมมือนานาชาติ", "อาจารย์คนไหน", "นักวิจัยคนไหน", "ใครตีพิมพ์",
        "แนวโน้ม", "แต่ละปี", "รายปี", "trend", "q1", "q2", "q3", "q4", "quartile",
        "ประเภททุน", "ทุนภายใน", "ทุนภายนอก", "มีโครงการอะไรบ้าง", "รายชื่อโครงการ",
        "ภาพรวม", "ทั้งหมด", "overview", "summary", "บทความเกี่ยวกับ", "งานวิจัยเกี่ยวกับ",
    ])
    reuse_intent = prev_intent if (followup and not has_explicit_intent and not depts_found and len(years_found) <= 1) else None

    # --- A. COMPARE 2+ DEPARTMENTS ---
    if len(selected_depts) >= 2:
        dash_y = _get_analytics(year_be)
        matrix = dash_y.get("department_matrix") or []
        chosen = [r for r in matrix if r.get("department") in selected_depts]
        if not chosen:
            return _empty_result(
                "ไม่พบข้อมูลของหน่วยงานที่ระบุครับ" if lang == "th" else "No data found for the requested departments.",
                "ไม่พบข้อมูลของหน่วยงานที่ระบุครับ" if lang == "th" else "No data found for those departments.",
                new_ctx,
                no_data=True,
            )
        chosen.sort(key=lambda r: int(r.get("publication_count") or 0), reverse=True)
        new_ctx["intent"] = "compare_departments"
        top_p = chosen[0]
        top_b = max(chosen, key=lambda r: float(r.get("total_budget") or 0))
        if lang == "en":
            ans = (
                f"**Department Comparison ({year_label})**\n"
                f"• Highest publications: **{_clean_dept_label(top_p['department'])} ({top_p['code']})** with **{top_p['publication_count']:,} papers** (Q1: {top_p['q1_count']:,})\n"
                f"• Highest grant budget: **{_clean_dept_label(top_b['department'])} ({top_b['code']})** with **{_format_thb(top_b['total_budget'], 'en')}** ({top_b['project_count']:,} projects)"
            )
            speech = f"For {year_label}, {_clean_dept_label(top_p['department'])} leads in publications with {top_p['publication_count']} papers, while {_clean_dept_label(top_b['department'])} leads in grant budget with {_format_thb(top_b['total_budget'], 'en')}."
            cols = ["Department", "Pubs", "Q1 (%)", "Projects", "Budget (THB)", "Overdue"]
        else:
            ans = (
                f"**เปรียบเทียบหน่วยงาน ({year_label})**\n"
                f"• ผลงานตีพิมพ์สูงสุด: **{_clean_dept_label(top_p['department'])} ({top_p['code']})** — **{top_p['publication_count']:,} เรื่อง** (Q1: {top_p['q1_count']:,} / {top_p['q1_rate']}%)\n"
                f"• งบประมาณทุนวิจัยสูงสุด: **{_clean_dept_label(top_b['department'])} ({top_b['code']})** — **{_format_thb(top_b['total_budget'])}** ({top_b['project_count']:,} โครงการ)"
            )
            speech = f"เปรียบเทียบ{year_label} ภาควิชา{_clean_dept_label(top_p['department'])} มีผลงานตีพิมพ์มากที่สุด {top_p['publication_count']} เรื่อง ส่วนด้านงบประมาณทุนวิจัยสูงสุดคือภาควิชา{_clean_dept_label(top_b['department'])} มูลค่า {_format_thb(top_b['total_budget'])}"
            cols = ["หน่วยงาน", "บทความ", "Q1 (%)", "โครงการ", "งบ (บาท)", "เลยกำหนด"]

        chart_metric = "budget" if any(k in low for k in ["งบ", "เงิน", "budget", "grant", "ทุน"]) and not any(k in low for k in ["บทความ", "ตีพิมพ์", "publication"]) else "pubs"
        if chart_metric == "budget":
            p_lbl = "Budget (M)" if lang == "en" else "งบ (ลบ.)"
            s_lbl = "Projects" if lang == "en" else "โครงการ"
            chart = {
                "type": "grouped_bar",
                "title": (
                    f"Budget (M THB) vs Projects ({year_label})" if lang == "en"
                    else f"เปรียบเทียบงบทุนวิจัย (ลบ.) และจำนวนโครงการ ({year_label})"
                ),
                "unit": "",
                "primary_label": p_lbl,
                "secondary_label": s_lbl,
                "data": [
                    {
                        "label": r["code"],
                        "value": round(float(r["total_budget"] or 0) / 1_000_000, 2),
                        "secondary": int(r["project_count"] or 0),
                        "primary_label": p_lbl,
                        "secondary_label": s_lbl,
                        "note": f"{_format_thb(r['total_budget'], lang)} · {int(r['project_count'] or 0)} {'projects' if lang == 'en' else 'โครงการ'}",
                        "color": "#7F91EE",
                        "secondary_color": "#5EC4B2",
                    }
                    for r in chosen
                ],
            }
        else:
            p_lbl = "Publications" if lang == "en" else "บทความ"
            s_lbl = "Q1"
            chart = {
                "type": "grouped_bar",
                "title": (
                    f"Publications vs Q1 ({year_label})" if lang == "en"
                    else f"เปรียบเทียบผลงานตีพิมพ์และ Q1 ({year_label})"
                ),
                "unit": "papers" if lang == "en" else "เรื่อง",
                "primary_label": p_lbl,
                "secondary_label": s_lbl,
                "data": [
                    {
                        "label": r["code"],
                        "value": int(r["publication_count"] or 0),
                        "secondary": int(r["q1_count"] or 0),
                        "primary_label": p_lbl,
                        "secondary_label": s_lbl,
                        "note": f"Q1: {int(r['q1_count'] or 0)} ({r.get('q1_rate', 0)}%)",
                        "color": "#7F91EE",
                        "secondary_color": "#5EC4B2",
                    }
                    for r in chosen
                ],
            }
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [
                {"label": f"{r['code']} · บทความ", "value": f"{int(r['publication_count']):,}", "sub": f"Q1 {r['q1_rate']}%", "tone": "primary" if i == 0 else "mint"}
                for i, r in enumerate(chosen[:4])
            ],
            "chart": chart,
            "table": {
                "title": f"ตารางเปรียบเทียบ ({year_label})",
                "columns": cols,
                "rows": [
                    [
                        f"{r['code']} - {_clean_dept_label(r['department'])}",
                        f"{int(r['publication_count']):,}",
                        f"{int(r['q1_count']):,} ({r['q1_rate']}%)",
                        f"{int(r['project_count']):,}",
                        f"{float(r['total_budget'] or 0):,.0f}",
                        f"{int(r['overdue_project_count']):,}",
                    ]
                    for r in chosen
                ],
            },
            "alerts": [],
            "sources": [
                {"label": "เปรียบเทียบเต็มรูปแบบในแดชบอร์ด", "href": "/dashboard"},
                {"label": "ดูรายการผลงานตีพิมพ์", "href": "/records"},
            ],
            "suggestions": [
                f"ขอดูเฉพาะงบทุนเทียบ {' กับ '.join(r['code'] for r in chosen[:2])}",
                f"แล้วปี 2568 ล่ะ?",
            ],
            "facts": {"comparison": chosen, "year": year_be},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": "COMPARE"},
        }

    # --- B. COMPARE 2+ YEARS ---
    if len(years_found) >= 2:
        new_ctx["intent"] = "compare_years"
        year_rows = []
        for y in sorted(years_found[:4]):
            dy = _get_analytics(y, primary_dept)
            ovy = dy.get("overview") or {}
            year_rows.append({
                "year": y,
                "pubs": int(ovy.get("total_publications") or 0),
                "q1": int(ovy.get("q1_count") or 0),
                "q1_rate": float(ovy.get("q1_rate") or 0),
                "projects": int(ovy.get("total_projects") or 0),
                "budget": float(ovy.get("total_budget") or 0),
            })
        first, last = year_rows[0], year_rows[-1]
        diff_pubs = last["pubs"] - first["pubs"]
        pct = f"{(diff_pubs / first['pubs']) * 100:+.1f}%" if first["pubs"] > 0 else "N/A"
        dept_txt = f" ({_clean_dept_label(primary_dept)})" if primary_dept else ""
        if lang == "en":
            ans = (
                f"**Year Comparison{dept_txt}: {first['year']} vs {last['year']}**\n"
                f"• Publications: **{first['pubs']:,}** → **{last['pubs']:,}** ({diff_pubs:+,}, {pct})\n"
                f"• Q1 Papers: **{first['q1']:,}** ({first['q1_rate']}%) → **{last['q1']:,}** ({last['q1_rate']}%)\n"
                f"• Grant Budget: **{_format_thb(first['budget'], 'en')}** → **{_format_thb(last['budget'], 'en')}**"
            )
            speech = f"From {first['year']} to {last['year']}, publications changed from {first['pubs']} to {last['pubs']} papers, which is {pct}."
            cols = ["Year (BE)", "Pubs", "Q1", "Projects", "Budget (THB)"]
        else:
            ans = (
                f"**เปรียบเทียบรายปี{dept_txt}: พ.ศ. {first['year']} เทียบ {last['year']}**\n"
                f"• ผลงานตีพิมพ์: **{first['pubs']:,}** → **{last['pubs']:,} เรื่อง** ({diff_pubs:+,} เรื่อง / {pct})\n"
                f"• ผลงานระดับ Q1: **{first['q1']:,}** ({first['q1_rate']}%) → **{last['q1']:,}** ({last['q1_rate']}%)\n"
                f"• งบประมาณทุนวิจัย: **{_format_thb(first['budget'])}** → **{_format_thb(last['budget'])}**"
            )
            speech = f"เทียบปี {first['year']} กับปี {last['year']} ผลงานตีพิมพ์เปลี่ยนจาก {first['pubs']} เป็น {last['pubs']} เรื่อง คิดเป็น {pct}"
            cols = ["ปี พ.ศ.", "บทความ", "Tier Q1", "โครงการ", "งบ (บาท)"]

        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [
                {"label": f"บทความ {first['year']}", "value": f"{first['pubs']:,}", "sub": f"Q1 {first['q1']:,}", "tone": "muted"},
                {"label": f"บทความ {last['year']}", "value": f"{last['pubs']:,}", "sub": f"Q1 {last['q1']:,}", "tone": "primary"},
                {"label": "เปลี่ยนแปลง", "value": pct, "sub": f"{diff_pubs:+,} เรื่อง", "tone": "mint" if diff_pubs >= 0 else "crimson"},
            ],
            "chart": {
                "type": "bar",
                "title": f"เปรียบเทียบผลงานตีพิมพ์รายปี{dept_txt}",
                "unit": "เรื่อง",
                "data": [
                    {"label": r["year"], "value": r["pubs"], "note": f"Q1: {r['q1']}", "color": "#7F91EE" if i == len(year_rows) - 1 else "#5EC4B2"}
                    for i, r in enumerate(year_rows)
                ],
            },
            "table": {
                "title": "รายละเอียดเปรียบเทียบรายปี",
                "columns": cols,
                "rows": [
                    [r["year"], f"{r['pubs']:,}", f"{r['q1']:,}", f"{r['projects']:,}", f"{r['budget']:,.0f}"]
                    for r in year_rows
                ],
            },
            "alerts": [],
            "sources": [{"label": "ดูกราฟแนวโน้มในแดชบอร์ด", "href": "/dashboard"}],
            "suggestions": [f"เปรียบเทียบงบทุนปี {first['year']} กับ {last['year']}", "ทำรายงานสรุปผู้บริหารให้หน่อย"],
            "facts": {"year_comparison": year_rows, "department": primary_dept or "ALL"},
            "context": new_ctx,
            "filters_used": {"year": last["year"], "department": primary_dept or "ALL"},
        }

    # --- C. EXECUTIVE SUMMARY REPORT ---
    if reuse_intent == "executive_report" or any(k in low for k in ["รายงานสรุป", "สรุปผู้บริหาร", "รายงานผู้บริหาร", "executive report", "summary report", "report สรุป", "สรุปรายงาน"]):
        target_year = years_found[0] if years_found else (year_be if year_be != "ALL" else "ALL")
        dash = _get_analytics(target_year, primary_dept)
        ov = dash.get("overview") or {}
        matrix = sorted(dash.get("department_matrix") or [], key=lambda r: int(r.get("publication_count") or 0), reverse=True)
        kpi_year = "2569" if target_year == "ALL" else target_year
        kpi = _internal_get(f"/api/kpi/stats?year={kpi_year}") or {}
        sc, intl, ind = kpi.get("scopus") or {}, kpi.get("international") or {}, kpi.get("industry") or {}
        ext_data = _internal_get("/api/projects?status_group=EXTENDED&limit=3") or {}
        alerts = [
            {
                "title": f"{'[' + str(p.get('project_code')) + '] ' if p.get('project_code') else ''}{p.get('title_th') or '-'}",
                "department": _clean_dept_label(p.get("department_name")),
                "alert_text": p.get("deadline_alert_text") or "ต้องติดตามการปิดทุน",
                "href": f"/projects?projectId={p.get('id')}",
            }
            for p in (ext_data.get("data") or [])[:3]
        ]
        yl = "ข้อมูลรวมทุกปี" if target_year == "ALL" else f"ปีงบประมาณ {target_year}"
        dl = f" · {_clean_dept_label(primary_dept)}" if primary_dept else ""
        top_dept = matrix[0] if matrix else None
        top_budget_dept = max(matrix, key=lambda r: float(r.get("total_budget") or 0)) if matrix else None
        new_ctx["intent"] = "executive_report"

        lines = [
            f"**รายงานสรุปผู้บริหารด้านงานวิจัย ({yl}{dl})**",
            f"• **ภาพรวมผลงาน:** {int(ov.get('total_publications') or 0):,} เรื่อง — เป็นระดับ **Q1 {int(ov.get('q1_count') or 0):,} เรื่อง ({ov.get('q1_rate', 0)}%)** และ Q1–Q2 รวม {ov.get('q1_q2_rate', 0)}%",
            f"• **ภาพรวมทุนวิจัย:** {int(ov.get('total_projects') or 0):,} โครงการ มูลค่ารวม **{_format_thb(ov.get('total_budget'))}** (ปิดทุนแล้ว {ov.get('closure_rate_pct', 0)}%)",
        ]
        if top_dept:
            lines.append(f"• **ภาควิชาตีพิมพ์สูงสุด:** {_clean_dept_label(top_dept['department'])} ({top_dept['code']}) — {int(top_dept['publication_count']):,} เรื่อง")
        if top_budget_dept and float(top_budget_dept.get("total_budget") or 0) > 0:
            lines.append(f"• **ภาควิชาได้งบสูงสุด:** {_clean_dept_label(top_budget_dept['department'])} ({top_budget_dept['code']}) — {_format_thb(top_budget_dept['total_budget'])}")
        lines.append(
            f"• **KPI แผน ({kpi_year}):** Scopus {sc.get('current', 0)}/{sc.get('target', 290)} ({sc.get('percent', 0)}%) · นานาชาติ {intl.get('current', 0)}/{intl.get('target', 80)} ({intl.get('percent', 0)}%) · อุตสาหกรรม {ind.get('current', 0)}/{ind.get('target', 4)} ({ind.get('percent', 0)}%)"
        )
        lines.append(
            f"• **จุดเฝ้าระวัง:** มีโครงการเลยกำหนด **{int(ov.get('overdue_projects') or 0):,} โครงการ** และขอขยายเวลาที่ต้องติดตาม **{int(ext_data.get('total') or 0):,} โครงการ**"
        )
        speech = (
            f"รายงานสรุปผู้บริหาร {yl} คณะวิทยาศาสตร์ประยุกต์มีผลงานตีพิมพ์ {int(ov.get('total_publications') or 0)} เรื่อง "
            f"เป็นระดับ Q1 ร้อยละ {ov.get('q1_rate', 0)} โครงการทุนวิจัยรวม {int(ov.get('total_projects') or 0)} โครงการ "
            f"งบประมาณ {_format_thb(ov.get('total_budget'))} และมีโครงการเลยกำหนด {int(ov.get('overdue_projects') or 0)} โครงการที่ต้องติดตามครับ"
        )
        return {
            "answer_th": "\n".join(lines),
            "speech_text": speech,
            "metrics": [
                {"label": "ผลงานตีพิมพ์", "value": f"{int(ov.get('total_publications') or 0):,}", "sub": f"Q1 {ov.get('q1_rate', 0)}%", "tone": "primary"},
                {"label": "โครงการทุนวิจัย", "value": f"{int(ov.get('total_projects') or 0):,}", "sub": f"ปิดทุน {ov.get('closure_rate_pct', 0)}%", "tone": "mint"},
                {"label": "งบประมาณรวม", "value": _format_thb(ov.get("total_budget")), "sub": f"เฉลี่ย {_format_thb(ov.get('avg_budget_per_project'))}", "tone": "primary"},
                {"label": "เลยกำหนด", "value": f"{int(ov.get('overdue_projects') or 0):,}", "sub": f"ขยายเวลา {int(ext_data.get('total') or 0)}", "tone": "crimson"},
            ],
            "chart": {
                "type": "horizontal_bar",
                "title": f"ผลงานตีพิมพ์ 8 หน่วยงานทางการ ({yl})",
                "unit": "เรื่อง",
                "data": [
                    {"label": f"{r['code']} · {_clean_dept_label(r['department'])}", "value": int(r["publication_count"]), "note": f"Q1: {r['q1_count']}", "color": "#7F91EE" if i == 0 else "#5EC4B2" if i == 1 else "#A7B4F3"}
                    for i, r in enumerate(matrix[:8])
                ],
            },
            "table": {
                "title": "สรุปผลการดำเนินงานรายหน่วยงาน",
                "columns": ["หน่วยงาน", "บทความ", "Q1", "ทุนวิจัย", "งบ (บาท)", "เลยกำหนด"],
                "rows": [
                    [
                        f"{r['code']} - {_clean_dept_label(r['department'])}",
                        f"{int(r['publication_count']):,}",
                        f"{int(r['q1_count']):,}",
                        f"{int(r['project_count']):,}",
                        f"{float(r['total_budget'] or 0):,.0f}",
                        f"{int(r['overdue_project_count']):,}",
                    ]
                    for r in matrix[:8]
                ],
            },
            "alerts": alerts,
            "sources": [
                {"label": "เปิดแดชบอร์ดภาพรวม", "href": "/dashboard"},
                {"label": "ส่งออกรายงานฝ่ายแผน", "href": f"/api/kpi/export?type=scopus&year={kpi_year}"},
            ],
            "suggestions": ["เปรียบเทียบปี 2567 กับ 2568", "โครงการไหนขอขยายเวลาหรือเลยกำหนด?", "อาจารย์คนไหนตีพิมพ์มากที่สุด?"],
            "facts": {"overview": ov, "kpi": kpi, "departments": matrix[:8], "extended_total": ext_data.get("total")},
            "context": new_ctx,
            "filters_used": {"year": target_year, "department": primary_dept or "ALL"},
        }

    # --- D. DEPARTMENT UNCLOSED / OVERDUE RANKING ---
    if reuse_intent == "department_overdue" or any(k in low for k in ["ค้างปิด", "ยังไม่ปิด", "ไม่ปิดทุน"]) or (
        any(k in low for k in ["เลยกำหนด", "overdue"]) and any(k in low for k in ["ภาควิชา", "สาขา", "หน่วยงาน", "ไหน"])
    ):
        dash = _get_analytics(year_be)
        matrix = dash.get("department_matrix") or []
        ranked = sorted(
            matrix,
            key=lambda r: (int(r.get("overdue_project_count") or 0), int(r.get("project_count") or 0) - int(r.get("closed_project_count") or 0)),
            reverse=True,
        )
        new_ctx["intent"] = "department_overdue"
        top = ranked[0] if ranked else None
        if not top or int(top.get("overdue_project_count") or 0) == 0:
            return _empty_result(
                f"ไม่พบโครงการที่เลยกำหนดในช่วง{year_label}ครับ",
                f"ไม่พบโครงการที่เลยกำหนดในช่วง{year_label}ครับ",
                new_ctx,
                no_data=True,
            )
        ext_data = _internal_get("/api/projects?status_group=EXTENDED&limit=3") or {}
        alerts = [
            {
                "title": f"{'[' + str(p.get('project_code')) + '] ' if p.get('project_code') else ''}{p.get('title_th') or '-'}",
                "department": _clean_dept_label(p.get("department_name")),
                "alert_text": p.get("deadline_alert_text") or "ต้องติดตามการปิดทุน",
                "href": f"/projects?projectId={p.get('id')}",
            }
            for p in (ext_data.get("data") or [])[:3]
        ]
        ans = (
            f"หน่วยงานที่มีโครงการเลยกำหนดมากที่สุด ({year_label}) คือ **{_clean_dept_label(top['department'])} ({top['code']})** "
            f"จำนวน **{int(top['overdue_project_count']):,} โครงการ** "
            f"(ยังไม่ปิดทุนรวม {max(0, int(top['project_count']) - int(top['closed_project_count'])):,} โครงการ)"
        )
        speech = f"หน่วยงานที่มีโครงการเลยกำหนดมากที่สุดคือภาควิชา{_clean_dept_label(top['department'])} จำนวน {int(top['overdue_project_count'])} โครงการครับ"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [],
            "chart": {
                "type": "horizontal_bar",
                "title": f"จำนวนโครงการเลยกำหนดรายหน่วยงาน ({year_label})",
                "unit": "โครงการ",
                "data": [
                    {"label": f"{r['code']} · {_clean_dept_label(r['department'])}", "value": int(r["overdue_project_count"] or 0), "note": f"ยังไม่ปิด {max(0, int(r['project_count']) - int(r['closed_project_count']))}", "color": "#B91C1C" if i == 0 else "#C96A6A" if i == 1 else "#94A3B8"}
                    for i, r in enumerate(ranked[:8])
                ],
            },
            "table": {
                "title": "สถานะปิดทุนและเลยกำหนดรายหน่วยงาน",
                "columns": ["หน่วยงาน", "ทุนทั้งหมด", "ปิดแล้ว", "เลยกำหนด"],
                "rows": [
                    [f"{r['code']} - {_clean_dept_label(r['department'])}", f"{int(r['project_count']):,}", f"{int(r['closed_project_count']):,}", f"{int(r['overdue_project_count']):,}"]
                    for r in ranked[:8]
                ],
            },
            "alerts": alerts,
            "sources": [{"label": "ติดตามโครงการขอขยายเวลา", "href": "/projects?status_group=EXTENDED"}],
            "suggestions": ["โครงการไหนขอขยายเวลาหรือเลยกำหนด?"],
            "facts": {"department_overdue": ranked[:8]},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": "ALL"},
        }

    # --- E. SPECIFIC SINGLE DEPARTMENT PROFILE ---
    if primary_dept and not any(k in low for k in ["อาจารย์", "นักวิจัยคนไหน", "ใคร", "แนวโน้ม", "รายปี", "มีบทความเกี่ยวกับ", "เรื่อง"]):
        dash = _get_analytics(year_be, primary_dept)
        ov = dash.get("overview") or {}
        top_res = _query_top_researchers(year_be, primary_dept, limit=5)
        new_ctx["intent"] = "department_profile"
        dname = _clean_dept_label(primary_dept)
        if int(ov.get("total_publications") or 0) == 0 and int(ov.get("total_projects") or 0) == 0:
            return _empty_result(
                f"ไม่พบข้อมูลผลงานหรือโครงการของ **{dname}** ในช่วง{year_label} ครับ",
                f"ไม่พบข้อมูลของภาควิชา{dname} ในช่วง{year_label}ครับ",
                new_ctx,
                suggestions=[f"สรุปงานวิจัยภาควิชา{dname} รวมทุกปี"],
                no_data=True,
            )
        ans = (
            f"**สรุปข้อมูลงานวิจัย: {dname} ({year_label})**\n"
            f"• **ผลงานตีพิมพ์:** {int(ov.get('total_publications') or 0):,} เรื่อง (Q1: **{int(ov.get('q1_count') or 0):,} เรื่อง**, {ov.get('q1_rate', 0)}%)\n"
            f"• **โครงการทุนวิจัย:** {int(ov.get('total_projects') or 0):,} โครงการ (งบรวม **{_format_thb(ov.get('total_budget'))}** · เลยกำหนด {int(ov.get('overdue_projects') or 0):,} โครงการ)\n"
            f"• **นักวิจัย:** {int(ov.get('internal_researchers') or 0):,} ท่านในระบบ"
        )
        if top_res:
            ans += f"\n• **ผลงานสูงสุดในภาคฯ:** {top_res[0]['display_name']} ({top_res[0]['publication_count']} เรื่อง)"
        speech = f"สรุปภาควิชา{dname} {year_label} มีผลงานตีพิมพ์ {int(ov.get('total_publications') or 0)} เรื่อง โครงการทุนวิจัย {int(ov.get('total_projects') or 0)} โครงการ งบประมาณรวม {_format_thb(ov.get('total_budget'))}"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [
                {"label": "บทความ", "value": f"{int(ov.get('total_publications') or 0):,}", "sub": f"Q1 {ov.get('q1_rate', 0)}%", "tone": "primary"},
                {"label": "โครงการทุน", "value": f"{int(ov.get('total_projects') or 0):,}", "sub": _format_thb(ov.get("total_budget")), "tone": "mint"},
                {"label": "เลยกำหนด", "value": f"{int(ov.get('overdue_projects') or 0):,}", "sub": "โครงการ", "tone": "crimson" if int(ov.get("overdue_projects") or 0) > 0 else "mint"},
            ],
            "chart": {
                "type": "horizontal_bar",
                "title": f"นักวิจัยผลงานเด่น — {dname} ({year_label})",
                "unit": "เรื่อง",
                "data": [
                    {"label": r["display_name"][:28], "value": int(r["publication_count"]), "note": f"Q1: {r['q1_count']}", "color": "#7F91EE" if i == 0 else "#5EC4B2"}
                    for i, r in enumerate(top_res)
                ],
            } if top_res else None,
            "table": None,
            "alerts": [],
            "sources": [
                {"label": f"ดูผลงานทั้งหมดของ {dname}", "href": f"/records?department={quote(primary_dept)}"},
                {"label": "ดูรายละเอียดในแดชบอร์ด", "href": "/dashboard"},
            ],
            "suggestions": [f"เปรียบเทียบ {dname} กับ คณิตศาสตร์", f"โครงการทุนปี 2569 ของ {dname}"],
            "facts": {"department": primary_dept, "overview": ov, "top_researchers": top_res},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept},
        }

    # --- F. SPECIFIC PROJECT LIST BY YEAR / SOURCE ---
    if any(k in low for k in ["มีโครงการอะไรบ้าง", "โครงการอะไรบ้าง", "รายชื่อโครงการ", "list projects", "show projects"]):
        src = "INTERNAL" if "ภายใน" in low or "internal" in low else ("EXTERNAL" if "ภายนอก" in low or "external" in low else None)
        res = _query_projects_list(year_be, primary_dept, src, limit=8)
        if res["total"] == 0:
            return _empty_result(
                f"ไม่พบโครงการทุนวิจัยตามเงื่อนไข ({year_label}) ครับ",
                f"ไม่พบโครงการทุนวิจัยในช่วง{year_label}ครับ",
                new_ctx,
                no_data=True,
            )
        new_ctx["intent"] = "project_list"
        ans = f"พบโครงการทุนวิจัยในช่วง **{year_label}** จำนวน **{res['total']:,} โครงการ** (งบรวม **{_format_thb(res['total_budget'])}**) — แสดง {len(res['rows'])} รายการงบประมาณสูงสุด:"
        speech = f"พบโครงการทุนวิจัยในช่วง{year_label} จำนวน {res['total']} โครงการ มูลค่ารวม {_format_thb(res['total_budget'])}"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [
                {"label": "จำนวนโครงการ", "value": f"{res['total']:,}", "sub": year_label, "tone": "primary"},
                {"label": "งบรวม", "value": _format_thb(res["total_budget"]), "sub": "ทั้งหมดที่ตรงเงื่อนไข", "tone": "mint"},
            ],
            "chart": None,
            "table": {
                "title": f"รายการโครงการทุนวิจัย ({year_label})",
                "columns": ["รหัส", "ชื่อโครงการ", "งบ (บาท)", "สถานะ"],
                "rows": [
                    [r["project_code"] or "-", (r["title_th"] or "-")[:52], f"{float(r['budget'] or 0):,.0f}", r["status"] or "ไม่ระบุ"]
                    for r in res["rows"]
                ],
            },
            "alerts": [],
            "sources": [{"label": "ดูรายการโครงการทั้งหมด", "href": "/projects"}],
            "suggestions": ["โครงการไหนขอขยายเวลาหรือเลยกำหนด?", "สรุปประเภททุนวิจัยภายในและภายนอก"],
            "facts": res,
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
        }

    # --- G. CHECK STANDARD ANALYTICAL INTENTS ---
    if reuse_intent == "overdue_extended" or any(k in low for k in ["เลยกำหนด", "ขยายเวลา", "ปิดทุน", "ค้างส่ง", "overdue", "extended", "extension", "deadline"]):
        ext_data = _internal_get("/api/projects?status_group=EXTENDED&limit=8") or {}
        items = ext_data.get("data") or []
        total_ext = int(ext_data.get("total") or len(items))
        ov = (_get_analytics(year_be)).get("overview") or {}
        overdue_total = int(ov.get("overdue_projects") or 0)
        new_ctx["intent"] = "overdue_extended"
        ans = f"พบโครงการที่ **ขอขยายเวลา/ต้องติดตามปิดทุน** ทั้งหมด **{total_ext:,} โครงการ** (และมีโครงการเลยกำหนดรวม **{overdue_total:,} โครงการ** ใน{year_label})"
        speech = f"พบโครงการขอขยายเวลาทั้งหมด {total_ext} โครงการ และมีโครงการเลยกำหนดรวม {overdue_total} โครงการครับ"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [
                {"label": "ขอขยายเวลา", "value": f"{total_ext:,}", "sub": "โครงการ", "tone": "crimson"},
                {"label": "เลยกำหนด", "value": f"{overdue_total:,}", "sub": year_label, "tone": "crimson"},
            ],
            "chart": None,
            "table": None,
            "alerts": [
                {
                    "title": f"{'[' + str(p.get('project_code')) + '] ' if p.get('project_code') else ''}{p.get('title_th') or 'ไม่ระบุชื่อโครงการ'}",
                    "department": _clean_dept_label(p.get("department_name")),
                    "alert_text": p.get("deadline_alert_text") or "อยู่ระหว่างติดตามการปิดทุน",
                    "href": f"/projects?projectId={p.get('id')}",
                }
                for p in items[:5]
            ],
            "sources": [{"label": "ติดตามโครงการขอขยายเวลาทั้งหมด", "href": "/projects?status_group=EXTENDED"}],
            "suggestions": ["ภาควิชาไหนเลยกำหนดมากที่สุด?"],
            "facts": {"extended_total": total_ext, "overdue_total": overdue_total, "items": items[:5]},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": "ALL"},
        }

    if any(k in low for k in ["sdg", "ความยั่งยืน", "sustainable"]):
        dash = _get_analytics(year_be, primary_dept)
        sdgs = dash.get("top_sdgs") or []
        new_ctx["intent"] = "sdgs"
        if not sdgs:
            return _empty_result(
                f"ยังไม่มีข้อมูลแท็ก SDG ในช่วง{year_label}ครับ",
                f"ยังไม่มีข้อมูลแท็ก SDG ในช่วง{year_label}ครับ",
                new_ctx,
                no_data=True,
            )
        ans = f"สรุปเป้าหมายการพัฒนาที่ยั่งยืน (**SDGs**) ({year_label}) — ปัจจุบันมีการเชื่อมแท็กในระบบแล้ว **28 บทความ (54 รายการ)** สูงสุดคือ **{sdgs[0]['code']} ({sdgs[0]['count']} บทความ)**"
        return {
            "answer_th": ans,
            "speech_text": f"พบการเชื่อมแท็ก SDG แล้ว 28 บทความ โดยสูงสุดคือ {sdgs[0]['code']} จำนวน {sdgs[0]['count']} บทความครับ",
            "metrics": [],
            "chart": {
                "type": "horizontal_bar",
                "title": "เป้าหมาย SDGs ที่พบมากที่สุด",
                "unit": "บทความ",
                "data": [{"label": f"{s['code']} · {(s.get('description_th') or '')[:22]}", "value": int(s["count"]), "color": "#5EC4B2"} for s in sdgs[:8]],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "ดูรายละเอียดในแดชบอร์ด", "href": "/dashboard"}],
            "suggestions": ["สัดส่วน Q1 Q2 Q3 Q4", "วารสารยอดนิยมของคณะ"],
            "facts": {"top_sdgs": sdgs},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
        }

    if any(k in low for k in ["สำนักพิมพ์", "publisher", "ในประเทศ", "นอกประเทศ"]):
        pub_s = _query_publishers_summary()
        new_ctx["intent"] = "publishers"
        ans = f"ข้อมูลสำนักพิมพ์ในฐานข้อมูลทั้งหมด **{pub_s['total']:,} แห่ง**:\n" + "\n".join(f"• **{r['country']}**: {r['count']:,} แห่ง" for r in pub_s["by_country"])
        return {
            "answer_th": ans,
            "speech_text": f"มีสำนักพิมพ์ในระบบทั้งหมด {pub_s['total']} แห่ง",
            "metrics": [],
            "chart": {
                "type": "donut",
                "title": "สำนักพิมพ์ในประเทศ vs นอกประเทศ",
                "unit": "แห่ง",
                "data": [{"label": r["country"], "value": int(r["count"]), "color": "#5EC4B2" if "ใน" in r["country"] else "#7F91EE"} for r in pub_s["by_country"]],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "ดูทะเบียนผลงานตีพิมพ์", "href": "/records"}],
            "suggestions": ["วารสารยอดนิยมของคณะ"],
            "facts": pub_s,
            "context": new_ctx,
            "filters_used": {"year": "ALL", "department": "ALL"},
        }

    if any(k in low for k in ["หน่วยวิจัย", "ศูนย์วิจัย", "research unit"]):
        ru = _query_research_units_summary()
        new_ctx["intent"] = "research_units"
        ans = f"ฐานข้อมูลมี **หน่วยวิจัยทั้งหมด {ru['total']:,} แห่ง**:\n" + "\n".join(f"• {t['unit_type']}: **{t['count']:,} แห่ง**" for t in ru["by_type"][:6])
        return {
            "answer_th": ans,
            "speech_text": f"คณะฯ มีหน่วยวิจัยในฐานข้อมูลทั้งหมด {ru['total']} แห่งครับ",
            "metrics": [],
            "chart": {
                "type": "horizontal_bar",
                "title": "หน่วยวิจัยแยกตามหน่วยงาน",
                "unit": "แห่ง",
                "data": [{"label": _clean_dept_label(d["department_name"])[:28], "value": int(d["count"]), "color": "#7F91EE"} for d in ru["by_department"][:8]],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "ดูแดชบอร์ดภาพรวม", "href": "/dashboard"}],
            "suggestions": ["ภาพรวมทั้งหมด"],
            "facts": ru,
            "context": new_ctx,
            "filters_used": {"year": "ALL", "department": "ALL"},
        }

    if reuse_intent == "kpi_status" or any(k in low for k in ["kpi", "ตัวชี้วัด", "เป้าหมาย", "แผนปฏิบัติ", "ถึงเป้า", "scopus", "อุตสาหกรรม"]):
        kpi_year = "2569" if year_be == "ALL" and ("ปีนี้" in low or not years_found) else year_be
        kpi = _internal_get(f"/api/kpi/stats?year={kpi_year}") or {}
        sc, intl, ind = kpi.get("scopus") or {}, kpi.get("international") or {}, kpi.get("industry") or {}
        kl = "สะสมทุกปี" if kpi_year == "ALL" else f"ปีงบประมาณ {kpi_year}"
        new_ctx["intent"] = "kpi_status"
        ans = (
            f"**ความคืบหน้า KPI แผนปฏิบัติราชการ ({kl})**\n"
            f"• **3.1 Scopus:** {int(sc.get('current') or 0):,} / {int(sc.get('target') or 290):,} เรื่อง (**{sc.get('percent', 0)}%**) — วารสาร {int(sc.get('article_count') or 0):,} · ประชุมวิชาการ {int(sc.get('proceeding_count') or 0):,}\n"
            f"• **3.2 ความร่วมมือนานาชาติ:** {int(intl.get('current') or 0):,} / {int(intl.get('target') or 80):,} เรื่อง (**{intl.get('percent', 0)}%**)\n"
            f"• **3.3 ภาคอุตสาหกรรม:** {int(ind.get('current') or 0):,} / {int(ind.get('target') or 4):,} เรื่อง (**{ind.get('percent', 0)}%**)"
        )
        speech = f"ตัวชี้วัด KPI {kl} ด้าน Scopus ทำได้ {sc.get('current', 0)} จาก {sc.get('target', 290)} เรื่อง คิดเป็นร้อยละ {sc.get('percent', 0)} ความร่วมมือนานาชาติ {intl.get('current', 0)} เรื่อง และภาคอุตสาหกรรม {ind.get('current', 0)} เรื่องครับ"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [
                {"label": "KPI 3.1 Scopus", "value": f"{sc.get('percent', 0)}%", "sub": f"{sc.get('current', 0)}/{sc.get('target', 290)}", "tone": "primary"},
                {"label": "KPI 3.2 นานาชาติ", "value": f"{intl.get('percent', 0)}%", "sub": f"{intl.get('current', 0)}/{intl.get('target', 80)}", "tone": "mint"},
                {"label": "KPI 3.3 อุตสาหกรรม", "value": f"{ind.get('percent', 0)}%", "sub": f"{ind.get('current', 0)}/{ind.get('target', 4)}", "tone": "mint"},
            ],
            "chart": {
                "type": "bar",
                "title": f"ร้อยละความสำเร็จตัวชี้วัด KPI ({kl})",
                "unit": "%",
                "data": [
                    {"label": "3.1 Scopus", "value": float(sc.get("percent") or 0), "color": "#7F91EE"},
                    {"label": "3.2 นานาชาติ", "value": float(intl.get("percent") or 0), "color": "#5EC4B2"},
                    {"label": "3.3 อุตสาหกรรม", "value": float(ind.get("percent") or 0), "color": "#3B9C8B"},
                ],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "ดูตัวชี้วัดหน้าแรก", "href": "/#kpi-section"}],
            "suggestions": ["เปรียบเทียบปี 2567 กับ 2568", "ทำรายงานสรุปผู้บริหารให้หน่อย"],
            "facts": {"kpi": kpi},
            "context": new_ctx,
            "filters_used": {"year": kpi_year, "department": "ALL"},
        }

    if any(k in low for k in ["วารสาร", "journal", "แหล่งตีพิมพ์"]):
        dash = _get_analytics(year_be, primary_dept)
        journals = dash.get("top_journals") or []
        new_ctx["intent"] = "top_journals"
        if not journals:
            return _empty_result(f"ไม่พบข้อมูลวารสารในช่วง{year_label}ครับ", f"ไม่พบข้อมูลวารสารในช่วง{year_label}ครับ", new_ctx, no_data=True)
        ans = f"**วารสารที่มีบทความตีพิมพ์มากที่สุด ({year_label}):**\n" + "\n".join(
            f"• **{j['journal_name']}** — {int(j['pub_count']):,} เรื่อง (Q1: {int(j['q1_count']):,})" for j in journals[:5]
        )
        return {
            "answer_th": ans,
            "speech_text": f"วารสารที่ตีพิมพ์มากที่สุดคือ {journals[0]['journal_name']} จำนวน {journals[0]['pub_count']} เรื่องครับ",
            "metrics": [],
            "chart": {
                "type": "horizontal_bar",
                "title": f"วารสารยอดนิยม ({year_label})",
                "unit": "เรื่อง",
                "data": [{"label": (j["journal_name"] or "")[:34], "value": int(j["pub_count"]), "note": f"Q1: {j['q1_count']}", "color": "#5EC4B2" if i < 2 else "#7F91EE"} for i, j in enumerate(journals[:8])],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "เปิดทะเบียนผลงานตีพิมพ์", "href": "/records"}],
            "suggestions": ["สำนักพิมพ์ในประเทศกับต่างประเทศมีกี่แห่ง"],
            "facts": {"top_journals": journals[:8]},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
        }

    if any(k in low for k in ["นักวิจัยต่างชาติ", "คนไทย", "ต่างชาติ", "ความร่วมมือนานาชาติ", "international collab", "thai vs foreign"]):
        dash = _get_analytics(year_be, primary_dept)
        ov = dash.get("overview") or {}
        new_ctx["intent"] = "intl_collab"
        ans = (
            f"**ภาพรวมนักวิจัยไทย–ต่างชาติและความร่วมมือนานาชาติ ({year_label})**\n"
            f"• **นักวิจัยในฐานข้อมูล:** {int(ov.get('total_researchers') or 0):,} ท่าน — ภายในคณะฯ **{int(ov.get('internal_researchers') or 0):,}** · ภายนอก/ต่างชาติ **{int(ov.get('external_researchers') or 0):,}**\n"
            f"• **บทความที่มีผู้ร่วมวิจัยต่างชาติ/ภายนอก:** {int(ov.get('international_collab_count') or 0):,} เรื่อง (**{ov.get('international_collab_rate', 0)}%** ของผลงานทั้งหมด)"
        )
        return {
            "answer_th": ans,
            "speech_text": f"มีนักวิจัยภายใน {int(ov.get('internal_researchers') or 0)} ท่าน และภายนอก {int(ov.get('external_researchers') or 0)} ท่าน โดยมีบทความร่วมมือต่างชาติ {int(ov.get('international_collab_count') or 0)} เรื่องครับ",
            "metrics": [
                {"label": "นักวิจัยภายใน", "value": f"{int(ov.get('internal_researchers') or 0):,}", "tone": "primary"},
                {"label": "ภายนอก/ต่างชาติ", "value": f"{int(ov.get('external_researchers') or 0):,}", "tone": "mint"},
                {"label": "บทความร่วมมือ", "value": f"{int(ov.get('international_collab_count') or 0):,}", "sub": f"{ov.get('international_collab_rate', 0)}%", "tone": "mint"},
            ],
            "chart": {
                "type": "donut",
                "title": "สัดส่วนนักวิจัยภายใน vs ภายนอก",
                "unit": "ท่าน",
                "data": [
                    {"label": "ภายในคณะฯ", "value": int(ov.get("internal_researchers") or 0), "color": "#7F91EE"},
                    {"label": "ภายนอก/ต่างชาติ", "value": int(ov.get("external_researchers") or 0), "color": "#5EC4B2"},
                ],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "เปิดทำเนียบนักวิจัย", "href": "/researchers"}],
            "suggestions": ["สำนักพิมพ์ในประเทศกับต่างประเทศมีกี่แห่ง"],
            "facts": {"overview": ov},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
        }

    if any(k in low for k in ["อาจารย์คนไหน", "นักวิจัยคนไหน", "ใครตีพิมพ์", "top researcher", "ผลงานเยอะ", "ผลงานมากสุด", "who has the most", "most publications"]):
        rows = _query_top_researchers(year_be, primary_dept, limit=8)
        new_ctx["intent"] = "top_researchers"
        if not rows:
            return _empty_result(f"ไม่พบข้อมูลผลงานนักวิจัยในช่วง{year_label}ครับ", f"ไม่พบข้อมูลผลงานนักวิจัยในช่วง{year_label}ครับ", new_ctx, no_data=True)
        top = rows[0]
        ans = f"นักวิจัยที่มีผลงานตีพิมพ์สูงสุด ({year_label}) คือ **{top['display_name']}** ({_clean_dept_label(top['department_name'])}) — **{top['publication_count']:,} เรื่อง** (Q1: {top['q1_count']:,} เรื่อง)"
        return {
            "answer_th": ans,
            "speech_text": f"นักวิจัยที่มีผลงานตีพิมพ์มากที่สุดคือ {top['display_name']} จำนวน {top['publication_count']} เรื่องครับ",
            "metrics": [],
            "chart": {
                "type": "horizontal_bar",
                "title": f"นักวิจัยผลงานตีพิมพ์สูงสุด ({year_label})",
                "unit": "เรื่อง",
                "data": [{"label": (r["display_name"] or "")[:28], "value": int(r["publication_count"]), "note": f"Q1: {r['q1_count']}", "color": "#7F91EE" if i == 0 else "#5EC4B2" if i < 3 else "#A7B4F3"} for i, r in enumerate(rows)],
            },
            "table": {
                "title": "อันดับนักวิจัยผลงานตีพิมพ์สูงสุด",
                "columns": ["ชื่อ-สกุล", "ภาควิชา", "บทความ", "Q1"],
                "rows": [[r["display_name"], _clean_dept_label(r["department_name"]), f"{r['publication_count']:,}", f"{r['q1_count']:,}"] for r in rows],
            },
            "alerts": [],
            "sources": [{"label": "เปิดทำเนียบนักวิจัย", "href": "/researchers"}],
            "suggestions": [f"ขอดูประวัติผลงานของ {top['display_name'].split()[0]}"],
            "facts": {"top_researchers": rows},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
        }

    if reuse_intent == "yearly_trends" or any(k in low for k in ["แนวโน้ม", "แต่ละปี", "รายปี", "ย้อนหลัง", "trend", "เติบโต", "yoy"]):
        dash = _get_analytics("ALL", primary_dept)
        pubs_y = dash.get("publications_by_year") or []
        new_ctx["intent"] = "yearly_trends"
        if not pubs_y:
            return _empty_result("ไม่พบข้อมูลแนวโน้มรายปีครับ", "ไม่พบข้อมูลแนวโน้มรายปีครับ", new_ctx, no_data=True)
        if lang == "en":
            ans = "**Yearly Publication Trend:**\n" + "\n".join(
                f"• FY **{r['year_be']}**: {int(r['total']):,} papers (Journal {int(r['journal']):,} · Proceeding {int(r['proceeding']):,} · Q1: {int(r['q1_count']):,})"
                for r in pubs_y[-5:]
            )
            speech = (
                f"The latest year {pubs_y[-1]['year_be']} has {pubs_y[-1]['total']} papers compared to {pubs_y[-2]['total']} the prior year."
                if len(pubs_y) >= 2 else f"Total {pubs_y[-1]['total']} papers."
            )
        else:
            ans = "**แนวโน้มผลงานตีพิมพ์รายปี:**\n" + "\n".join(
                f"• พ.ศ. **{r['year_be']}**: {int(r['total']):,} เรื่อง (วารสาร {int(r['journal']):,} · ประชุมวิชาการ {int(r['proceeding']):,} · Q1: {int(r['q1_count']):,})"
                for r in pubs_y[-5:]
            )
            speech = (
                f"ปีล่าสุดที่แสดงคือ พ.ศ. {pubs_y[-1]['year_be']} มี {pubs_y[-1]['total']} เรื่อง เทียบกับปีก่อน {pubs_y[-2]['total']} เรื่องครับ"
                if len(pubs_y) >= 2 else f"มี {pubs_y[-1]['total']} เรื่องครับ"
            )
        p_lbl = "Total" if lang == "en" else "ทั้งหมด"
        s_lbl = "Q1"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [],
            "chart": {
                "type": "line",
                "title": "Publication Trend by Year" if lang == "en" else "แนวโน้มผลงานตีพิมพ์รายปี",
                "unit": "papers" if lang == "en" else "เรื่อง",
                "primary_label": p_lbl,
                "secondary_label": s_lbl,
                "data": [
                    {
                        "label": str(r["year_be"]),
                        "value": int(r["total"] or 0),
                        "secondary": int(r["q1_count"] or 0),
                        "primary_label": p_lbl,
                        "secondary_label": s_lbl,
                        "note": f"Q1: {int(r['q1_count'] or 0)}",
                        "color": "#7F91EE",
                        "secondary_color": "#5EC4B2",
                    }
                    for r in pubs_y[-7:]
                ],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "ดูกราฟแนวโน้มเต็มรูปแบบ", "href": "/dashboard"}],
            "suggestions": ["เปรียบเทียบปี 2567 กับ 2568"],
            "facts": {"publications_by_year": pubs_y},
            "context": new_ctx,
            "filters_used": {"year": "ALL", "department": primary_dept or "ALL"},
        }

    if reuse_intent == "quartiles" or any(k in low for k in ["q1", "q2", "q3", "q4", "ควอไทล์", "quartile", "percentile"]):
        dash = _get_analytics(year_be, primary_dept)
        ov = dash.get("overview") or {}
        q_dist = dash.get("quartile_distribution") or []
        colors = {"Q1": "#49AD9B", "Q2": "#7F91EE", "Q3": "#E5B567", "Q4": "#C96A6A", "Unranked": "#94A3B8"}
        new_ctx["intent"] = "quartiles"
        ans = f"คุณภาพผลงานตีพิมพ์ ({year_label}): จาก **{int(ov.get('total_publications') or 0):,} เรื่อง** เป็นระดับ **Q1 จำนวน {int(ov.get('q1_count') or 0):,} เรื่อง ({ov.get('q1_rate', 0)}%)** และ **Q1–Q2 รวม {ov.get('q1_q2_rate', 0)}%**"
        return {
            "answer_th": ans,
            "speech_text": f"จากผลงาน {int(ov.get('total_publications') or 0)} เรื่อง เป็นระดับ Q1 ร้อยละ {ov.get('q1_rate', 0)} และ Q1 ถึง Q2 ร้อยละ {ov.get('q1_q2_rate', 0)} ครับ",
            "metrics": [],
            "chart": {
                "type": "donut",
                "title": f"สัดส่วน Quartile ({year_label})",
                "unit": "เรื่อง",
                "data": [{"label": r["quartile"], "value": int(r["count"]), "color": colors.get(r["quartile"], "#94A3B8")} for r in q_dist if int(r["count"]) > 0],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "กรองเฉพาะผลงาน Q1", "href": "/records?quartile=Q1"}],
            "suggestions": ["ภาควิชาไหนตีพิมพ์ Q1 มากที่สุด?"],
            "facts": {"quartiles": q_dist},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
        }

    if any(k in low for k in ["ประเภททุน", "ff", "new", "know", "basic", "phd", "postdoc", "ทุนภายใน", "ทุนภายนอก", "sci. applied", "แหล่งทุน"]):
        dash = _get_analytics(year_be, primary_dept)
        ov = dash.get("overview") or {}
        dt = dash.get("data_txt") or {}
        int_progs = dt.get("internal_programs") or []
        ext_cats = dt.get("external_categories") or []
        new_ctx["intent"] = "grant_programs"
        ans = (
            f"**สรุปประเภททุนวิจัย ({year_label})**\n"
            f"• **ทุนภายใน:** {int(ov.get('internal_projects') or 0):,} โครงการ ({_format_thb(ov.get('internal_budget'))})\n"
            f"• **ทุนภายนอก:** {int(ov.get('external_projects') or 0):,} โครงการ ({_format_thb(ov.get('external_budget'))})"
        )
        items = [
            {"label": f"ภายใน: {p['label']}", "value": int(p["count"]), "note": _format_thb(p["budget"]), "color": "#7F91EE"}
            for p in int_progs if int(p.get("count") or 0) > 0
        ] + [
            {"label": f"ภายนอก: {c['label']}", "value": int(c["count"]), "note": _format_thb(c["budget"]), "color": "#5EC4B2"}
            for c in ext_cats if int(c.get("count") or 0) > 0
        ]
        return {
            "answer_th": ans,
            "speech_text": f"ทุนภายในมี {int(ov.get('internal_projects') or 0)} โครงการ งบ {_format_thb(ov.get('internal_budget'))} ส่วนทุนภายนอกมี {int(ov.get('external_projects') or 0)} โครงการ งบ {_format_thb(ov.get('external_budget'))} ครับ",
            "metrics": [],
            "chart": {"type": "horizontal_bar", "title": f"โครงการแยกตามประเภททุน ({year_label})", "unit": "โครงการ", "data": items[:10]} if items else None,
            "table": None,
            "alerts": [],
            "sources": [{"label": "ดูทุนภายใน", "href": "/projects?source=INTERNAL"}, {"label": "ดูทุนภายนอก", "href": "/projects?source=EXTERNAL"}],
            "suggestions": ["ภาควิชาไหนได้รับทุนวิจัยมากที่สุด?"],
            "facts": {"internal_programs": int_progs, "external_categories": ext_cats},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
        }

    if reuse_intent == "department_grants" or (any(k in low for k in ["ภาควิชา", "สาขา", "หน่วยงาน", "department"]) and any(k in low for k in ["ทุน", "งบ", "เงิน", "grant", "budget"])):
        dash = _get_analytics(year_be)
        matrix = dash.get("department_matrix") or []
        by_count = any(k in low for k in ["กี่โครงการ", "จำนวนโครงการ", "โครงการมากสุด", "most projects"])
        ranked = sorted(matrix, key=lambda r: (int(r.get("project_count") or 0), float(r.get("total_budget") or 0)) if by_count else (float(r.get("total_budget") or 0), int(r.get("project_count") or 0)), reverse=True)
        if year_be != "ALL" and sum(int(r.get("project_count") or 0) for r in ranked) == 0:
            return _empty_result(
                f"ไม่พบข้อมูลโครงการทุนวิจัยในปี {year_be} ครับ",
                f"ไม่พบข้อมูลโครงการทุนวิจัยในปี {year_be} ครับ",
                new_ctx,
                suggestions=["ภาควิชาไหนได้รับทุนวิจัยมากที่สุด รวมทุกปี"],
                no_data=True,
            )
        top = ranked[0]
        new_ctx["intent"] = "department_grants"
        ans = f"สำหรับ**{year_label}** หน่วยงานที่ได้รับทุนวิจัยสูงสุดคือ **{_clean_dept_label(top['department'])} ({top['code']})** — **{int(top['project_count']):,} โครงการ** งบรวม **{_format_thb(top['total_budget'])}**"
        speech = f"สำหรับ{year_label} ภาควิชา{_clean_dept_label(top['department'])} ได้รับทุนวิจัยมากที่สุด {int(top['project_count'])} โครงการ งบประมาณรวม {_format_thb(top['total_budget'])} ครับ"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [],
            "chart": {
                "type": "horizontal_bar",
                "title": f"งบประมาณทุนวิจัยรายหน่วยงาน ({year_label})",
                "unit": "ล้านบาท",
                "data": [{"label": f"{r['code']} · {_clean_dept_label(r['department'])}", "value": round(float(r["total_budget"] or 0) / 1_000_000, 2), "note": f"{r['project_count']} โครงการ", "color": "#7F91EE" if i == 0 else "#5EC4B2" if i == 1 else "#94A3B8"} for i, r in enumerate(ranked[:8])],
            },
            "table": {
                "title": f"อันดับทุนวิจัย 8 หน่วยงาน ({year_label})",
                "columns": ["หน่วยงาน", "โครงการ", "งบ (บาท)"],
                "rows": [[f"{r['code']} - {_clean_dept_label(r['department'])}", f"{int(r['project_count']):,}", f"{float(r['total_budget'] or 0):,.0f}"] for r in ranked[:8]],
            },
            "alerts": [],
            "sources": [{"label": "ดูหน้าทุนวิจัย", "href": "/projects"}, {"label": "เปรียบเทียบในแดชบอร์ด", "href": "/dashboard"}],
            "suggestions": ["เปรียบเทียบ IC กับ MA", "แล้วปี 2568 ล่ะ?"],
            "facts": {"department_grants": ranked[:8]},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": "ALL"},
        }

    if reuse_intent == "department_pubs" or any(k in low for k in ["ภาควิชา", "สาขา", "หน่วยงาน", "department"]):
        dash = _get_analytics(year_be)
        matrix = dash.get("department_matrix") or []
        by_q1 = "q1" in low
        ranked = sorted(matrix, key=lambda r: (int(r.get("q1_count") or 0), int(r.get("publication_count") or 0)) if by_q1 else (int(r.get("publication_count") or 0), int(r.get("q1_count") or 0)), reverse=True)
        top = ranked[0]
        new_ctx["intent"] = "department_pubs"
        ans = f"สำหรับ**{year_label}** หน่วยงานที่มีผลงาน{'ระดับ Q1 ' if by_q1 else ''}มากที่สุดคือ **{_clean_dept_label(top['department'])} ({top['code']})** — **{int(top['publication_count']):,} เรื่อง** (Q1: **{int(top['q1_count']):,} เรื่อง**, {top['q1_rate']}%)"
        speech = f"สำหรับ{year_label} ภาควิชา{_clean_dept_label(top['department'])} มีผลงานตีพิมพ์มากที่สุด {int(top['publication_count'])} เรื่อง เป็นระดับ Q1 จำนวน {int(top['q1_count'])} เรื่องครับ"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [],
            "chart": {
                "type": "horizontal_bar",
                "title": f"{'ผลงาน Q1' if by_q1 else 'ผลงานตีพิมพ์'}รายหน่วยงาน ({year_label})",
                "unit": "เรื่อง",
                "data": [{"label": f"{r['code']} · {_clean_dept_label(r['department'])}", "value": int(r["q1_count"] if by_q1 else r["publication_count"]), "note": f"ทั้งหมด {r['publication_count']}" if by_q1 else f"Q1: {r['q1_count']}", "color": "#5EC4B2" if by_q1 and i == 0 else "#7F91EE" if i == 0 else "#A7B4F3"} for i, r in enumerate(ranked[:8])],
            },
            "table": {
                "title": f"ผลงานตีพิมพ์ 8 หน่วยงาน ({year_label})",
                "columns": ["หน่วยงาน", "บทความ", "Q1", "นักวิจัย"],
                "rows": [[f"{r['code']} - {_clean_dept_label(r['department'])}", f"{int(r['publication_count']):,}", f"{int(r['q1_count']):,}", f"{int(r['researcher_count']):,}"] for r in ranked[:8]],
            },
            "alerts": [],
            "sources": [{"label": "ดูทะเบียนผลงานตีพิมพ์", "href": "/records"}],
            "suggestions": ["เปรียบเทียบ MA กับ CS", "แล้วปี 2568 ล่ะ?"],
            "facts": {"department_pubs": ranked[:8]},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": "ALL"},
        }

    # --- H. RESEARCHER PROFILE LOOKUP ---
    is_explicit_topic = any(k in low for k in [
        "มีบทความเกี่ยวกับ", "มีบทความที่เกี่ยวกับ", "บทความเกี่ยวกับ",
        "มีงานวิจัยเกี่ยวกับ", "งานวิจัยเกี่ยวกับ", "มีโครงการเกี่ยวกับ", "โครงการเกี่ยวกับ",
        "มีข้อมูลเกี่ยวกับ", "หัวข้อ", "เกี่ยวกับเรื่อง", "papers about", "articles about", "research on",
    ])
    matched_person = None if is_explicit_topic else _find_matching_researcher(message)
    if matched_person:
        profile = _get_researcher_profile(matched_person["id"], year_be)
        person = profile.get("person") or {}
        ps = profile.get("pub_stats") or {}
        recent = profile.get("recent_pubs") or []
        projs = profile.get("projects") or []
        full_name = f"{person.get('academic_position') or ''} {person.get('full_name_th') or person.get('full_name_en') or ''}".strip()
        new_ctx["intent"] = "researcher_profile"
        new_ctx["researcher_id"] = person.get("id")
        if int(ps.get("total_pubs") or 0) == 0 and not projs:
            return _empty_result(
                f"พบชื่อ **{full_name}** ({_clean_dept_label(person.get('department_name'))}) แต่ไม่พบผลงานตีพิมพ์หรือโครงการในช่วง{year_label}ครับ",
                f"พบชื่อ {full_name} แต่ไม่พบผลงานในช่วง{year_label}ครับ",
                new_ctx,
                no_data=True,
            )
        ans = (
            f"**ข้อมูลนักวิจัย: {full_name}** ({_clean_dept_label(person.get('department_name'))} · {year_label})\n"
            f"• **ผลงานตีพิมพ์:** {int(ps.get('total_pubs') or 0):,} เรื่อง (Q1: {int(ps.get('q1') or 0):,} · Q2: {int(ps.get('q2') or 0):,} · Q3: {int(ps.get('q3') or 0):,} · Q4: {int(ps.get('q4') or 0):,})\n"
            f"• **โครงการทุนวิจัยที่เกี่ยวข้อง:** {len(projs):,} โครงการ"
        )
        speech = f"{full_name} สังกัด{_clean_dept_label(person.get('department_name'))} มีผลงานตีพิมพ์ {int(ps.get('total_pubs') or 0)} เรื่อง เป็นระดับ Q1 {int(ps.get('q1') or 0)} เรื่อง และมีโครงการทุนวิจัย {len(projs)} โครงการครับ"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [
                {"label": "บทความ", "value": f"{int(ps.get('total_pubs') or 0):,}", "tone": "primary"},
                {"label": "Tier Q1", "value": f"{int(ps.get('q1') or 0):,}", "tone": "mint"},
                {"label": "ทุนวิจัย", "value": f"{len(projs):,}", "tone": "primary"},
            ],
            "chart": {
                "type": "donut",
                "title": f"สัดส่วน Quartile — {person.get('full_name_th') or full_name}",
                "unit": "เรื่อง",
                "data": [
                    {"label": k, "value": int(ps.get(k.lower()) or 0), "color": c}
                    for k, c in [("Q1", "#49AD9B"), ("Q2", "#7F91EE"), ("Q3", "#E5B567"), ("Q4", "#C96A6A")]
                    if int(ps.get(k.lower()) or 0) > 0
                ],
            } if int(ps.get("total_pubs") or 0) > 0 else None,
            "table": {
                "title": "ผลงานตีพิมพ์ล่าสุด",
                "columns": ["ปี", "Q", "ชื่อบทความ"],
                "rows": [[(r["year_ce"] + 543) if r.get("year_ce") else "-", r.get("quartile") or "-", (r.get("title") or "-")[:60]] for r in recent],
            } if recent else None,
            "alerts": [],
            "sources": [{"label": "ดูโปรไฟล์ในทำเนียบนักวิจัย", "href": f"/researchers?search={quote(person.get('full_name_th') or full_name)}"}],
            "suggestions": ["อาจารย์คนไหนตีพิมพ์มากที่สุด?"],
            "facts": profile,
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": person.get("department_name") or "ALL"},
        }

    # --- I. GENERAL OVERVIEW (ONLY when explicitly asked!) ---
    if reuse_intent == "faculty_overview" or any(k in low for k in ["ภาพรวม", "ทั้งหมด", "สรุปทั้งคณะ", "overview", "summary", "กี่เรื่อง", "กี่โครงการ", "งบรวม"]):
        dash = _get_analytics(year_be, primary_dept)
        ov = dash.get("overview") or {}
        new_ctx["intent"] = "faculty_overview"
        ans = (
            f"**ภาพรวมงานวิจัยคณะวิทยาศาสตร์ประยุกต์ ({year_label})**\n"
            f"• **ผลงานตีพิมพ์:** {int(ov.get('total_publications') or 0):,} เรื่อง (Q1: {int(ov.get('q1_count') or 0):,} / {ov.get('q1_rate', 0)}%)\n"
            f"• **โครงการทุนวิจัย:** {int(ov.get('total_projects') or 0):,} โครงการ (งบรวม **{_format_thb(ov.get('total_budget'))}**)\n"
            f"• **นักวิจัย:** {int(ov.get('total_researchers') or 0):,} ท่าน (ภายใน {int(ov.get('internal_researchers') or 0):,} · ภายนอก {int(ov.get('external_researchers') or 0):,})"
        )
        speech = f"ภาพรวม{year_label} มีผลงานตีพิมพ์ {int(ov.get('total_publications') or 0)} เรื่อง โครงการทุนวิจัย {int(ov.get('total_projects') or 0)} โครงการ งบประมาณรวม {_format_thb(ov.get('total_budget'))} ครับ"
        return {
            "answer_th": ans,
            "speech_text": speech,
            "metrics": [
                {"label": "บทความ", "value": f"{int(ov.get('total_publications') or 0):,}", "sub": f"Q1 {ov.get('q1_rate', 0)}%", "tone": "primary"},
                {"label": "ทุนวิจัย", "value": f"{int(ov.get('total_projects') or 0):,}", "sub": f"ปิด {ov.get('closure_rate_pct', 0)}%", "tone": "mint"},
                {"label": "งบรวม", "value": _format_thb(ov.get("total_budget")), "tone": "primary"},
                {"label": "เลยกำหนด", "value": f"{int(ov.get('overdue_projects') or 0):,}", "tone": "crimson"},
            ],
            "chart": {
                "type": "bar",
                "title": f"ภาพรวมข้อมูล ({year_label})",
                "unit": "รายการ",
                "data": [
                    {"label": "บทความ", "value": int(ov.get("total_publications") or 0), "color": "#7F91EE"},
                    {"label": "ทุนวิจัย", "value": int(ov.get("total_projects") or 0), "color": "#5EC4B2"},
                    {"label": "Q1", "value": int(ov.get("q1_count") or 0), "color": "#3B9C8B"},
                ],
            },
            "table": None,
            "alerts": [],
            "sources": [{"label": "เปิดแดชบอร์ดภาพรวม", "href": "/dashboard"}],
            "suggestions": ["ทำรายงานสรุปผู้บริหารให้หน่อย", "เปรียบเทียบวิทยาการคอมพิวเตอร์กับคณิตศาสตร์"],
            "facts": {"overview": ov},
            "context": new_ctx,
            "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
        }

    # --- J. FREE-FORM TOPIC / KEYWORD SEARCH (NO FAKE FALLBACK OVERVIEW!) ---
    topic = _extract_topic_terms(message)
    if topic:
        found = _search_topic_records(topic, year_be, primary_dept, limit=6)
        if found["total_pubs"] > 0 or found["total_projects"] > 0:
            new_ctx["intent"] = "topic_search"
            new_ctx["topic"] = topic
            expanded = [str(x) for x in (found.get("expanded_terms") or []) if str(x).strip().lower() != topic.strip().lower()]
            method_label = found.get("method") or "concept_expanded"
            if lang == "en":
                ans = f"Found records related to **\"{topic}\"** ({year_label}): **{found['total_pubs']:,} publications** and **{found['total_projects']:,} research projects**."
                if expanded:
                    ans += f"\n• Cross-language terms searched: {', '.join(expanded[:5])}"
                speech = f"Found {found['total_pubs']} publications and {found['total_projects']} research projects related to {topic}."
            else:
                ans = f"พบข้อมูลที่เกี่ยวข้องกับ **“{topic}”** ({year_label}): ผลงานตีพิมพ์ **{found['total_pubs']:,} เรื่อง** และโครงการทุนวิจัย **{found['total_projects']:,} โครงการ**"
                if expanded:
                    ans += f"\n• ค้นหาข้ามภาษาเพิ่มเติมด้วย: {', '.join(expanded[:5])}"
                speech = f"พบผลงานตีพิมพ์เกี่ยวกับ {topic} จำนวน {found['total_pubs']} เรื่อง และโครงการทุนวิจัย {found['total_projects']} โครงการครับ"
            rows = [
                ["บทความ", r.get("quartile") or "-", (r.get("title") or "-")[:58]]
                for r in found["publications"]
            ] + [
                ["ทุนวิจัย", r.get("project_code") or "-", (r.get("title_th") or "-")[:58]]
                for r in found["projects"][:4]
            ]
            return {
                "answer_th": ans,
                "speech_text": speech,
                "metrics": [
                    {"label": "บทความที่พบ", "value": f"{found['total_pubs']:,}", "sub": method_label, "tone": "primary"},
                    {"label": "ทุนวิจัยที่พบ", "value": f"{found['total_projects']:,}", "tone": "mint"},
                ],
                "chart": None,
                "table": {"title": f"ผลค้นหาสำหรับ “{topic}”", "columns": ["ประเภท", "Q/รหัส", "ชื่อเรื่อง"], "rows": rows},
                "alerts": [],
                "sources": [
                    {"label": f"ดูบทความ “{topic}”", "href": f"/records?search={quote(topic)}"},
                    {"label": f"ดูทุน “{topic}”", "href": f"/projects?q={quote(topic)}"},
                ],
                "suggestions": ["ทำรายงานสรุปผู้บริหารให้หน่อย"],
                "facts": found,
                "context": new_ctx,
                "filters_used": {"year": year_be, "department": primary_dept or "ALL"},
            }

        # Literally NO matching record -> reply honestly & concisely!
        return _empty_result(
            f"ไม่พบข้อมูลเกี่ยวกับ **“{topic}”** ในฐานข้อมูลงานวิจัยของคณะฯ ครับ"
            if lang == "th"
            else f"No matching records found for **\"{topic}\"** in the faculty research database.",
            f"ไม่พบข้อมูลเกี่ยวกับ {topic} ในระบบครับ" if lang == "th" else f"No matching records found for {topic}.",
            new_ctx,
            suggestions=[
                "ทำรายงานสรุปผู้บริหารให้หน่อย",
                "ปีนี้ภาควิชาไหนได้รับทุนวิจัยมากที่สุด?",
                "ภาควิชาไหนมีผลงานตีพิมพ์มากที่สุด?",
            ],
            no_data=True,
        )

    return _empty_result(
        "ยังไม่พบข้อมูลที่ตรงกับคำถามนี้ครับ ลองระบุให้ชัดขึ้น เช่น ชื่อภาควิชา ปี พ.ศ. ชื่ออาจารย์ หรือหัวข้องานวิจัยที่ต้องการค้นหาครับ",
        "ยังไม่พบข้อมูลที่ตรงกับคำถามนี้ครับ ลองระบุชื่อภาควิชาหรือปีที่ต้องการครับ",
        new_ctx,
        suggestions=[
            "ทำรายงานสรุปผู้บริหารปี 2569 ให้หน่อย",
            "เปรียบเทียบวิทยาการคอมพิวเตอร์กับคณิตศาสตร์",
            "มีบทความเกี่ยวกับ Machine Learning บ้างไหม",
        ],
        no_data=True,
    )


# ============================================================================
# GEMINI FUNCTION CALLING AGENT (Read-Only Tools, Max 3 Rounds + Safe Fallback)
# ============================================================================

def _resolve_dept_name(dept_input: str | None) -> str | None:
    raw = str(dept_input or "").strip()
    if not raw or raw.upper() == "ALL":
        return None
    dash = _get_analytics("ALL")
    available = (dash.get("filters") or {}).get("available_departments") or []
    if raw in available:
        return raw
    matches = _extract_departments(raw, available)
    if matches:
        return matches[0]
    low = raw.lower()
    for dept in available:
        if low in dept.lower():
            return dept
    return raw


def _tool_get_faculty_overview(year_be: str = "ALL", dept_name: str = "ALL") -> dict[str, Any]:
    resolved = _resolve_dept_name(dept_name)
    dash = _get_analytics(str(year_be or "ALL"), resolved)
    return {"year_be": year_be or "ALL", "department": resolved or "ALL", "overview": dash.get("overview") or {}}


def _tool_compare_departments(departments: list[str] | None = None, year_be: str = "ALL") -> dict[str, Any]:
    dash = _get_analytics(str(year_be or "ALL"))
    available = (dash.get("filters") or {}).get("available_departments") or []
    matrix = dash.get("department_matrix") or []
    targets: list[str] = []
    for item in (departments or []):
        for match in _extract_departments(str(item), available):
            if match not in targets:
                targets.append(match)
        if item in available and item not in targets:
            targets.append(str(item))
    chosen = [r for r in matrix if r.get("department") in targets] if targets else matrix[:8]
    return {"year_be": year_be or "ALL", "departments": chosen}


def _tool_compare_years(years: list[str] | None = None, dept_name: str = "ALL") -> dict[str, Any]:
    resolved = _resolve_dept_name(dept_name)
    out = []
    for y in list(years or ["2567", "2568"])[:5]:
        ys = str(y).strip()
        if ys.isdigit() and 2000 <= int(ys) <= 2100:
            ys = str(int(ys) + 543)
        dy = _get_analytics(ys, resolved)
        ov = dy.get("overview") or {}
        out.append({
            "year_be": ys,
            "total_publications": int(ov.get("total_publications") or 0),
            "q1_count": int(ov.get("q1_count") or 0),
            "q1_rate": float(ov.get("q1_rate") or 0),
            "total_projects": int(ov.get("total_projects") or 0),
            "total_budget": float(ov.get("total_budget") or 0),
        })
    return {"department": resolved or "ALL", "years": out}


def _tool_get_kpi_status(year_be: str = "2569") -> dict[str, Any]:
    yr = str(year_be or "2569").strip() or "2569"
    return {"year_be": yr, "kpi": _internal_get(f"/api/kpi/stats?year={quote(yr)}") or {}}


def _tool_get_department_grants(year_be: str = "ALL") -> dict[str, Any]:
    dash = _get_analytics(str(year_be or "ALL"))
    matrix = sorted(
        dash.get("department_matrix") or [],
        key=lambda r: (float(r.get("total_budget") or 0), int(r.get("project_count") or 0)),
        reverse=True,
    )
    return {"year_be": year_be or "ALL", "departments": matrix[:8]}


def _tool_get_department_publications(year_be: str = "ALL", by_q1: bool = False) -> dict[str, Any]:
    dash = _get_analytics(str(year_be or "ALL"))
    matrix = sorted(
        dash.get("department_matrix") or [],
        key=lambda r: (int(r.get("q1_count") or 0), int(r.get("publication_count") or 0))
        if by_q1 else (int(r.get("publication_count") or 0), int(r.get("q1_count") or 0)),
        reverse=True,
    )
    return {"year_be": year_be or "ALL", "by_q1": bool(by_q1), "departments": matrix[:8]}


def _tool_get_overdue_projects(year_be: str = "ALL", limit: int = 8) -> dict[str, Any]:
    lim = max(1, min(20, int(limit or 8)))
    ext = _internal_get(f"/api/projects?status_group=EXTENDED&limit={lim}") or {}
    ov = (_get_analytics(str(year_be or "ALL"))).get("overview") or {}
    items = [
        {
            "id": p.get("id"),
            "project_code": p.get("project_code"),
            "title_th": p.get("title_th"),
            "department_name": p.get("department_name"),
            "deadline_alert_text": p.get("deadline_alert_text"),
        }
        for p in (ext.get("data") or [])[:lim]
    ]
    return {
        "year_be": year_be or "ALL",
        "overdue_total": int(ov.get("overdue_projects") or 0),
        "extended_total": int(ext.get("total") or len(items)),
        "items": items,
    }


def _tool_get_researcher_profile(name_query: str = "", year_be: str = "ALL") -> dict[str, Any]:
    q = str(name_query or "").strip()
    if not q:
        return {"found": False}
    person = _find_matching_researcher(q)
    if not person:
        return {"found": False, "query": q}
    profile = _get_researcher_profile(int(person["id"]), str(year_be or "ALL"))
    return {"found": True, **profile}


def _tool_search_semantic_records(query: str = "", year_be: str = "ALL", dept_name: str = "ALL", limit: int = 8) -> dict[str, Any]:
    q = str(query or "").strip()
    if not q:
        return {"publications": [], "projects": [], "total_pubs": 0, "total_projects": 0}
    resolved = _resolve_dept_name(dept_name)
    lim = max(1, min(15, int(limit or 8)))
    return _search_topic_records(q, str(year_be or "ALL"), resolved, limit=lim)


def _tool_get_yearly_trends(dept_name: str = "ALL") -> dict[str, Any]:
    resolved = _resolve_dept_name(dept_name)
    dash = _get_analytics("ALL", resolved)
    return {"department": resolved or "ALL", "publications_by_year": (dash.get("publications_by_year") or [])[-10:]}


_GEMINI_TOOL_HANDLERS: dict[str, Callable[..., dict[str, Any]]] = {
    "get_faculty_overview": _tool_get_faculty_overview,
    "compare_departments": _tool_compare_departments,
    "compare_years": _tool_compare_years,
    "get_kpi_status": _tool_get_kpi_status,
    "get_department_grants": _tool_get_department_grants,
    "get_department_publications": _tool_get_department_publications,
    "get_overdue_projects": _tool_get_overdue_projects,
    "get_researcher_profile": _tool_get_researcher_profile,
    "search_semantic_records": _tool_search_semantic_records,
    "get_yearly_trends": _tool_get_yearly_trends,
}


def _proto_args_to_dict(val: Any) -> Any:
    """Recursively convert Gemini protobuf map/repeated containers into plain Python values."""
    if val is None or isinstance(val, (str, int, float, bool)):
        return val
    if hasattr(val, "items"):
        return {str(k): _proto_args_to_dict(v) for k, v in val.items()}
    if hasattr(val, "__iter__"):
        return [_proto_args_to_dict(v) for v in val]
    return val


def _build_gemini_tools(genai: Any) -> list[Any]:
    protos = genai.protos
    T = protos.Type
    S = protos.Schema
    FD = protos.FunctionDeclaration

    def obj(props: dict[str, Any], required: list[str] | None = None) -> Any:
        return S(type=T.OBJECT, properties=props, required=required or [])

    decls = [
        FD(
            name="get_faculty_overview",
            description="Get overall publications, Q1 rate, projects, budget, overdue count, and researcher counts for a Buddhist year (e.g. '2568', '2569', or 'ALL') and optional department.",
            parameters=obj({"year_be": S(type=T.STRING), "dept_name": S(type=T.STRING)}),
        ),
        FD(
            name="compare_departments",
            description="Compare two or more KMUTNB Applied Science departments (codes like CS, MA, IC, BT, IMI, AS, AFET, DO or Thai/English names) on publications, Q1, projects, budget, and overdue count.",
            parameters=obj({"departments": S(type=T.ARRAY, items=S(type=T.STRING)), "year_be": S(type=T.STRING)}, required=["departments"]),
        ),
        FD(
            name="compare_years",
            description="Compare metrics across two or more Buddhist years (e.g. ['2567', '2568']).",
            parameters=obj({"years": S(type=T.ARRAY, items=S(type=T.STRING)), "dept_name": S(type=T.STRING)}, required=["years"]),
        ),
        FD(
            name="get_kpi_status",
            description="Get KPI 3.1 (Scopus), 3.2 (International), and 3.3 (Industry) progress vs plan targets for a Buddhist year.",
            parameters=obj({"year_be": S(type=T.STRING)}),
        ),
        FD(
            name="get_department_grants",
            description="Rank all 8 departments by grant budget and project count.",
            parameters=obj({"year_be": S(type=T.STRING)}),
        ),
        FD(
            name="get_department_publications",
            description="Rank all 8 departments by publications (or Q1 count when by_q1=true).",
            parameters=obj({"year_be": S(type=T.STRING), "by_q1": S(type=T.BOOLEAN)}),
        ),
        FD(
            name="get_overdue_projects",
            description="Get overdue and extended research projects requiring deadline follow-up.",
            parameters=obj({"year_be": S(type=T.STRING), "limit": S(type=T.INTEGER)}),
        ),
        FD(
            name="get_researcher_profile",
            description="Look up a researcher's publication counts, quartiles, recent papers, and grant projects by Thai or English name.",
            parameters=obj({"name_query": S(type=T.STRING), "year_be": S(type=T.STRING)}, required=["name_query"]),
        ),
        FD(
            name="search_semantic_records",
            description="Cross-language (Thai <-> English) semantic and concept-expanded search for publications and research projects by topic or keyword.",
            parameters=obj({"query": S(type=T.STRING), "year_be": S(type=T.STRING), "dept_name": S(type=T.STRING), "limit": S(type=T.INTEGER)}, required=["query"]),
        ),
        FD(
            name="get_yearly_trends",
            description="Get multi-year publication trend (total, journal, proceeding, Q1 count) optionally filtered by department.",
            parameters=obj({"dept_name": S(type=T.STRING)}),
        ),
    ]
    return [protos.Tool(function_declarations=decls)]


def _parse_gemini_json_or_text(raw: str) -> dict[str, str]:
    txt = (raw or "").strip()
    if not txt:
        return {"answer": "", "speech": ""}
    # Strip optional markdown code fences around JSON
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", txt, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            ans = str(parsed.get("answer") or "").strip()
            sp = str(parsed.get("speech") or "").strip()
            if ans:
                return {"answer": ans, "speech": sp or _clean_speech_text(ans, 280)}
    except (json.JSONDecodeError, TypeError, ValueError):
        pass
    return {"answer": txt, "speech": _clean_speech_text(txt, 280)}


def _call_gemini_grounded(
    question: str,
    grounded_facts: dict[str, Any] | None = None,
    history: list[dict[str, str]] | None = None,
    language: str = "th",
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Multi-step Gemini Function Calling agent over read-only PostgreSQL tools (max 3 rounds)."""
    import google.generativeai as genai  # type: ignore

    genai.configure(api_key=_gemini_key())
    lang_note = (
        "Respond concisely in clear English."
        if language == "en"
        else "ตอบกระชับ ตรงประเด็น เป็นภาษาไทยสุภาพแบบผู้ช่วยวิเคราะห์ข้อมูลผู้บริหาร (ใช้ศัพท์อังกฤษทางวิชาการได้ตามเหมาะสม)"
    )
    system_instruction = (
        "คุณคือ AI Assistant in Business Intelligence ของคณะวิทยาศาสตร์ประยุกต์ มจพ.\n"
        f"{lang_note}\n"
        "กฎเหล็ก:\n"
        "1. เรียกใช้ tools เพื่อดึงข้อมูลจริงจากฐานข้อมูล และใช้เฉพาะผลลัพธ์จาก tool เท่านั้น ห้ามแต่งหรือเดาตัวเลขเด็ดขาด\n"
        "2. ถ้าไม่พบข้อมูลจาก tool หรือไม่มีข้อมูลในระบบ ให้ตอบตรงๆ ว่าไม่มีข้อมูล\n"
        "3. ตอบตรงคำถามทันที ไม่เกริ่นยืดยาว ใช้ bullet (•) และตัวหนา (**...**) เมื่อจำเป็น\n"
        "4. เมื่อสรุปคำตอบสุดท้าย ให้ส่งกลับ JSON รูปแบบ {\"answer\": \"...\", \"speech\": \"สรุปสั้น 1-2 ประโยคสำหรับอ่านออกเสียง\"}"
    )
    model = genai.GenerativeModel(
        model_name=_gemini_model(),
        system_instruction=system_instruction,
        tools=_build_gemini_tools(genai),
    )
    chat = model.start_chat(enable_automatic_function_calling=False)
    hist_txt = "\n".join(
        f"{'U' if h.get('role') == 'user' else 'A'}: {str(h.get('content') or '')[:260]}"
        for h in (history or [])[-4:]
    )
    ctx_txt = json.dumps(context or {}, ensure_ascii=False, default=str)[:800]
    hint_facts = ""
    if grounded_facts:
        hint_facts = f"\n\nPRELOADED_CONTEXT_JSON (optional reference, call tools to verify/expand if needed):\n{json.dumps(grounded_facts, ensure_ascii=False, default=str)[:6000]}"

    prompt = (
        f"ประวัติสนทนา:\n{hist_txt}\n\n"
        f"บริบทปัจจุบัน: {ctx_txt}\n"
        f"คำถามล่าสุด: {question}{hint_facts}"
    )
    response = chat.send_message(prompt)
    tools_called: list[str] = []

    for _round in range(MAX_GEMINI_TOOL_ROUNDS):
        parts = []
        if getattr(response, "candidates", None) and response.candidates[0].content:
            parts = list(response.candidates[0].content.parts or [])
        fn_calls = [
            p.function_call
            for p in parts
            if getattr(p, "function_call", None) and getattr(p.function_call, "name", "")
        ]
        if not fn_calls:
            break
        response_parts = []
        for fc in fn_calls:
            fn_name = str(fc.name)
            fn_args = _proto_args_to_dict(fc.args)
            if not isinstance(fn_args, dict):
                fn_args = {}
            handler = _GEMINI_TOOL_HANDLERS.get(fn_name)
            if handler is None:
                tool_out: dict[str, Any] = {"error": f"Unknown tool: {fn_name}"}
            else:
                try:
                    tool_out = handler(**fn_args)
                except Exception as tool_err:
                    logger.warning("Gemini tool %s failed: %s", fn_name, tool_err)
                    tool_out = {"error": str(tool_err)}
            tools_called.append(fn_name)
            safe_out = json.loads(json.dumps(tool_out, ensure_ascii=False, default=str))
            response_parts.append(
                genai.protos.Part(
                    function_response=genai.protos.FunctionResponse(
                        name=fn_name,
                        response={"result": safe_out},
                    )
                )
            )
        response = chat.send_message(response_parts)

    raw_text = ""
    try:
        raw_text = (getattr(response, "text", None) or "").strip()
    except Exception:
        if getattr(response, "candidates", None) and response.candidates[0].content:
            text_chunks = [
                str(p.text)
                for p in (response.candidates[0].content.parts or [])
                if getattr(p, "text", None)
            ]
            raw_text = "\n".join(text_chunks).strip()
    parsed = _parse_gemini_json_or_text(raw_text)
    parsed["tools_called"] = tools_called
    return parsed


# ============================================================================
# API ROUTES
# ============================================================================

@ai_bp.route("/status", methods=["GET"])
def ai_status():
    has_gemini = bool(_gemini_key())
    voice_status = get_voice_status()
    try:
        semantic_status = get_semantic_status()
    except Exception as e:
        logger.warning("get_semantic_status failed: %s", e)
        semantic_status = {
            "pgvector_available": False,
            "embeddings_count": 0,
            "gemini_embedding_configured": False,
            "concept_clusters": 0,
        }
    return jsonify({
        "llm_mode": "gemini" if has_gemini else "local_rag",
        "llm_model": _gemini_model() if has_gemini else "smart-grounded-rag-v3",
        "gemini_configured": has_gemini,
        "voice_stt_mode": voice_status.get("voice_stt_mode", "browser_speech"),
        "voice_tts_mode": voice_status.get("voice_tts_mode", "browser_speech"),
        "elevenlabs_configured": bool(voice_status.get("elevenlabs_configured")),
        "edge_tts_available": bool(voice_status.get("edge_tts_available")),
        "tts_model": voice_status.get("tts_model", "browser_speech"),
        "tts_voices": voice_status.get("tts_voices", {}),
        "semantic": semantic_status,
        "role_gate": "open_preview",
        "rate_limits": {
            "chat_per_min": CHAT_RATE_LIMIT,
            "speak_per_min": SPEAK_RATE_LIMIT,
        },
    })


@ai_bp.route("/embeddings/sync", methods=["POST"])
def ai_embeddings_sync():
    body = request.get_json(silent=True) or {}
    raw_limit = body.get("limit", 100)
    try:
        limit = max(1, min(500, int(raw_limit)))
    except (TypeError, ValueError):
        limit = 100
    try:
        result = sync_embeddings_batch(limit=limit)
        return jsonify(result)
    except Exception as e:
        logger.warning("Embeddings sync error: %s", e)
        return jsonify({"synced": 0, "error": "ไม่สามารถซิงก์ embeddings ได้ในขณะนี้"}), 500


@ai_bp.route("/chat", methods=["POST"])
def ai_chat():
    allowed, retry_after = _check_rate_limit("chat", _client_ip(), CHAT_RATE_LIMIT)
    if not allowed:
        resp = jsonify({
            "error": f"ส่งคำถามถี่เกินไป กรุณารอ {retry_after} วินาทีแล้วลองใหม่อีกครั้ง (จำกัด {CHAT_RATE_LIMIT} ครั้ง/นาที)",
            "retry_after_sec": retry_after,
        })
        resp.status_code = 429
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    t0 = time.monotonic()
    body = request.get_json(silent=True) or {}
    message = str(body.get("message") or "").strip()
    if not message:
        return jsonify({"error": "กรุณากรอกคำถามที่ต้องการสอบถาม"}), 400
    if len(message) > 800:
        return jsonify({"error": "คำถามยาวเกินกำหนด (ไม่เกิน 800 ตัวอักษร)"}), 400

    fallback_year = str(body.get("year") or "ALL").strip()
    fallback_dept = str(body.get("department") or "ALL").strip()
    session_id = str(body.get("session_id") or "").strip() or None
    ui_lang = str(body.get("language") or "th").strip().lower()
    lang = _detect_reply_lang(message, ui_lang)
    history = body.get("history") if isinstance(body.get("history"), list) else []
    prev_context = body.get("context") if isinstance(body.get("context"), dict) else {}

    try:
        grounded = _plan_and_execute(message, fallback_year, fallback_dept, prev_context, lang)
    except Exception as e:
        logger.error("AI RAG planner error: %s", e, exc_info=True)
        return jsonify({"error": "ไม่สามารถดึงข้อมูลจากฐานข้อมูลได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง"}), 500

    mode = "local_rag"
    notice: str | None = None
    answer_text = grounded["answer_th"]
    speech_text = grounded["speech_text"] or _clean_speech_text(answer_text, 280)
    tools_called: list[str] = []

    skip_gemini = _is_greeting_or_help(message) or _is_out_of_scope(message)
    if _gemini_key() and not skip_gemini:
        try:
            g = _call_gemini_grounded(
                message,
                grounded["facts"] if not grounded["facts"].get("no_data") else None,
                history,
                language=lang,
                context=grounded["context"],
            )
            if g.get("answer"):
                answer_text = g["answer"]
            if g.get("speech"):
                speech_text = g["speech"]
            tools_called = list(g.get("tools_called") or [])
            mode = "gemini_fc" if tools_called else "gemini_rag"
        except Exception as e:
            logger.warning("Gemini API unavailable (%s); using grounded local answer.", e)
            mode = "local_rag_fallback"
            notice = "เชื่อมต่อ Gemini API ไม่สำเร็จชั่วคราว จึงแสดงสรุปตรงจากฐานข้อมูลแทนครับ"

    latency_ms = int((time.monotonic() - t0) * 1000)
    intent_name = str(
        (grounded.get("context") or {}).get("intent")
        or (tools_called[-1] if tools_called else "")
        or ("no_data" if grounded["facts"].get("no_data") else "chat")
    )
    _log_chat_interaction(
        session_id=session_id,
        question=message,
        answer=answer_text,
        intent=intent_name,
        mode=mode,
        filters_used=grounded["filters_used"],
        latency_ms=latency_ms,
    )

    return jsonify({
        "answer": answer_text,
        "speech_text": speech_text,
        "metrics": grounded["metrics"],
        "chart": grounded["chart"],
        "table": grounded["table"],
        "alerts": grounded["alerts"],
        "sources": grounded["sources"],
        "suggestions": grounded["suggestions"],
        "context": grounded["context"],
        "filters_used": grounded["filters_used"],
        "tools_called": tools_called,
        "mode": mode,
        "model": _gemini_model() if mode in {"gemini_rag", "gemini_fc"} else "smart-grounded-rag-v3",
        "notice": notice,
        "latency_ms": latency_ms,
    })


@ai_bp.route("/history", methods=["GET"])
def ai_history():
    raw_limit = request.args.get("limit", "20")
    try:
        limit = max(1, min(100, int(raw_limit)))
    except (TypeError, ValueError):
        limit = 20
    session_id = (request.args.get("session_id") or "").strip()

    if not _ensure_chat_logs_table():
        return jsonify({"items": [], "total": 0})

    try:
        clauses: list[str] = []
        params: list[Any] = []
        if session_id:
            clauses.append("session_id = %s")
            params.append(session_id[:64])
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT id, session_id, question, answer, intent, mode, filters_json, latency_ms, created_at
                    FROM ai_chat_logs
                    {where_sql}
                    ORDER BY created_at DESC, id DESC
                    LIMIT %s;
                    """,
                    params,
                )
                rows = cur.fetchall()
        items = []
        for r in rows:
            fval = r.get("filters_json")
            if isinstance(fval, str):
                try:
                    fval = json.loads(fval)
                except Exception:
                    fval = {}
            created = r.get("created_at")
            items.append({
                "id": r.get("id"),
                "session_id": r.get("session_id"),
                "question": r.get("question") or "",
                "answer": r.get("answer") or "",
                "intent": r.get("intent") or "",
                "mode": r.get("mode") or "",
                "filters_used": fval if isinstance(fval, dict) else {},
                "latency_ms": r.get("latency_ms"),
                "created_at": created.isoformat() if hasattr(created, "isoformat") else str(created or ""),
            })
        return jsonify({"items": items, "total": len(items)})
    except Exception as e:
        logger.warning("Could not query ai_chat_logs: %s", e)
        return jsonify({"items": [], "total": 0})


@ai_bp.route("/transcribe", methods=["POST"])
def ai_transcribe():
    voice_status = get_voice_status()
    if not voice_status.get("elevenlabs_configured"):
        return jsonify({
            "fallback": "browser_speech",
            "message": "ยังไม่ได้ตั้งค่า ELEVENLABS_API_KEY ระบบจะใช้การรับเสียงจากเบราว์เซอร์แทน",
        }), 503

    audio_file = request.files.get("audio")
    if not audio_file:
        return jsonify({"error": "ไม่พบไฟล์เสียงที่อัปโหลด"}), 400

    lang_param = (request.form.get("language") or "auto").strip().lower()
    try:
        audio_bytes = audio_file.read()
        if not audio_bytes:
            return jsonify({"error": "ไฟล์เสียงว่างเปล่า"}), 400
        if len(audio_bytes) > 10 * 1024 * 1024:
            return jsonify({"error": "ไฟล์เสียงต้องมีขนาดไม่เกิน 10 MB"}), 400

        result = transcribe_audio(
            audio_bytes=audio_bytes,
            filename=audio_file.filename or "recording.webm",
            mimetype=audio_file.mimetype or "audio/webm",
            language=lang_param,
        )
        if not result:
            return jsonify({"fallback": "browser_speech", "message": "บริการ ElevenLabs STT ไม่พร้อมใช้งานชั่วคราว"}), 503
        return jsonify(result)
    except Exception as e:
        logger.warning("STT route exception: %s", e)
        return jsonify({"fallback": "browser_speech", "message": "เชื่อมต่อบริการรับเสียงไม่สำเร็จ"}), 503


@ai_bp.route("/speak", methods=["POST"])
def ai_speak():
    allowed, retry_after = _check_rate_limit("speak", _client_ip(), SPEAK_RATE_LIMIT)
    if not allowed:
        resp = jsonify({
            "error": f"เรียกใช้งานเสียงอ่านถี่เกินไป กรุณารอ {retry_after} วินาทีแล้วลองใหม่อีกครั้ง (จำกัด {SPEAK_RATE_LIMIT} ครั้ง/นาที)",
            "retry_after_sec": retry_after,
        })
        resp.status_code = 429
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    body = request.get_json(silent=True) or {}
    text = _voice_clean_speech_text(str(body.get("text") or ""), max_len=550)
    if not text:
        return jsonify({"error": "ไม่มีข้อความสำหรับอ่านออกเสียง"}), 400

    language = str(body.get("language") or "").strip().lower()
    if language not in {"th", "en"}:
        language = "th" if re.search(r"[ก-๛]", text) else "en"

    try:
        synth = synthesize_speech(text, language=language)
        if not synth:
            return jsonify({
                "fallback": "browser_tts",
                "message": "บริการเสียงอ่านไม่พร้อมใช้งานชั่วคราว ระบบจะใช้เสียงอ่านจากเบราว์เซอร์แทน",
            }), 503
        mp3_bytes, provider = synth
        return Response(mp3_bytes, mimetype="audio/mpeg", headers={"X-Voice-Provider": provider})
    except Exception as e:
        logger.warning("TTS route exception: %s", e)
        return jsonify({
            "fallback": "browser_tts",
            "message": "เชื่อมต่อบริการเสียงอ่านไม่สำเร็จ ระบบจะใช้เสียงอ่านจากเบราว์เซอร์แทน",
        }), 503
