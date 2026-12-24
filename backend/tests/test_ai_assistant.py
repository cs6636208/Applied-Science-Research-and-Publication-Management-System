"""Automated unittest suite for KMUTNB AI Assistant v3 (/api/ai/*).

Covers:
  - GET /api/ai/status (non-sensitive status, voice_tts_mode, semantic, llm_mode)
  - POST /api/ai/chat (greeting, out-of-scope, unknown topic, executive report,
    compare 2 departments grouped_bar, multi-turn follow-up, compare 2 years,
    yearly trends line, overdue/extended alerts, cross-language semantic search,
    researcher profile, English query, validation errors)
  - GET /api/ai/history (PostgreSQL ai_chat_logs persistence)
  - POST /api/ai/speak (real MP3 + X-Voice-Provider OR clean 503 fallback)
  - POST /api/ai/transcribe (clean 503 fallback when no ElevenLabs key)
  - POST /api/ai/embeddings/sync (safe response without GEMINI_API_KEY)
  - Sliding-window per-IP rate limiter (429 + Retry-After) without polluting prod
"""

from __future__ import annotations

import os
from pathlib import Path
import re
import sys
import unittest
from unittest.mock import patch
import uuid

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import ai_assistant  # noqa: E402
from database import DATABASE_URL, get_db_connection  # noqa: E402
from main import app  # noqa: E402


