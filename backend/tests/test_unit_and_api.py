"""Comprehensive unit & API test suite for KMUTNB Research Management System.

Run with:
    pytest backend/tests/test_unit_and_api.py -v
"""
from datetime import date
from decimal import Decimal
import io
import os
import sys
from urllib.parse import urlparse, parse_qs

import pandas as pd
import pytest

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REPO_ROOT = os.path.abspath(os.path.join(BACKEND_DIR, ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import research_importer as ri  # noqa: E402
from realtime import RealtimeBroker  # noqa: E402
import search_engine as se  # noqa: E402
import main as app_main  # noqa: E402


# ============================================================================
# 1. IMPORTER UNIT TESTS
# ============================================================================


class TestResearchImporterUnit:
    def test_parse_money_handles_thai_currency_and_commas(self):
        assert ri.parse_money("419,000.00 บาท") == Decimal("419000.00")
        assert ri.parse_money("1,250,500") == Decimal("1250500")
        assert ri.parse_money(80000) == Decimal("80000")
        assert ri.parse_money("-") is None
        assert ri.parse_money("") is None
        assert ri.parse_money("-500") is None

    def test_parse_year_converts_be_ce_and_short_sheet_codes(self):
        assert ri.parse_year("2569") == 2026
        assert ri.parse_year("2567") == 2024
        assert ri.parse_year("2025") == 2025
        assert ri.parse_year("Post-doc-67") == 2024
        assert ri.parse_year("KMUTNB-FF-69-B-17") == 2026
        assert ri.parse_year(None) is None

    def test_parse_thai_date_iso_and_be(self):
        assert ri.parse_thai_date("2026-09-30") == date(2026, 9, 30)
        assert ri.parse_thai_date("2569-09-30") == date(2026, 9, 30)
        assert ri.parse_thai_date("") is None

    def test_split_prefix_and_name(self):
        prefix, name = ri.split_prefix_and_name("รองศาสตราจารย์ ดร. สุทิน แก่นนาคำ")
        assert prefix is not None
        assert "สุทิน" in name and "แก่นนาคำ" in name

        prefix_en, name_en = ri.split_prefix_and_name("Dr. Edwin Risky Sukandar")
        assert prefix_en is not None
        assert "Edwin Risky Sukandar" in name_en

    def test_thai_fuzzy_key_handles_tone_and_karan_variations(self):
        k1 = ri.thai_fuzzy_key("เพ็ชร์")
        k2 = ri.thai_fuzzy_key("เพชร")
        assert k1 and k1 == k2

    def test_find_grant_budget_ignores_installment_and_refund_columns(self):
        row = {
            "งวดที่ 1": "50,000",
            "คืนทุน": "10,000",
            "งบประมาณสนับสนุน": "250,000.00",
            "คงเหลือ": "0",
        }
        assert ri.find_grant_budget(row) == Decimal("250000.00")

    def test_extract_per_project_budget_note_handles_typo_and_standard(self):
        assert ri.extract_per_project_budget_note({"เลขที่สัญญา": "โครงการละ 419,000.00 บาท"}) == Decimal("419000.00")
        assert ri.extract_per_project_budget_note({"เลขที่สัญญา": "โคงการละ 535,000.00 บาท"}) == Decimal("535000.00")
        assert ri.extract_per_project_budget_note({"เลขที่สัญญา": "ทุนละ 100,000 บาท"}) == Decimal("100000")
        assert ri.extract_per_project_budget_note({"ชื่อโครงการ": "Deep Learning"}) is None

    def test_extract_sheet_default_budgets_skips_real_project_rows(self):
        rows = [
            (
                "Post-doc-67",
                3,
                {
                    "เลขที่สัญญา": "KMUTNB-Post-67-01",
                    "ชื่อโครงการ": "Study of โครงการละ 999 บาท in title",
                    "ชื่ออาจารย์ที่ปรึกษา": "ดร.ทดสอบ",
                },
                [],
            ),
            ("Post-doc-67", 8, {"เลขที่สัญญา": "โครงการละ 419,000.00 บาท", "ชื่อโครงการ": None}, []),
        ]
        defaults = ri.extract_sheet_default_budgets(rows)
        assert defaults == {"Post-doc-67": Decimal("419000.00")}

    def test_is_non_project_heading_rejects_budget_notes_and_summaries(self):
        assert ri.is_non_project_heading("โครงการละ 419,000.00 บาท", None, None, None) is True
        assert ri.is_non_project_heading("โคงการละ 535,000.00 บาท", None, None, None) is True
        assert ri.is_non_project_heading("รวมทั้งสิ้น", None, None, "จำนวน") is True
        assert ri.is_non_project_heading("Deep Learning Research", "KMUTNB-FF-69-01", Decimal("100000"), "ดร.สมชาย") is False

    def test_real_excel_2567_postdoc_and_phd_sheet_budgets(self):
        xlsx = os.path.join(REPO_ROOT, "kmutnb_data", "ทุนวิจัยภายใน", "2567 ทุนวิจัยภายใน มจพ.xlsx")
        if not os.path.exists(xlsx):
            pytest.skip("Reference workbook not found in workspace")
        rows = list(ri.read_workbook(xlsx))
        defaults = ri.extract_sheet_default_budgets(rows)
        assert defaults.get("Post-doc-67") == Decimal("419000.00")
        assert defaults.get("PHD-67") == Decimal("535000.00")


# ============================================================================
# 2. SEARCH ENGINE UNIT TESTS
# ============================================================================


class TestSearchEngineUnit:
    def test_normalize_tokenize_and_trigrams_thai_and_english(self):
        assert se._normalize_text("  Machine   Learning ") == "machine learning"
        assert se._tokenize("AI & วิทยาการคอมพิวเตอร์ 2569") == ["ai", "วิทยาการคอมพิวเตอร์", "2569"]
        tgs = se._trigrams("คอมพิวเตอร์")
        assert "คอม" in tgs and "พิว" in tgs

    def test_search_engine_index_and_url_encoding(self):
        se.search_engine.ensure_ready()
        bundle = se.search_engine.export_client_index()
        assert bundle["total"] > 0
        assert isinstance(bundle["items"], list)
        # Ensure no unencoded '&' breaks query parameter parsing in generated hrefs
        for doc in bundle["items"][:200]:
            parsed = urlparse(doc["href"])
            assert parsed.path in {"/records", "/projects", "/researchers"}
            qs = parse_qs(parsed.query)
            assert any(k in qs for k in ("q", "department"))

    def test_search_engine_queries(self):
        res_all = se.search_engine.search("Q1", doc_type="ALL", limit=5)
        assert "results" in res_all
        res_proj = se.search_engine.search("KMUTNB-Post-67-11", doc_type="project", limit=5)
        assert any("KMUTNB-Post-67-11" in (r.get("code") or "") or "Garcinia" in r.get("title", "") for r in res_proj["results"])


# ============================================================================
# 3. REALTIME BROKER UNIT TESTS
# ============================================================================


class TestRealtimeBrokerUnit:
    def test_pubsub_replay_hooks_and_sse_formatting(self):
        broker = RealtimeBroker(history_size=10, db_poll_interval=3600)
        hook_events = []
        broker.register_hook(lambda ev: hook_events.append(ev["id"]))

        q, missed = broker.subscribe()
        try:
            assert missed == []
            ev1 = broker.publish("publications", "create", summary="added", record_id=101, refresh_signature=False)
            ev2 = broker.publish("projects", "update", summary="updated", record_id=202, refresh_signature=False)
            assert q.get_nowait()["id"] == ev1["id"]
            assert q.get_nowait()["id"] == ev2["id"]
            assert hook_events == [ev1["id"], ev2["id"]]

            # Late subscriber with Last-Event-ID gets missed events replayed
            q2, missed2 = broker.subscribe(last_event_id=ev1["id"])
            try:
                assert [m["id"] for m in missed2] == [ev2["id"]]
            finally:
                broker.unsubscribe(q2)
        finally:
            broker.unsubscribe(q)

        formatted = RealtimeBroker.format_sse("change", {"ok": True}, event_id=7)
        assert "id: 7\n" in formatted
        assert "event: change\n" in formatted
        assert 'data: {"ok": true}\n\n' in formatted


# ============================================================================
# 4. FLASK REST API INTEGRATION TESTS (IN-PROCESS VIA app.test_client)
# ============================================================================


@pytest.fixture(scope="module")
def client():
    app_main.app.config["TESTING"] = True
    with app_main.app.test_client() as test_client:
        yield test_client


class TestFlaskApis:
    def test_system_health_and_catalog(self, client):
        r_api = client.get("/api")
        assert r_api.status_code == 200
        assert "endpoints" in r_api.get_json()

        r_health = client.get("/api/health")
        assert r_health.status_code == 200
        assert r_health.get_json().get("status") == "ok"

        r_rt = client.get("/api/realtime/status")
        assert r_rt.status_code == 200
        assert r_rt.get_json().get("enabled") is True

    def test_master_data_endpoints(self, client):
        depts = client.get("/api/departments").get_json()
        assert isinstance(depts, list) and len(depts) == 8

        journals = client.get("/api/journals").get_json()
        assert isinstance(journals, list) and len(journals) > 0

        sdgs = client.get("/api/sdg-goals").get_json()
        assert isinstance(sdgs, list) and len(sdgs) == 17

    def test_dashboard_stats_and_analytics(self, client):
        stats = client.get("/api/stats")
        assert stats.status_code == 200
        s_json = stats.get_json()
        assert s_json["total_publications"] > 0
        assert s_json["total_projects"] > 0

        dash = client.get("/api/dashboard/analytics")
        assert dash.status_code == 200
        d_json = dash.get_json()
        assert "overview" in d_json
        assert len(d_json["department_matrix"]) == 8
        assert d_json["overview"]["total_budget"] > 150_000_000

    def test_publications_limit_filters_and_export_parity(self, client):
        # Home page limit=5
        r5 = client.get("/api/publications?limit=5")
        assert r5.status_code == 200
        assert len(r5.get_json()) == 5

        # Special department filters
        for dept_key in ("UNASSIGNED", "OTHER_FACULTY", "NO_INTERNAL"):
            r_d = client.get(f"/api/publications?department={dept_key}")
            assert r_d.status_code == 200
            assert isinstance(r_d.get_json(), list)

        # Verify database_source & collab filter parity between list and CSV export
        r_list = client.get("/api/publications?collab=EXTERNAL_COAUTHOR&quartile=Q1")
        assert r_list.status_code == 200
        list_count = len(r_list.get_json())

        r_csv = client.get("/api/publications/export?collab=EXTERNAL_COAUTHOR&quartile=Q1&format=csv")
        assert r_csv.status_code == 200
        df_csv = pd.read_csv(io.BytesIO(r_csv.data))
        assert len(df_csv) == list_count

        # Verify XLSX export works
        r_xlsx = client.get("/api/publications/export?quartile=Q1&year=2025&format=xlsx")
        assert r_xlsx.status_code == 200
        df_xlsx = pd.read_excel(io.BytesIO(r_xlsx.data))
        assert "ชื่องานวิจัย (EN)" in df_xlsx.columns

    def test_projects_filters_and_postdoc_phd_budgets(self, client):
        # PostDoc budgets must be populated (419,000 each)
        r_post = client.get("/api/projects?program_group=POSTDOC&limit=20")
        assert r_post.status_code == 200
        post_data = r_post.get_json()["data"]
        assert len(post_data) == 5
        for proj in post_data:
            assert float(proj["budget"]) == 419000.0

        # PhD budgets must be populated (535,000 each)
        r_phd = client.get("/api/projects?program_group=PHD&limit=20")
        assert r_phd.status_code == 200
        phd_data = r_phd.get_json()["data"]
        assert len(phd_data) == 2
        for proj in phd_data:
            assert float(proj["budget"]) == 535000.0

        # Extended status filter
        r_ext = client.get("/api/projects?status_group=EXTENDED&limit=50")
        assert r_ext.status_code == 200
        ext_json = r_ext.get_json()
        assert ext_json["total"] > 0
        assert all(item["has_extension"] for item in ext_json["data"])

        # External grant categories
        r_gov = client.get("/api/projects?source_type=EXTERNAL&program_group=EXT_GOV")
        assert r_gov.status_code == 200
        assert r_gov.get_json()["total"] > 0

        r_fs = client.get("/api/funding-sources")
        assert r_fs.status_code == 200
        assert len(r_fs.get_json()["programs"]) > 0

    def test_kpi_stats_reports_and_exports(self, client):
        r_kpi = client.get("/api/kpi/stats?year=2569")
        assert r_kpi.status_code == 200
        kpi = r_kpi.get_json()
        assert 2569 in kpi["available_years"]
        assert "scopus" in kpi and "international" in kpi and "industry" in kpi

        for kpi_type in ("scopus", "international", "industry"):
            r_rep = client.get(f"/api/kpi/report?type={kpi_type}&year=ALL&limit=10")
            assert r_rep.status_code == 200
            assert "data" in r_rep.get_json()

            r_exp = client.get(f"/api/kpi/export?type={kpi_type}&year=2569")
            assert r_exp.status_code == 200
            assert len(r_exp.data) > 100

    def test_search_endpoints(self, client):
        r_inst = client.get("/api/search/instant?q=Scopus&limit=5")
        assert r_inst.status_code == 200
        assert "results" in r_inst.get_json()

        r_idx = client.get("/api/search/index")
        assert r_idx.status_code == 200
        assert r_idx.get_json()["total"] > 0

    def test_publication_crud_lifecycle_cleans_up(self, client):
        created_id = None
        try:
            payload = {
                "title_en": "__PYTEST__ Transient Publication Lifecycle Test",
                "title_th": "บทความทดสอบชั่วคราว",
                "publication_type": "Journal Article",
                "journal_name": "KMUTNB Unit Test Journal",
                "quartile": "Q1",
                "percentile": 95.0,
                "published_date": "2026-01-15",
                "sdgs": ["SDG-7"],
                "authors": [],
            }
            r_create = client.post("/api/publications", json=payload)
            assert r_create.status_code == 201
            created_id = r_create.get_json()["id"]

            r_get = client.get(f"/api/publications/{created_id}")
            assert r_get.status_code == 200
            assert r_get.get_json()["title_en"] == payload["title_en"]

            r_upd = client.put(f"/api/publications/{created_id}", json={"quartile": "Q2", "sdgs": ["SDG-9"]})
            assert r_upd.status_code == 200

            r_get2 = client.get(f"/api/publications/{created_id}")
            assert r_get2.get_json()["quartile"] == "Q2"
            assert [s["code"] for s in r_get2.get_json()["sdgs"]] == ["SDG-9"]
        finally:
            if created_id is not None:
                r_del = client.delete(f"/api/publications/{created_id}")
                assert r_del.status_code == 200
                assert client.get(f"/api/publications/{created_id}").status_code == 404

    def test_researcher_crud_lifecycle_cleans_up(self, client):
        created_id = None
        try:
            payload = {
                "prefix_title": "ดร.",
                "full_name_th": "ผู้ทดสอบ ยูนิตเทสต์ชั่วคราว",
                "full_name_en": "Unit Test Transient Researcher",
                "academic_position": "อาจารย์",
                "is_internal": True,
            }
            r_create = client.post("/api/researchers", json=payload)
            assert r_create.status_code == 201
            created_id = r_create.get_json()["id"]

            r_get = client.get(f"/api/researchers/{created_id}")
            assert r_get.status_code == 200
            assert r_get.get_json()["full_name_th"] == payload["full_name_th"]

            r_upd = client.put(f"/api/researchers/{created_id}", json={"academic_position": "ผู้ช่วยศาสตราจารย์"})
            assert r_upd.status_code == 200
            assert client.get(f"/api/researchers/{created_id}").get_json()["academic_position"] == "ผู้ช่วยศาสตราจารย์"
        finally:
            if created_id is not None:
                r_del = client.delete(f"/api/researchers/{created_id}")
                assert r_del.status_code == 200
                assert client.get(f"/api/researchers/{created_id}").status_code == 404