class AiAssistantTestCase(unittest.TestCase):
    """End-to-end Flask test_client suite for /api/ai endpoints against PostgreSQL."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.client = app.test_client()
        cls.session_id = f"ut-ai-{uuid.uuid4().hex[:12]}"
        cls.tracked_sessions: set[str] = {cls.session_id}

    @classmethod
    def tearDownClass(cls) -> None:
        ai_assistant._reset_rate_limits()
        try:
            with get_db_connection(DATABASE_URL) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "DELETE FROM ai_chat_logs WHERE session_id = ANY(%s);",
                        (list(cls.tracked_sessions),),
                    )
                conn.commit()
        except Exception:
            pass

    def setUp(self) -> None:
        ai_assistant._reset_rate_limits()

    def tearDown(self) -> None:
        ai_assistant._reset_rate_limits()

    def _chat(
        self,
        message: str,
        *,
        year: str = "ALL",
        department: str = "ALL",
        language: str = "th",
        context: dict | None = None,
        history: list | None = None,
        session_id: str | None = None,
        remote_addr: str = "127.0.0.10",
    ):
        sid = session_id or self.session_id
        self.tracked_sessions.add(sid)
        payload: dict = {
            "message": message,
            "year": year,
            "department": department,
            "language": language,
            "session_id": sid,
        }
        if context is not None:
            payload["context"] = context
        if history is not None:
            payload["history"] = history
        return self.client.post(
            "/api/ai/chat",
            json=payload,
            environ_base={"REMOTE_ADDR": remote_addr},
        )

    # ------------------------------------------------------------------
    # 1. /api/ai/status
    # ------------------------------------------------------------------
    def test_01_status_no_secrets_and_contract(self) -> None:
        resp = self.client.get("/api/ai/status")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertIsInstance(data, dict)

        for key in (
            "llm_mode",
            "llm_model",
            "gemini_configured",
            "voice_stt_mode",
            "voice_tts_mode",
            "elevenlabs_configured",
            "edge_tts_available",
            "tts_model",
            "tts_voices",
            "semantic",
            "rate_limits",
        ):
            self.assertIn(key, data, f"Missing status field: {key}")

        self.assertIn(data["llm_mode"], {"gemini", "local_rag"})
        self.assertIn(data["voice_tts_mode"], {"elevenlabs", "edge_tts", "browser_speech"})
        self.assertIn(data["voice_stt_mode"], {"elevenlabs", "browser_speech"})

        sem = data["semantic"]
        for sk in ("pgvector_available", "embeddings_count", "gemini_embedding_configured", "concept_clusters"):
            self.assertIn(sk, sem, f"Missing semantic status field: {sk}")
        self.assertGreaterEqual(int(sem["concept_clusters"]), 30)

        # Ensure no secret field names or live secret values leak
        lowered_keys = " ".join(str(k).lower() for k in data.keys())
        for forbidden in ("api_key", "secret", "password", "token"):
            self.assertNotIn(forbidden, lowered_keys)
        raw_text = resp.get_data(as_text=True)
        for env_name in ("GEMINI_API_KEY", "ELEVENLABS_API_KEY", "DATABASE_URL"):
            val = (os.getenv(env_name) or "").strip()
            if len(val) >= 8:
                self.assertNotIn(val, raw_text, f"Secret value for {env_name} leaked in /api/ai/status!")

    # ------------------------------------------------------------------
    # 2. /api/ai/chat — Conversational, Grounded & Analytical Intents
    # ------------------------------------------------------------------
    def test_02_chat_greeting_no_fake_chart(self) -> None:
        resp = self._chat("สวัสดี")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertTrue(data.get("answer"))
        self.assertTrue(data.get("speech_text"))
        self.assertIsNone(data.get("chart"))
        self.assertEqual(data.get("metrics"), [])
        self.assertIsNone(data.get("table"))

    def test_03_chat_out_of_scope(self) -> None:
        for query in ("ฝนจะตกไหม", "ราคาหุ้นวันนี้เป็นยังไง"):
            with self.subTest(query=query):
                resp = self._chat(query)
                self.assertEqual(resp.status_code, 200)
                data = resp.get_json()
                self.assertIsNone(data.get("chart"))
                self.assertEqual(data.get("metrics"), [])
                self.assertIn("ไม่มีข้อมูล", data.get("answer", ""))

    def test_04_chat_unknown_topic_no_data(self) -> None:
        resp = self._chat("unicorn teleportation xyz")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertIsNone(data.get("chart"))
        self.assertIsNone(data.get("table"))
        self.assertEqual(data.get("metrics"), [])
        ans = data.get("answer", "").lower()
        self.assertTrue(
            "no matching records" in ans or "ไม่พบข้อมูล" in ans,
            f"Expected honest no-data message, got: {ans}",
        )

    def test_05_chat_executive_report(self) -> None:
        resp = self._chat("ทำรายงานสรุปผู้บริหารปี 2569 ให้หน่อย")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertTrue(data.get("metrics"), "Expected metrics in executive report")
        self.assertIsInstance(data.get("chart"), dict)
        self.assertTrue(data["chart"].get("data"))
        self.assertIsInstance(data.get("table"), dict)
        self.assertTrue(data["table"].get("rows"))
        self.assertIsInstance(data.get("alerts"), list)
        self.assertGreater(len(data["alerts"]), 0, "Expected overdue/extension alerts in executive report")
        self.assertIn("ต้องปฏิบัติแล้วเสร็จภายใน", str(data["alerts"][0].get("alert_text", "")))
        self.assertEqual(data["filters_used"]["year"], "2569")

    def test_06_chat_compare_two_depts_and_followup(self) -> None:
        resp1 = self._chat("เปรียบเทียบวิทยาการคอมพิวเตอร์กับคณิตศาสตร์")
        self.assertEqual(resp1.status_code, 200)
        d1 = resp1.get_json()
        chart1 = d1.get("chart")
        self.assertIsInstance(chart1, dict)
        self.assertEqual(chart1.get("type"), "grouped_bar")
        self.assertGreaterEqual(len(chart1.get("data") or []), 2)
        for pt in chart1["data"]:
            self.assertIn("value", pt)
            self.assertIn("secondary", pt)
            self.assertIn("primary_label", pt)
            self.assertIn("secondary_label", pt)
        labels1 = {pt["label"] for pt in chart1["data"]}
        self.assertTrue({"CS", "MA"}.issubset(labels1))
        self.assertEqual(d1["filters_used"]["department"], "COMPARE")

        # Multi-turn follow-up reusing context from d1
        resp2 = self._chat(
            "แล้วปี 2568 ล่ะ?",
            context=d1.get("context"),
            history=[
                {"role": "user", "content": "เปรียบเทียบวิทยาการคอมพิวเตอร์กับคณิตศาสตร์"},
                {"role": "assistant", "content": d1.get("answer", "")},
            ],
        )
        self.assertEqual(resp2.status_code, 200)
        d2 = resp2.get_json()
        self.assertEqual(d2["filters_used"]["year"], "2568")
        self.assertEqual(d2["filters_used"]["department"], "COMPARE")
        self.assertEqual((d2.get("chart") or {}).get("type"), "grouped_bar")
        self.assertIn("2568", d2.get("answer", ""))

    def test_07_chat_compare_two_years(self) -> None:
        resp = self._chat("เปรียบเทียบปี 2567 กับ 2568")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertIn("2567", data.get("answer", ""))
        self.assertIn("2568", data.get("answer", ""))
        self.assertIsInstance(data.get("chart"), dict)
        self.assertIsInstance(data.get("table"), dict)
        row_years = {str(r[0]) for r in data["table"]["rows"]}
        self.assertTrue({"2567", "2568"}.issubset(row_years))

    def test_08_chat_yearly_trends_line(self) -> None:
        resp = self._chat("แนวโน้มผลงานตีพิมพ์รายปี")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        chart = data.get("chart")
        self.assertIsInstance(chart, dict)
        self.assertEqual(chart.get("type"), "line")
        pts = chart.get("data") or []
        self.assertGreaterEqual(len(pts), 2)
        for pt in pts:
            self.assertIn("label", pt)
            self.assertIn("value", pt)
            self.assertIn("secondary", pt)

    def test_09_chat_overdue_extended_alerts(self) -> None:
        resp = self._chat("โครงการไหนขอขยายเวลาหรือเลยกำหนด?")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        alerts = data.get("alerts") or []
        self.assertGreater(len(alerts), 0, "Expected at least one overdue/extended alert")
        self.assertTrue(
            any("ต้องปฏิบัติแล้วเสร็จภายใน" in str(a.get("alert_text", "")) for a in alerts),
            f"Expected 'ต้องปฏิบัติแล้วเสร็จภายใน' in alerts: {alerts}",
        )

    def test_10_chat_cross_language_semantic_search(self) -> None:
        resp = self._chat("มีบทความเกี่ยวกับปัญญาประดิษฐ์ไหม")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        metrics = data.get("metrics") or []
        self.assertGreater(len(metrics), 0, "Expected publication/project count metrics")
        pubs_metric_val = int(str(metrics[0].get("value", "0")).replace(",", ""))
        self.assertGreater(pubs_metric_val, 0, "Expected AI/ML publications matched from Thai query")
        table = data.get("table") or {}
        rows = table.get("rows") or []
        self.assertGreater(len(rows), 0)
        # Confirm cross-language retrieval actually returned English AI/ML paper titles
        titles_joined = " ".join(str(r[2]) for r in rows)
        self.assertTrue(
            bool(re.search(r"[A-Za-z]{4,}", titles_joined)),
            f"Expected English AI/ML paper titles in semantic search results: {titles_joined}",
        )

    def test_11_chat_researcher_profile(self) -> None:
        resp = self._chat("ขอดูประวัติผลงานของ อนุชิต")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertIn("อนุชิต", data.get("answer", ""))
        self.assertGreater(len(data.get("metrics") or []), 0)
        self.assertIsNotNone(data.get("chart") or data.get("table"))

    def test_12_chat_english_query(self) -> None:
        resp = self._chat("Compare CS vs MA publications", language="en")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertIn("Department Comparison", data.get("answer", ""))
        chart = data.get("chart") or {}
        self.assertEqual(chart.get("type"), "grouped_bar")
        labels = {pt["label"] for pt in chart.get("data") or []}
        self.assertTrue({"CS", "MA"}.issubset(labels))

    def test_13_chat_validation_errors(self) -> None:
        for bad_msg in ("", "   ", "ก" * 801):
            with self.subTest(msg_len=len(bad_msg)):
                resp = self._chat(bad_msg)
                self.assertEqual(resp.status_code, 400)
                self.assertIn("error", resp.get_json() or {})

    # ------------------------------------------------------------------
    # 3. /api/ai/history (PostgreSQL ai_chat_logs)
    # ------------------------------------------------------------------
    def test_14_history_persists_recent_chats(self) -> None:
        hist_sid = f"ut-hist-{uuid.uuid4().hex[:12]}"
        self.tracked_sessions.add(hist_sid)
        chat_resp = self._chat("แนวโน้มผลงานตีพิมพ์รายปี", session_id=hist_sid)
        self.assertEqual(chat_resp.status_code, 200)

        resp = self.client.get(f"/api/ai/history?limit=20&session_id={hist_sid}")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        items = data.get("items") or []
        self.assertGreaterEqual(len(items), 1)
        self.assertEqual(items[0]["session_id"], hist_sid)
        self.assertEqual(items[0]["question"], "แนวโน้มผลงานตีพิมพ์รายปี")
        self.assertTrue(items[0]["answer"])
        self.assertIn("intent", items[0])
        self.assertIn("mode", items[0])
        self.assertIn("created_at", items[0])

    # ------------------------------------------------------------------
    # 4. /api/ai/speak & /api/ai/transcribe & /api/ai/embeddings/sync
    # ------------------------------------------------------------------
    def test_15_speak_mp3_or_clean_503(self) -> None:
        bad = self.client.post("/api/ai/speak", json={"text": "   "})
        self.assertEqual(bad.status_code, 400)

        resp = self.client.post(
            "/api/ai/speak",
            json={"text": "สวัสดีครับ ภาควิชาคณิตศาสตร์มี 517 เรื่อง", "language": "th"},
            environ_base={"REMOTE_ADDR": "127.0.0.20"},
        )
        self.assertIn(resp.status_code, {200, 503})
        if resp.status_code == 200:
            self.assertEqual(resp.mimetype, "audio/mpeg")
            self.assertIn(resp.headers.get("X-Voice-Provider"), {"elevenlabs", "edge_tts"})
            raw = resp.get_data()
            self.assertGreater(len(raw), 1000)
            # MP3 frame sync (0xFF 0xE0+) or ID3 header
            self.assertTrue(raw[:3] == b"ID3" or (raw[0] == 0xFF and (raw[1] & 0xE0) == 0xE0))
        else:
            data = resp.get_json() or {}
            self.assertEqual(data.get("fallback"), "browser_tts")

    def test_16_transcribe_clean_503_without_elevenlabs(self) -> None:
        if (os.getenv("ELEVENLABS_API_KEY") or "").strip():
            # When key is set, missing audio should return 400 rather than crash
            resp = self.client.post("/api/ai/transcribe")
            self.assertEqual(resp.status_code, 400)
        else:
            resp = self.client.post("/api/ai/transcribe")
            self.assertEqual(resp.status_code, 503)
            data = resp.get_json() or {}
            self.assertEqual(data.get("fallback"), "browser_speech")

    def test_17_embeddings_sync_safe_without_gemini_key(self) -> None:
        if (os.getenv("GEMINI_API_KEY") or "").strip():
            self.skipTest("GEMINI_API_KEY is configured; skip offline no-key check")
        resp = self.client.post("/api/ai/embeddings/sync", json={"limit": 5})
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json() or {}
        self.assertEqual(data.get("synced"), 0)
        self.assertIn("GEMINI_API_KEY", str(data.get("reason", "")))

    # ------------------------------------------------------------------
    # 5. Sliding-window rate limiter (isolated IP + patched limit)
    # ------------------------------------------------------------------
    def test_18_rate_limiter_returns_429(self) -> None:
        rl_sid = f"ut-rl-{uuid.uuid4().hex[:12]}"
        self.tracked_sessions.add(rl_sid)
        with patch.object(ai_assistant, "CHAT_RATE_LIMIT", 2):
            r1 = self._chat("สวัสดี", session_id=rl_sid, remote_addr="198.51.100.77")
            r2 = self._chat("สวัสดี", session_id=rl_sid, remote_addr="198.51.100.77")
            r3 = self._chat("สวัสดี", session_id=rl_sid, remote_addr="198.51.100.77")
            self.assertEqual(r1.status_code, 200)
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(r3.status_code, 429)
            self.assertTrue(r3.headers.get("Retry-After"))
            self.assertIn("error", r3.get_json() or {})

        with patch.object(ai_assistant, "SPEAK_RATE_LIMIT", 1):
            s1 = self.client.post(
                "/api/ai/speak",
                json={"text": "   "},
                environ_base={"REMOTE_ADDR": "198.51.100.78"},
            )
            s2 = self.client.post(
                "/api/ai/speak",
                json={"text": "   "},
                environ_base={"REMOTE_ADDR": "198.51.100.78"},
            )
            self.assertEqual(s1.status_code, 400)
            self.assertEqual(s2.status_code, 429)
            self.assertTrue(s2.headers.get("Retry-After"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
