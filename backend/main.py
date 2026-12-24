"""Main Flask application for KMUTNB Research Publication Management System"""
import datetime
import logging
import os
import re
import tempfile

from io import BytesIO
import queue
import pandas as pd
from flask import Flask, Response, jsonify, request, send_file, stream_with_context
from flask_cors import CORS
from werkzeug.utils import secure_filename

from database import initialize_database, get_db_connection, DATABASE_URL
from realtime import realtime_broker
from search_engine import search_engine

realtime_broker.register_hook(lambda _ev: search_engine.invalidate())

# Load environment variables
from dotenv import load_dotenv
load_dotenv()

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# ============================================================================
# APP CONFIGURATION
# ============================================================================

def resolve_upload_folder():
    """Resolve upload folder from config or defaults"""
    candidates = []
    configured = os.getenv("UPLOAD_FOLDER")
    if configured:
        candidates.append(configured)
    candidates.extend([
        os.path.join(os.path.expanduser("~"), "kmutnb_uploads"),
        os.path.join(os.getcwd(), "uploads"),
        os.path.join(tempfile.gettempdir(), "kmutnb_uploads"),
    ])

    for candidate in candidates:
        try:
            os.makedirs(candidate, exist_ok=True)
            logger.info(f"Upload folder: {candidate}")
            return candidate
        except OSError:
            continue

    return os.path.join(tempfile.gettempdir(), "kmutnb_uploads")


app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": "*"}})
app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", "dev-secret")
app.config["UPLOAD_FOLDER"] = resolve_upload_folder()

# Register AI Assistant RAG Blueprint (Gemini + ElevenLabs + Grounded Local DB mode)
from ai_assistant import ai_bp
app.register_blueprint(ai_bp)

# ============================================================================
# DATA SCHEMA & ALIASES
# ============================================================================

TABLE_COLUMNS = [
    "paper_id",
    "title",
    "authors",
    "publication_year",
    "journal",
    "volume",
    "issue",
    "pages",
    "keywords",
    "abstract",
    "doi",
    "url",
    "source_file",
]

COLUMN_ALIASES = {
    "paper_id": {"paper_id", "id", "paperid", "publication_id", "record_id", "ลำดับ", "ลำดับที่", "ที่"},
    "title": {
        "title", "paper_title", "article_title", "name", "title_th", "title_en", 
        "ชื่อบทความ", "ชื่อผลงาน", "ชื่อเรื่อง", "ชื่อบทความ_english", "ชื่อบทความ_ไทย", 
        "ชื่อบทความ_en", "ชื่อบทความ_th", "title_english", "title_thai", "document_title",
        "ชื่อบทความ_ภาษาไทย", "ชื่อบทความประชุมวิชาการ_ภาษาไทย", "ชื่อบทความประชุมวิชาการ_english"
    },
    "title_th": {"title_th", "ชื่อบทความ_ไทย", "ชื่อเรื่อง_ไทย", "ชื่อผลงาน_ไทย", "ชื่อบทความ_ภาษาไทย"},
    "title_en": {"title_en", "ชื่อบทความ_english", "ชื่อเรื่อง_english", "ชื่อผลงาน_english", "title_english"},
    "authors": {
        "authors", "author", "authors_name", "writer", "ผู้แต่ง", "ผู้วิจัย", 
        "รายชื่อผู้แต่ง", "คณะผู้วิจัย", "ทีมนักวิจัย", "นักวิจัย", "รายชื่อนักวิจัย"
    },
    "internal_researchers": {"นักวิจัยภายใน", "internal_researchers"},
    "external_researchers": {"นักวิจัยภายนอก", "external_researchers"},
    "lead_researcher": {"หัวหน้าทีม_เจ้าของผลงาน", "หัวหน้าทีม", "เจ้าของผลงาน", "lead_researcher", "first_author"},
    "prefix_title": {"คำนำหน้าชื่อ", "คำนำหน้า", "prefix", "prefix_title"},
    "publication_year": {"publication_year", "year", "pub_year", "published_year", "ปี", "ปีที่ตีพิมพ์", "ปีพ_ศ", "ปีค_ศ", "ปีพศ", "ปีคศ"},
    "published_date": {"published_date", "date", "วันที่ตีพิมพ์", "publication_date", "publish_date", "accepted_data", "online_first_date"},
    "journal": {
        "journal", "journal_name", "source", "publication_name", "ชื่อวารสาร", 
        "วารสาร", "แหล่งตีพิมพ์", "ชื่อ_หนังสือ_ที่พิมพ์", "ชื่อ_วารสาร_ที่พิมพ์",
        "วารสาร_หนังสือ_ที่ตีพิมพ์", "วารสาร_หนังสือ_ที่พิมพ์", "เอกสารการประชุม"
    },
    "issn": {"issn", "eissn", "issn_no", "issn_online"},
    "volume": {"volume", "vol", "เล่มที่", "ปีที่_volume", "เล่มที่_volume", "ปีที่_vol", "ปีที่"},
    "issue": {"issue", "number", "issue_number", "ฉบับที่", "ฉบับที่_number"},
    "pages": {"pages", "page_range", "page", "หน้า", "หน้าที่พิมพ์", "เลขหน้า", "หน้าที่ตีพิมพ์"},
    "keywords": {"keywords", "tags", "keyword", "คำสำคัญ"},
    "abstract": {"abstract", "summary", "description", "บทคัดย่อ"},
    "doi": {"doi", "digital_object_identifier", "doi_number", "เลข_doi", "รหัส_doi"},
    "url": {"url", "link", "website", "source_url", "external_url"},
    "scopus_id": {"scopus_id", "scopus", "eid", "scopus_eid"},
    "quartile": {"quartile", "q", "sjr_quartile", "wos_quartile", "ควอไทล์", "tier", "quartile_tier"},
    "percentile": {"percentile", "percentile_rank", "เปอร์เซ็นไทล์"},
    "sdg": {"sdg", "sdg_goals", "sdgs", "sdg_goal", "เป้าหมาย_sdg", "เป้าหมายsdg", "sdg_code"},
    "publication_type": {"publication_type", "type", "doc_type", "ประเภทผลงาน", "document_type", "รูปแบบ", "ประเภทบทความวารสาร"},
    "faculty": {"faculty", "department", "faculty_name", "คณะ", "ภาควิชา", "หน่วยงาน", "สังกัด", "คณะ_สถานที่ทำงาน"},
    "source_file": {"source_file"},
}


# ============================================================================
# HELPER FUNCTIONS FOR EXTRACTION & NORMALIZATION
# ============================================================================

def normalize_column_name(col_name):
    """Normalize column name to match schema canonical key"""
    text = str(col_name).strip().lower()
    cleaned = re.sub(r"[^a-z0-9_\u0E00-\u0E7F]+", "_", text).strip("_")
    
    # 1. Exact or cleaned alias match
    for canonical, aliases in COLUMN_ALIASES.items():
        if cleaned in aliases or cleaned == canonical or text in aliases or text == canonical:
            return canonical
            
    # 2. Heuristic containment matching
    if "ชื่อบทความ" in text or "article" in text or ("title" in text and "journal" not in text):
        if "eng" in text:
            return "title_en"
        if "ไทย" in text or "th" in text:
            return "title_th"
        return "title"
    if "ทีมนักวิจัย" in text or "ผู้แต่ง" in text or "ผู้วิจัย" in text or "author" in text:
        if "ภายใน" in text:
            return "internal_researchers"
        if "ภายนอก" in text:
            return "external_researchers"
        if "หัวหน้า" in text:
            return "lead_researcher"
        return "authors"
    if "วารสาร" in text or "หนังสือ_ที่พิมพ์" in text or "journal" in text or "ประชุม" in text:
        return "journal"
    if "quartile" in text or "ควอไทล์" in text:
        return "quartile"
    if "percentile" in text or "เปอร์เซ็น" in text:
        return "percentile"
    if "sdg" in text:
        return "sdg"
    if "volume" in text or "เล่มที่" in text or "ปีที่" in text:
        return "volume"
    if "issue" in text or "ฉบับที่" in text:
        return "issue"
    if "page" in text or "หน้า" in text:
        return "pages"
    if "doi" in text:
        return "doi"
    if "คำนำหน้า" in text:
        return "prefix_title"

    return cleaned


def normalize_dataframe(df):
    """Normalize dataframe to match schema columns safely"""
    renamed = {}
    seen_targets = set()
    for raw_col in df.columns:
        normalized = normalize_column_name(raw_col)
        # Avoid creating duplicate identical column names
        if normalized in seen_targets:
            renamed[raw_col] = f"{normalized}_{raw_col}"
        else:
            renamed[raw_col] = normalized
            seen_targets.add(normalized)
            
    df = df.rename(columns=renamed)
    
    # Ensure 'title' column exists
    if "title" not in df.columns:
        if "title_en" in df.columns:
            df["title"] = df["title_en"]
        elif "title_th" in df.columns:
            df["title"] = df["title_th"]
        else:
            for col in df.columns:
                if "title" in str(col).lower() or "ชื่อ" in str(col):
                    df["title"] = df[col]
                    break

    # Ensure 'authors' column exists and is populated
    if "authors" not in df.columns or df["authors"].isna().all():
        author_cols = []
        for c in ["authors", "internal_researchers", "lead_researcher", "external_researchers"]:
            if c in df.columns and not df[c].isna().all():
                author_cols.append(c)
                
        if author_cols:
            def combine_authors(row):
                vals = []
                for c in author_cols:
                    v = clean_str(row.get(c))
                    if v and v not in vals:
                        vals.append(v)
                return ", ".join(vals) if vals else None
                
            df["authors"] = df.apply(combine_authors, axis=1)
                    
    return df


def clean_str(val):
    """Clean string values safely"""
    if pd.isna(val) or val is None:
        return None
    val_str = str(val).strip()
    return val_str if val_str and val_str.lower() != "nan" else None


def normalize_publication_type(value):
    """Keep journal and conference publication types consistent across imports and CRUD."""
    value = clean_str(value)
    if not value:
        return "Journal Article"
    normalized = value.strip().lower().replace("_", " ").replace("-", " ")
    if "conference" in normalized or "proceeding" in normalized or "ประชุม" in normalized:
        return "Conference Proceeding"
    if normalized in {"article", "journal article", "บทความวารสาร", "บทความวิชาการ"}:
        return "Journal Article"
    return value


OFFICIAL_DEPARTMENT_ALIASES = [
    ("ภาควิชาคณิตศาสตร์ (MA)", ("MA", "คณิตศาสตร์")),
    ("ภาควิชาเคมีอุตสาหกรรม (IC)", ("IC", "เคมีอุตสาหกรรม")),
    ("ภาควิชาเทคโนโลยีชีวภาพ (BT)", ("BT", "เทคโนโลยีชีวภาพ")),
    (
        "ภาควิชาฟิสิกส์อุตสาหกรรมและอุปกรณ์ทางการแพทย์ (IMI)",
        ("IMI", "ฟิสิกส์อุตสาหกรรม", "ฟิสิกต์อุตสาหกรรม"),
    ),
    ("ภาควิชาวิทยาการคอมพิวเตอร์ (CS)", ("CS", "วิทยาการคอมพิวเตอร์")),
    ("ภาควิชาสถิติประยุกต์ (AS)", ("AS", "สถิติประยุกต์")),
    (
        "ภาควิชาอุตสาหกรรมเกษตร อาหาร และสิ่งแวดล้อม (AFET)",
        ("AFET", "อุตสาหกรรมเกษตร", "เทคโนโลอุตสาหกรรมเกษตร"),
    ),
    ("สำนักงานคณบดี (DO)", ("DO", "สำนักงานคณบดี")),
]

INVALID_DEPARTMENT_TOKENS = {
    "-", "งบประมาณ", "จำนวน", "รวม", "ภาควิชา", "หน่วยงาน", "หน่วยงาน / ภาควิชา", "สังกัด",
}


def normalize_department(value):
    value = clean_str(value)
    if not value:
        return None
    cleaned = re.sub(r"\s+", " ", value).strip()
    if not cleaned or cleaned in INVALID_DEPARTMENT_TOKENS:
        return None
    # Reject purely numeric / currency values accidentally shifted from budget columns
    if re.fullmatch(r"[\d,.\s]+", cleaned):
        return None
    upper = cleaned.upper()
    for canonical, aliases in OFFICIAL_DEPARTMENT_ALIASES:
        if cleaned == canonical:
            return canonical
        for alias in aliases:
            if len(alias) <= 4:
                if upper == alias or upper.endswith(f"({alias})"):
                    return canonical
            elif alias in cleaned:
                return canonical
    return None


def upsert_department(cur, value):
    name = normalize_department(value)
    if not name:
        return None
    cur.execute(
        "INSERT INTO departments (name) VALUES (%s) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id",
        (name,),
    )
    return cur.fetchone()["id"]


def sync_publication_departments(cur, publication_id):
    cur.execute(
        """
        SELECT r.department_id, COUNT(*) AS author_count
        FROM publication_authors pa
        JOIN researchers r ON r.id = pa.researcher_id
        WHERE pa.publication_id = %s AND r.department_id IS NOT NULL
        GROUP BY r.department_id
        """,
        (publication_id,),
    )
    counts = cur.fetchall()
    if not counts:
        return
    highest = max(row["author_count"] for row in counts)
    tied = sum(row["author_count"] == highest for row in counts) > 1
    for row in counts:
        cur.execute(
            """
            INSERT INTO publication_departments (publication_id, department_id, author_count, is_primary)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (publication_id, department_id) DO UPDATE
            SET author_count = EXCLUDED.author_count, is_primary = EXCLUDED.is_primary
            """,
            (publication_id, row["department_id"], row["author_count"], not tied and row["author_count"] == highest),
        )


def normalize_quartile(q_val):
    """Normalize quartile to 'Q1', 'Q2', 'Q3', 'Q4' or None"""
    if not q_val:
        return None
    q_str = str(q_val).strip().upper()
    match = re.search(r"(?:QUARTILE|TIER|ควอไทล์|Q)?\s*([1-4])", q_str)
    if match:
        return f"Q{match.group(1)}"
    return None


def parse_sdg_tags(sdg_val):
    """Parse SDG goals from numbers ('SDG 3, 7'), Thai UN descriptions, or English names."""
    from research_importer import parse_sdg_tags as _parse_sdg_tags
    return _parse_sdg_tags(sdg_val)


def compute_unmapped_department_reason(item):
    """Explain why a publication could not be matched to any of the 8 official departments."""
    if item.get("departments"):
        return None
    from research_importer import split_prefix_and_name

    authors = item.get("authors") or []
    internals = [a for a in authors if a.get("is_internal") is not False]
    if not internals:
        return "ไม่มีข้อมูลผู้วิจัยภายในในรายการบทความ"

    has_thai_internal = False
    for a in internals:
        raw_name = a.get("full_name_th") or a.get("full_name_en") or ""
        _, core = split_prefix_and_name(raw_name)
        if re.search(r"[\u0E00-\u0E7F]", core):
            has_thai_internal = True
            break

    if not has_thai_internal:
        return "ชื่อผู้วิจัยภายในเป็นภาษาอังกฤษล้วน (รอข้อมูลชื่อภาษาอังกฤษจากงานบุคคล)"
    return "ผู้วิจัยสังกัดคณะอื่น (ไม่พบรายชื่อในบุคลากรคณะวิทยาศาสตร์ประยุกต์)"


def split_authors(authors_str):
    """Split author names from comma, semicolon, newline, or 'and' separated string and strip Thai/EN prefixes first."""
    if not authors_str:
        return []
    from research_importer import split_prefix_and_name

    raw = str(authors_str).strip()
    raw = raw.replace(";", ",").replace("\n", ",")
    parts = re.split(r",|\s+and\s+|\s+และ\s+", raw)
    results = []

    for p in parts:
        cleaned = p.strip()
        if not cleaned or len(cleaned) < 2:
            continue
        prefix, name = split_prefix_and_name(cleaned)
        if not name or len(name) < 2:
            continue
        has_thai = bool(re.search(r"[\u0E00-\u0E7F]", name))
        results.append({
            "prefix": prefix or "",
            "name": name,
            "full_name_th": name if has_thai else "",
            "full_name_en": name if not has_thai else "",
            "raw_name": cleaned,
            "is_internal": True if has_thai else False
        })
    return results


def parse_uploaded_file(file_path, file_name):
    """Parse Excel file and return normalized dataframe"""
    try:
        xl = pd.ExcelFile(file_path)
    except Exception as e:
        raise ValueError(f"ไม่สามารถอ่านไฟล์ Excel: {e}")
    
    frames = []
    for sheet_name in xl.sheet_names:
        try:
            df = pd.read_excel(file_path, sheet_name=sheet_name)
            if df.empty:
                continue
            cleaned = normalize_dataframe(df)
            cleaned["source_file"] = file_name
            frames.append(cleaned)
        except Exception as e:
            logger.warning(f"Error processing sheet '{sheet_name}': {e}")
            continue

    if not frames:
        raise ValueError("ไม่พบข้อมูลในไฟล์ Excel")

    combined = pd.concat(frames, ignore_index=True)
    if "title" in combined.columns and "authors" in combined.columns:
        combined = combined.drop_duplicates(subset=["title", "authors"], keep="first")
    
    if combined.empty:
        raise ValueError("หลังลบรายการซ้ำแล้วไม่มีข้อมูล")
    
    logger.info(f"Parsed {len(combined)} records from {file_name}")
    return combined


# ============================================================================
# RELATIONAL INGESTION LOGIC
# ============================================================================

def ingest_dataframe_to_db(df):
    """Ingest parsed DataFrame into relational tables and legacy table"""
    stats = {
        "inserted_publications": 0,
        "skipped_publications": 0,
        "inserted_researchers": 0,
        "inserted_journals": 0,
        "inserted_authors_links": 0,
        "inserted_sdgs": 0,
    }

    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            # Preload existing journals and researchers for fast in-memory lookup
            cur.execute("SELECT id, LOWER(journal_name) as j_name FROM journals;")
            journal_map = {row["j_name"]: row["id"] for row in cur.fetchall()}

            cur.execute("SELECT id, LOWER(full_name_th) as name_th, LOWER(full_name_en) as name_en FROM researchers;")
            researcher_map = {}
            for row in cur.fetchall():
                if row["name_th"]:
                    researcher_map[row["name_th"]] = row["id"]
                if row["name_en"]:
                    researcher_map[row["name_en"]] = row["id"]

            cur.execute("SELECT id, sdg_code FROM sdg_goals;")
            sdg_map = {row["sdg_code"]: row["id"] for row in cur.fetchall()}

            for _, row in df.iterrows():
                title = clean_str(row.get("title"))
                if not title:
                    continue

                # 1. Handle Journal
                journal_name = clean_str(row.get("journal"))
                issn = clean_str(row.get("issn"))
                journal_id = None
                if journal_name:
                    j_key = journal_name.strip().lower()
                    if j_key in journal_map:
                        journal_id = journal_map[j_key]
                    else:
                        cur.execute(
                            "INSERT INTO journals (journal_name, issn) VALUES (%s, %s) RETURNING id;",
                            (journal_name.strip(), issn)
                        )
                        journal_id = cur.fetchone()["id"]
                        journal_map[j_key] = journal_id
                        stats["inserted_journals"] += 1

                # 2. Parse Publication metadata
                quartile = normalize_quartile(row.get("quartile"))
                percentile = None
                if "percentile" in row and pd.notna(row.get("percentile")):
                    try:
                        p_clean = str(row.get("percentile")).replace("%", "").strip()
                        percentile = float(p_clean)
                    except ValueError:
                        pass

                volume = clean_str(row.get("volume"))
                issue = clean_str(row.get("issue"))
                pages = clean_str(row.get("pages"))
                doi = clean_str(row.get("doi"))
                url = clean_str(row.get("url"))
                scopus_id = clean_str(row.get("scopus_id"))
                pub_type = normalize_publication_type(row.get("publication_type"))
                
                # Determine published_date or year
                published_date = None
                pub_year = row.get("publication_year")
                if pd.notna(pub_year):
                    try:
                        y = int(pub_year)
                        if y > 2400:  # Convert BE to CE
                            y -= 543
                        if 1900 <= y <= 2100:
                            published_date = datetime.date(y, 1, 1)
                    except (ValueError, TypeError):
                        pass

                # Detect Thai vs English in title
                has_thai_title = bool(re.search(r"[\u0E00-\u0E7F]", title))
                title_th = title if has_thai_title else None
                title_en = title if not has_thai_title else clean_str(row.get("title_en")) or title

                # Uploads are idempotent: DOI is the strongest identity, with
                # normalized title and publication year as the fallback.
                title_key = re.sub(r"\s+", " ", (title_en or title_th or "").strip()).lower()
                duplicate_query = """
                    SELECT id FROM publications
                    WHERE (%s IS NOT NULL AND NULLIF(TRIM(doi), '') IS NOT NULL
                           AND LOWER(TRIM(doi)) = LOWER(TRIM(%s)))
                """
                duplicate_params = [doi, doi]
                if published_date:
                    duplicate_query += """
                        OR (LOWER(REGEXP_REPLACE(TRIM(COALESCE(title_en, title_th)), '\\s+', ' ', 'g')) = %s
                            AND EXTRACT(YEAR FROM published_date) = %s)
                    """
                    duplicate_params.extend([title_key, published_date.year])
                else:
                    duplicate_query += """
                        OR (LOWER(REGEXP_REPLACE(TRIM(COALESCE(title_en, title_th)), '\\s+', ' ', 'g')) = %s
                            AND published_date IS NULL)
                    """
                    duplicate_params.append(title_key)
                duplicate_query += " LIMIT 1;"
                cur.execute(duplicate_query, tuple(duplicate_params))
                if cur.fetchone():
                    stats["skipped_publications"] += 1
                    continue

                # Insert Publication
                cur.execute("""
                    INSERT INTO publications 
                    (title_th, title_en, publication_type, journal_id, volume, issue_number, 
                     page_range, doi, scopus_id, external_url, quartile, percentile, 
                     published_date, status)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'Active')
                    RETURNING id;
                """, (
                    title_th, title_en, pub_type, journal_id, volume, issue,
                    pages, doi, scopus_id, url, quartile, percentile, published_date
                ))
                pub_id = cur.fetchone()["id"]
                stats["inserted_publications"] += 1

                # 3. Handle Authors
                authors_raw = clean_str(row.get("authors"))
                parsed_authors = split_authors(authors_raw)
                lead_researcher_id = None

                for order_idx, auth in enumerate(parsed_authors, start=1):
                    auth_name = auth["name"]
                    auth_key = auth_name.strip().lower()
                    res_id = None

                    if auth_key in researcher_map:
                        res_id = researcher_map[auth_key]
                    else:
                        cur.execute("""
                            INSERT INTO researchers 
                            (prefix_title, full_name_th, full_name_en, is_internal)
                            VALUES (%s, %s, %s, %s) RETURNING id;
                        """, (
                            auth["prefix"],
                            auth["full_name_th"] or auth_name,
                            auth["full_name_en"],
                            auth["is_internal"]
                        ))
                        res_id = cur.fetchone()["id"]
                        researcher_map[auth_key] = res_id
                        stats["inserted_researchers"] += 1

                    if order_idx == 1:
                        lead_researcher_id = res_id

                    role = "First Author" if order_idx == 1 else ("Corresponding Author" if order_idx == len(parsed_authors) else "Co-Author")

                    cur.execute("""
                        INSERT INTO publication_authors (publication_id, researcher_id, author_role, author_order)
                        VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING;
                    """, (pub_id, res_id, role, order_idx))
                    stats["inserted_authors_links"] += 1

                # Update lead_researcher_id on publication
                if lead_researcher_id:
                    cur.execute(
                        "UPDATE publications SET lead_researcher_id = %s WHERE id = %s;",
                        (lead_researcher_id, pub_id)
                    )
                department_id = upsert_department(cur, row.get("faculty"))
                if department_id:
                    cur.execute(
                        "UPDATE researchers SET department_id = COALESCE(department_id, %s) WHERE id IN (SELECT researcher_id FROM publication_authors WHERE publication_id = %s)",
                        (department_id, pub_id),
                    )
                sync_publication_departments(cur, pub_id)

                # 4. Handle SDG Goals
                sdg_raw = row.get("sdg")
                sdg_codes = parse_sdg_tags(sdg_raw)
                for code in sdg_codes:
                    if code in sdg_map:
                        sdg_id = sdg_map[code]
                        cur.execute("""
                            INSERT INTO publication_sdgs (publication_id, sdg_id)
                            VALUES (%s, %s) ON CONFLICT DO NOTHING;
                        """, (pub_id, sdg_id))
                        stats["inserted_sdgs"] += 1



            conn.commit()
            logger.info(f"✓ Ingested successfully: {stats}")
            return stats


# ============================================================================
# API ENDPOINTS & CATALOG
# ============================================================================

@app.route("/api", methods=["GET"])
def api_index():
    """API catalog and documentation"""
    return jsonify({
        "name": "KMUTNB Applied Science Research Publication Management API",
        "version": "2.0.0",
        "status": "online",
        "endpoints": [
            {"path": "/api/health", "methods": ["GET"], "description": "System health check"},
            {"path": "/api/stats", "methods": ["GET"], "description": "Dashboard KPI summary statistics"},
            {"path": "/api/publications", "methods": ["GET", "POST"], "description": "List or create publications"},
            {"path": "/api/publications/<id>", "methods": ["GET", "PUT", "DELETE"], "description": "Get, update, or delete publication"},
            {"path": "/api/publications/export", "methods": ["GET"], "description": "Export publications to Excel (.xlsx) or CSV"},
            {"path": "/api/upload", "methods": ["POST"], "description": "Upload and ingest Excel publication dataset"},
            {"path": "/api/researchers", "methods": ["GET", "POST"], "description": "List or create researchers"},
            {"path": "/api/researchers/<id>", "methods": ["GET", "PUT", "DELETE"], "description": "Get researcher profile, update, or delete"},
            {"path": "/api/faculties", "methods": ["GET"], "description": "List faculties"},
            {"path": "/api/journals", "methods": ["GET"], "description": "List journals"},
            {"path": "/api/sdg-goals", "methods": ["GET"], "description": "List SDG goals"}
        ]
    })


@app.route("/api/health", methods=["GET"])
def health_check():
    """Health check endpoint"""
    return jsonify({"status": "ok", "message": "KMUTNB Research API is running"})


@app.route("/api/realtime/status", methods=["GET"])
def realtime_status():
    """Return real-time SSE broker status and active subscriber metrics."""
    return jsonify(realtime_broker.get_status())


@app.route("/api/search/instant", methods=["GET"])
def instant_search():
    """Sub-millisecond Hybrid Inverted Index + Character Trigram + Prefix Trie search."""
    q = request.args.get("q", "").strip()
    doc_type = request.args.get("type", "ALL").strip()
    limit = min(40, max(1, request.args.get("limit", 12, type=int) or 12))
    return jsonify(search_engine.search(q, doc_type=doc_type, limit=limit))


@app.route("/api/search/index", methods=["GET"])
def search_index_bundle():
    """Compact searchable index payload for 0ms client-side instant search."""
    payload = search_engine.export_client_index()
    resp = jsonify(payload)
    resp.headers["Cache-Control"] = "public, max-age=30"
    return resp


@app.route("/api/events/stream", methods=["GET"])
def realtime_events_stream():
    """Server-Sent Events (SSE) endpoint pushing live data updates to connected clients."""
    last_event_header = request.headers.get("Last-Event-ID") or request.args.get("last_event_id")
    last_event_id = None
    if last_event_header:
        try:
            last_event_id = int(last_event_header)
        except ValueError:
            last_event_id = None

    def event_generator():
        client_queue, missed_events = realtime_broker.subscribe(last_event_id=last_event_id)
        try:
            # Suggest browser auto-reconnect interval (3s)
            yield "retry: 3000\n\n"
            yield realtime_broker.format_sse("connected", realtime_broker.get_status())

            # Replay any missed events on reconnect
            for missed in missed_events:
                yield realtime_broker.format_sse("data_changed", missed, event_id=missed["id"])

            while True:
                try:
                    event = client_queue.get(timeout=20)
                    yield realtime_broker.format_sse("data_changed", event, event_id=event["id"])
                except queue.Empty:
                    # Keep-alive comment prevents idle proxy/browser timeouts
                    yield ": heartbeat\n\n"
        except GeneratorExit:
            pass
        finally:
            realtime_broker.unsubscribe(client_queue)

    response = Response(
        stream_with_context(event_generator()),
        mimetype="text/event-stream",
    )
    response.headers["Cache-Control"] = "no-cache, no-transform"
    response.headers["Connection"] = "keep-alive"
    response.headers["X-Accel-Buffering"] = "no"
    return response


# ============================================================================
# RELATIONAL SYNC HELPERS (FOR CRUD APIS)
# ============================================================================

def upsert_journal_by_name(cur, journal_name, issn=None):
    """Find existing journal by name or insert new one"""
    if not journal_name:
        return None
    j_clean = journal_name.strip()
    cur.execute("SELECT id, issn FROM journals WHERE LOWER(journal_name) = LOWER(%s) LIMIT 1;", (j_clean,))
    existing = cur.fetchone()
    if existing:
        if issn and not existing.get("issn"):
            cur.execute("UPDATE journals SET issn = %s WHERE id = %s;", (issn.strip(), existing["id"]))
        return existing["id"]

    cur.execute(
        "INSERT INTO journals (journal_name, issn) VALUES (%s, %s) RETURNING id;",
        (j_clean, issn.strip() if issn else None)
    )
    return cur.fetchone()["id"]


def sync_publication_authors(cur, pub_id, authors_list):
    """
    Synchronize authors for a publication.
    authors_list can be:
    1) list of dicts: [{'researcher_id': 1, 'author_role': 'First Author', 'author_order': 1}, ...]
    2) comma-separated string of names
    Returns lead_researcher_id
    """
    cur.execute("DELETE FROM publication_authors WHERE publication_id = %s;", (pub_id,))
    if not authors_list:
        return None

    items = []
    if isinstance(authors_list, str):
        parsed = split_authors(authors_list)
        for idx, a in enumerate(parsed, start=1):
            items.append({
                "prefix_title": a.get("prefix"),
                "full_name_th": a.get("full_name_th") or a.get("name"),
                "full_name_en": a.get("full_name_en"),
                "is_internal": a.get("is_internal", True),
                "author_role": "First Author" if idx == 1 else "Co-Author",
                "author_order": idx
            })
    elif isinstance(authors_list, list):
        items = authors_list

    lead_id = None
    for idx, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            continue
        res_id = item.get("researcher_id")
        if not res_id:
            from research_importer import normalize_person_name, split_prefix_and_name

            raw_th = clean_str(item.get("full_name_th") or item.get("name") or "")
            raw_en = clean_str(item.get("full_name_en") or "")
            p_th, name_th = split_prefix_and_name(raw_th or "")
            p_en, name_en = split_prefix_and_name(raw_en or "")
            name_th = clean_str(name_th)
            name_en = clean_str(name_en)
            if not name_th and not name_en:
                continue
            cur.execute("""
                SELECT id FROM researchers 
                WHERE (full_name_th IS NOT NULL AND LOWER(full_name_th) = LOWER(%s))
                   OR (full_name_en IS NOT NULL AND LOWER(full_name_en) = LOWER(%s))
                LIMIT 1;
            """, (name_th or "", name_en or ""))
            found = cur.fetchone()
            if not found:
                norm_lookup = normalize_person_name(name_th or name_en or "")
                if norm_lookup:
                    cur.execute(
                        "SELECT researcher_id AS id FROM researcher_aliases WHERE alias_norm = %s LIMIT 1;",
                        (norm_lookup,),
                    )
                    found = cur.fetchone()
            if found:
                res_id = found["id"]
            else:
                prefix = clean_str(item.get("prefix_title")) or p_th or p_en
                is_internal = item.get("is_internal", True)
                cur.execute("""
                    INSERT INTO researchers (prefix_title, full_name_th, full_name_en, is_internal)
                    VALUES (%s, %s, %s, %s) RETURNING id;
                """, (prefix, name_th or name_en, name_en, is_internal))
                res_id = cur.fetchone()["id"]

        order = item.get("author_order", idx)
        role = item.get("author_role") or ("First Author" if order == 1 else "Co-Author")

        cur.execute("""
            INSERT INTO publication_authors (publication_id, researcher_id, author_role, author_order)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT DO NOTHING;
        """, (pub_id, res_id, role, order))

        if order == 1 or lead_id is None:
            lead_id = res_id

    return lead_id


def sync_publication_sdgs(cur, pub_id, sdg_items):
    """Synchronize SDG goals for a publication"""
    cur.execute("DELETE FROM publication_sdgs WHERE publication_id = %s;", (pub_id,))
    if not sdg_items:
        return

    codes = []
    if isinstance(sdg_items, str):
        codes = parse_sdg_tags(sdg_items)
    elif isinstance(sdg_items, list):
        for item in sdg_items:
            if isinstance(item, int):
                codes.append(f"SDG-{item}")
            elif isinstance(item, str):
                for c in parse_sdg_tags(item):
                    if c not in codes:
                        codes.append(c)
            elif isinstance(item, dict) and "code" in item:
                codes.append(item["code"])

    for code in set(codes):
        cur.execute("SELECT id FROM sdg_goals WHERE sdg_code = %s;", (code,))
        sdg_row = cur.fetchone()
        if sdg_row:
            cur.execute("""
                INSERT INTO publication_sdgs (publication_id, sdg_id)
                VALUES (%s, %s)
                ON CONFLICT DO NOTHING;
            """, (pub_id, sdg_row["id"]))


# ============================================================================
# PUBLICATIONS APIS (RICH RELATIONAL DATA & CRUD)
# ============================================================================

@app.route("/api/publications", methods=["GET"])
def get_publications():
    """
    Get all publications with filters and search:
    - q: search keyword in title, author, journal, doi
    - quartile: filter by Q1, Q2, Q3, Q4
    - year: filter by publication year
    - sdg: filter by SDG code (e.g. SDG-7)
    - limit, offset: pagination
    """
    try:
        q = request.args.get("q", "").strip()
        quartile = request.args.get("quartile", "").strip().upper()
        publication_type = normalize_publication_type(request.args.get("publication_type")) if request.args.get("publication_type") else ""
        department = request.args.get("department", "").strip()
        year = request.args.get("year", "").strip()
        sdg = request.args.get("sdg", "").strip().upper()
        database_source = request.args.get("database_source", "").strip()
        collab = request.args.get("collab", "").strip().upper()
        limit_param = request.args.get("limit")
        offset = request.args.get("offset", 0, type=int)

        query = """
            SELECT
                p.id,
                p.title_th,
                p.title_en,
                p.publication_type,
                p.related_project,
                p.is_student_graduation,
                p.database_source,
                p.volume,
                p.issue_number,
                p.page_range,
                p.doi,
                p.scopus_id,
                p.external_url,
                p.quartile,
                p.percentile,
                p.accepted_date,
                p.online_first_date,
                p.published_date,
                EXTRACT(YEAR FROM p.published_date)::INT as publication_year,
                p.status,
                j.id as journal_id,
                j.journal_name,
                j.issn,
                r_lead.full_name_th as lead_researcher_name,
                ir.sheet_name as source_sheet,
                ir.source_row as source_row_number,
                ib.source_file as source_file,
                COALESCE(ir.raw_data->>'ประเภทบทความวารสาร', ir.raw_data->>'ประเภทบทความประชุมวิชาการ') as excel_pub_subtype,
                ir.raw_data->>'ชื่อการประชุม' as conference_name,
                ir.raw_data->>'สถานที่จัดการประชุม' as conference_location,
                ir.raw_data->>'ประเทศ' as conference_country,
                ir.raw_data->>'ระดับบทความ' as conference_level,
                ir.raw_data->>'วันที่เริ่มการประชุม (พ.ศ.)' as conference_start_date,
                ir.raw_data->>'วันที่สิ้นสุดการประชุม (พ.ศ.)' as conference_end_date,
                ir.raw_data->>'ตำแหน่งในทีม' as team_roles,
                ir.raw_data->>'แหล่งที่มาของข้อมูล' as data_source_origin,
                ir.raw_data->>'หัวหน้าทีม/เจ้าของผลงาน' as excel_lead_author,
                EXISTS (
                    SELECT 1 FROM publication_authors pa_ext
                    JOIN researchers r_ext ON pa_ext.researcher_id = r_ext.id
                    WHERE pa_ext.publication_id = p.id
                    AND NOT COALESCE(r_ext.is_internal, TRUE)
                ) as has_external_coauthor,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'id', pa.id,
                                'researcher_id', r.id,
                                'full_name_th', r.full_name_th,
                                'full_name_en', r.full_name_en,
                                'prefix_title', r.prefix_title,
                                'academic_position', r.academic_position,
                                'is_internal', COALESCE(r.is_internal, TRUE),
                                'author_role', pa.author_role,
                                'author_order', pa.author_order,
                                'faculty_name', f.name_th,
                                'department_name', d.name
                            ) ORDER BY pa.author_order ASC
                        )
                        FROM publication_authors pa
                        JOIN researchers r ON pa.researcher_id = r.id
                        LEFT JOIN faculties f ON r.faculty_id = f.id
                        LEFT JOIN departments d ON r.department_id = d.id
                        WHERE pa.publication_id = p.id
                    ), '[]'::json
                ) as authors,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'name', d.name,
                                'author_count', pd.author_count,
                                'is_primary', pd.is_primary
                            ) ORDER BY d.name
                        )
                        FROM publication_departments pd
                        JOIN departments d ON pd.department_id = d.id
                        WHERE pd.publication_id = p.id
                    ), '[]'::json
                ) as departments,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'id', g.id,
                                'code', g.sdg_code,
                                'description_th', g.description_th
                            ) ORDER BY g.id ASC
                        )
                        FROM publication_sdgs ps
                        JOIN sdg_goals g ON ps.sdg_id = g.id
                        WHERE ps.publication_id = p.id
                    ), '[]'::json
                ) as sdgs
            FROM publications p
            LEFT JOIN journals j ON p.journal_id = j.id
            LEFT JOIN researchers r_lead ON p.lead_researcher_id = r_lead.id
            LEFT JOIN import_rows ir ON ir.id = COALESCE(
                p.source_row_id,
                (SELECT psr.source_row_id FROM publication_source_rows psr WHERE psr.publication_id = p.id LIMIT 1)
            )
            LEFT JOIN import_batches ib ON ib.id = ir.batch_id
            WHERE 1=1
        """
        params = []

        if q:
            query += """
                AND (
                    p.title_en ILIKE %s
                    OR p.title_th ILIKE %s
                    OR j.journal_name ILIKE %s
                    OR p.doi ILIKE %s
                    OR p.scopus_id ILIKE %s
                    OR p.database_source ILIKE %s
                    OR p.related_project ILIKE %s
                    OR EXISTS (
                        SELECT 1 FROM publication_authors pa2
                        JOIN researchers r2 ON pa2.researcher_id = r2.id
                        WHERE pa2.publication_id = p.id
                        AND (r2.full_name_th ILIKE %s OR r2.full_name_en ILIKE %s)
                    )
                )
            """
            search_param = f"%{q}%"
            params.extend([search_param] * 9)

        if quartile and quartile != "ALL":
            query += " AND p.quartile = %s"
            params.append(quartile)

        if publication_type and publication_type != "ALL":
            if publication_type == "Journal Article":
                query += " AND (p.publication_type NOT ILIKE '%%proceeding%%' AND p.publication_type NOT ILIKE '%%conference%%' AND p.publication_type NOT ILIKE '%%chapter%%')"
            else:
                query += " AND p.publication_type = %s"
                params.append(publication_type)

        if database_source and database_source.upper() != "ALL":
            query += " AND p.database_source ILIKE %s"
            params.append(f"%{database_source}%")

        if collab == "EXTERNAL_COAUTHOR":
            query += """
                AND EXISTS (
                    SELECT 1 FROM publication_authors pa_c
                    JOIN researchers r_c ON pa_c.researcher_id = r_c.id
                    WHERE pa_c.publication_id = p.id
                    AND NOT COALESCE(r_c.is_internal, TRUE)
                )
            """
        elif collab == "GRADUATION":
            query += " AND UPPER(TRIM(COALESCE(p.is_student_graduation, ''))) = 'Y'"

        if department and department != "ALL":
            dept_upper = department.upper()
            if dept_upper == "UNASSIGNED":
                query += """
                    AND NOT EXISTS (
                        SELECT 1
                        FROM publication_departments pd_filter
                        WHERE pd_filter.publication_id = p.id
                    )
                """
            elif dept_upper == "OTHER_FACULTY":
                query += """
                    AND NOT EXISTS (
                        SELECT 1
                        FROM publication_departments pd_filter
                        WHERE pd_filter.publication_id = p.id
                    )
                    AND EXISTS (
                        SELECT 1
                        FROM publication_authors pa_f
                        JOIN researchers r_f ON pa_f.researcher_id = r_f.id
                        WHERE pa_f.publication_id = p.id
                        AND COALESCE(r_f.is_internal, TRUE) = TRUE
                        AND (COALESCE(r_f.full_name_th, '') ~ '[ก-๙]' OR COALESCE(r_f.full_name_en, '') ~ '[ก-๙]')
                    )
                """
            elif dept_upper == "NO_INTERNAL":
                query += """
                    AND NOT EXISTS (
                        SELECT 1
                        FROM publication_departments pd_filter
                        WHERE pd_filter.publication_id = p.id
                    )
                    AND NOT EXISTS (
                        SELECT 1
                        FROM publication_authors pa_f
                        JOIN researchers r_f ON pa_f.researcher_id = r_f.id
                        WHERE pa_f.publication_id = p.id
                        AND COALESCE(r_f.is_internal, TRUE) = TRUE
                    )
                """
            else:
                query += """
                    AND EXISTS (
                        SELECT 1
                        FROM publication_departments pd_filter
                        JOIN departments d_filter ON pd_filter.department_id = d_filter.id
                        WHERE pd_filter.publication_id = p.id
                        AND d_filter.name = %s
                    )
                """
                params.append(department)

        if year and year != "ALL":
            try:
                y_val = int(year)
                query += " AND EXTRACT(YEAR FROM p.published_date) = %s"
                params.append(y_val)
            except ValueError:
                pass

        if sdg and sdg != "ALL":
            query += """
                AND EXISTS (
                    SELECT 1 FROM publication_sdgs ps2
                    JOIN sdg_goals g2 ON ps2.sdg_id = g2.id
                    WHERE ps2.publication_id = p.id
                    AND (g2.sdg_code = %s OR g2.sdg_code = %s)
                )
            """
            clean_sdg = sdg if sdg.startswith("SDG-") else f"SDG-{sdg}"
            params.extend([clean_sdg, sdg])

        query += " ORDER BY p.published_date DESC NULLS LAST, p.id DESC"
        if limit_param and limit_param.isdigit() and int(limit_param) > 0:
            query += " LIMIT %s OFFSET %s;"
            params.extend([int(limit_param), offset])
        else:
            query += ";"

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(query, tuple(params))
                records = []
                for row in cur.fetchall():
                    item = dict(row)
                    for date_col in ("accepted_date", "online_first_date", "published_date"):
                        if item.get(date_col) is not None and hasattr(item[date_col], "isoformat"):
                            item[date_col] = item[date_col].isoformat()
                    if item.get("percentile") is not None:
                        item["percentile"] = float(item["percentile"])
                    item["unmapped_department_reason"] = compute_unmapped_department_reason(item)
                    records.append(item)
                return jsonify(records)
    except Exception as e:
        logger.error(f"Error fetching publications: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/publications/<int:pub_id>", methods=["GET"])
def get_publication_by_id(pub_id):
    """Get single publication details"""
    try:
        query = """
            SELECT
                p.*,
                EXTRACT(YEAR FROM p.published_date)::INT as publication_year,
                j.journal_name,
                j.issn,
                r_lead.full_name_th as lead_researcher_name,
                ir.sheet_name as source_sheet,
                ir.source_row as source_row_number,
                ir.raw_data as source_raw_data,
                ib.source_file as source_file,
                COALESCE(ir.raw_data->>'ประเภทบทความวารสาร', ir.raw_data->>'ประเภทบทความประชุมวิชาการ') as excel_pub_subtype,
                ir.raw_data->>'ชื่อการประชุม' as conference_name,
                ir.raw_data->>'สถานที่จัดการประชุม' as conference_location,
                ir.raw_data->>'ประเทศ' as conference_country,
                ir.raw_data->>'ระดับบทความ' as conference_level,
                ir.raw_data->>'วันที่เริ่มการประชุม (พ.ศ.)' as conference_start_date,
                ir.raw_data->>'วันที่สิ้นสุดการประชุม (พ.ศ.)' as conference_end_date,
                ir.raw_data->>'ตำแหน่งในทีม' as team_roles,
                ir.raw_data->>'แหล่งที่มาของข้อมูล' as data_source_origin,
                ir.raw_data->>'หัวหน้าทีม/เจ้าของผลงาน' as excel_lead_author,
                EXISTS (
                    SELECT 1 FROM publication_authors pa_ext
                    JOIN researchers r_ext ON pa_ext.researcher_id = r_ext.id
                    WHERE pa_ext.publication_id = p.id
                    AND NOT COALESCE(r_ext.is_internal, TRUE)
                ) as has_external_coauthor,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'id', pa.id,
                                'researcher_id', r.id,
                                'full_name_th', r.full_name_th,
                                'full_name_en', r.full_name_en,
                                'prefix_title', r.prefix_title,
                                'academic_position', r.academic_position,
                                'is_internal', COALESCE(r.is_internal, TRUE),
                                'author_role', pa.author_role,
                                'author_order', pa.author_order,
                                'faculty_name', f.name_th,
                                'department_name', d.name
                            ) ORDER BY pa.author_order ASC
                        )
                        FROM publication_authors pa
                        JOIN researchers r ON pa.researcher_id = r.id
                        LEFT JOIN faculties f ON r.faculty_id = f.id
                        LEFT JOIN departments d ON r.department_id = d.id
                        WHERE pa.publication_id = p.id
                    ), '[]'::json
                ) as authors,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'name', d.name,
                                'author_count', pd.author_count,
                                'is_primary', pd.is_primary
                            ) ORDER BY d.name
                        )
                        FROM publication_departments pd
                        JOIN departments d ON pd.department_id = d.id
                        WHERE pd.publication_id = p.id
                    ), '[]'::json
                ) as departments,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'id', g.id,
                                'code', g.sdg_code,
                                'description_th', g.description_th
                            ) ORDER BY g.id ASC
                        )
                        FROM publication_sdgs ps
                        JOIN sdg_goals g ON ps.sdg_id = g.id
                        WHERE ps.publication_id = p.id
                    ), '[]'::json
                ) as sdgs
            FROM publications p
            LEFT JOIN journals j ON p.journal_id = j.id
            LEFT JOIN researchers r_lead ON p.lead_researcher_id = r_lead.id
            LEFT JOIN import_rows ir ON ir.id = COALESCE(
                p.source_row_id,
                (SELECT psr.source_row_id FROM publication_source_rows psr WHERE psr.publication_id = p.id LIMIT 1)
            )
            LEFT JOIN import_batches ib ON ib.id = ir.batch_id
            WHERE p.id = %s;
        """
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(query, (pub_id,))
                record = cur.fetchone()
                if record:
                    item = dict(record)
                    for date_col in ("accepted_date", "online_first_date", "published_date", "created_at", "updated_at"):
                        if item.get(date_col) is not None and hasattr(item[date_col], "isoformat"):
                            item[date_col] = item[date_col].isoformat()
                    if item.get("percentile") is not None:
                        item["percentile"] = float(item["percentile"])

                    # Attach linked research project deadline/extension info if related_project matches
                    linked_project = None
                    rel_text = (item.get("related_project") or "").strip()
                    if rel_text:
                        cur.execute(
                            """
                            SELECT id FROM research_projects
                            WHERE LOWER(TRIM(COALESCE(title_th, ''))) = LOWER(%s)
                               OR title_th ILIKE %s
                               OR project_code ILIKE %s
                            ORDER BY fiscal_year DESC NULLS LAST, id DESC
                            LIMIT 1;
                            """,
                            (rel_text, f"%{rel_text[:30]}%", f"%{rel_text[:20]}%"),
                        )
                        match_proj = cur.fetchone()
                        if match_proj:
                            full_proj = _fetch_single_project_detail(cur, match_proj["id"])
                            if full_proj:
                                linked_project = {
                                    "id": full_proj["id"],
                                    "project_code": full_proj.get("project_code"),
                                    "title_th": full_proj.get("title_th"),
                                    "status": full_proj.get("status"),
                                    "status_group": full_proj.get("status_group"),
                                    "has_extension": full_proj.get("has_extension"),
                                    "extended_end_date_th": full_proj.get("extended_end_date_th"),
                                    "contract_start_date_th": full_proj.get("contract_start_date_th"),
                                    "contract_end_date_th": full_proj.get("contract_end_date_th"),
                                    "is_overdue": full_proj.get("is_overdue"),
                                    "deadline_alert_text": full_proj.get("deadline_alert_text"),
                                }
                    item["linked_project"] = linked_project
                    item["unmapped_department_reason"] = compute_unmapped_department_reason(item)
                    return jsonify(item)
                return jsonify({"error": "Publication not found"}), 404
    except Exception as e:
        logger.error(f"Error fetching publication {pub_id}: {e}")
        return jsonify({"error": str(e)}), 500


@app.route("/api/publications", methods=["POST"])
def create_publication():
    """
    Create a new publication with optional author and SDG mappings.
    JSON payload:
    - title_en (required if title_th not provided)
    - title_th
    - publication_type (default: 'Article')
    - journal_name, issn, or journal_id
    - volume, issue_number, page_range, doi, scopus_id, external_url
    - quartile (Q1-Q4), percentile
    - published_date (YYYY-MM-DD) or publication_year (YYYY)
    - status ('Active')
    - authors: list of authors or string
    - sdgs: list of SDG codes or string
    """
    try:
        data = request.get_json(force=True, silent=True) or {}
        title_en = clean_str(data.get("title_en"))
        title_th = clean_str(data.get("title_th"))

        if not title_en and not title_th:
            return jsonify({"error": "ต้องระบุชื่อบทความภาษาอังกฤษ (title_en) หรือภาษาไทย (title_th)"}), 400
        if not title_en:
            title_en = title_th

        pub_type = normalize_publication_type(data.get("publication_type"))
        volume = clean_str(data.get("volume"))
        issue = clean_str(data.get("issue_number") or data.get("issue"))
        pages = clean_str(data.get("page_range") or data.get("pages"))
        doi = clean_str(data.get("doi"))
        scopus_id = clean_str(data.get("scopus_id"))
        url = clean_str(data.get("external_url") or data.get("url"))
        quartile = normalize_quartile(data.get("quartile"))
        status = clean_str(data.get("status")) or "Active"

        percentile = None
        if data.get("percentile") is not None:
            try:
                percentile = float(str(data.get("percentile")).replace("%", "").strip())
            except (ValueError, TypeError):
                pass

        published_date = None
        if data.get("published_date"):
            try:
                published_date = datetime.date.fromisoformat(str(data.get("published_date"))[:10])
            except (ValueError, TypeError):
                pass
        elif data.get("publication_year"):
            try:
                y = int(data.get("publication_year"))
                if y > 2400:
                    y -= 543
                if 1900 <= y <= 2100:
                    published_date = datetime.date(y, 1, 1)
            except (ValueError, TypeError):
                pass

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                # Resolve journal
                journal_id = data.get("journal_id")
                if not journal_id and data.get("journal_name"):
                    journal_id = upsert_journal_by_name(cur, data.get("journal_name"), data.get("issn"))

                cur.execute("""
                    INSERT INTO publications 
                    (title_th, title_en, publication_type, journal_id, volume, issue_number,
                     page_range, doi, scopus_id, external_url, quartile, percentile, 
                     published_date, status)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id;
                """, (
                    title_th, title_en, pub_type, journal_id, volume, issue,
                    pages, doi, scopus_id, url, quartile, percentile, published_date, status
                ))
                new_pub_id = cur.fetchone()["id"]

                # Sync authors
                lead_researcher_id = sync_publication_authors(cur, new_pub_id, data.get("authors"))
                if lead_researcher_id:
                    cur.execute("UPDATE publications SET lead_researcher_id = %s WHERE id = %s;", (lead_researcher_id, new_pub_id))
                sync_publication_departments(cur, new_pub_id)

                # Sync SDGs
                sync_publication_sdgs(cur, new_pub_id, data.get("sdgs"))

            conn.commit()

        realtime_broker.publish(
            entity="publications",
            action="created",
            record_id=new_pub_id,
            summary=f"เพิ่มผลงานตีพิมพ์ใหม่: {(clean_str(data.get('title_en')) or '')[:80]}",
        )

        return jsonify({
            "success": True,
            "id": new_pub_id,
            "message": "สร้างผลงานวิจัยใหม่สำเร็จ"
        }), 201
    except Exception as e:
        logger.error(f"Error creating publication: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/publications/<int:pub_id>", methods=["PUT"])
def update_publication(pub_id):
    """Update publication fields, journal, authors, and SDGs"""
    try:
        data = request.get_json(force=True, silent=True) or {}
        if not data:
            return jsonify({"error": "No update data provided"}), 400

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                # Check existence
                cur.execute("SELECT id FROM publications WHERE id = %s;", (pub_id,))
                if not cur.fetchone():
                    return jsonify({"error": "Publication not found"}), 404

                fields = []
                params = []

                if "title_en" in data:
                    fields.append("title_en = %s")
                    params.append(clean_str(data["title_en"]))
                if "title_th" in data:
                    fields.append("title_th = %s")
                    params.append(clean_str(data["title_th"]))
                if "publication_type" in data:
                    fields.append("publication_type = %s")
                    params.append(normalize_publication_type(data["publication_type"]))
                if "volume" in data:
                    fields.append("volume = %s")
                    params.append(clean_str(data["volume"]))
                if "issue_number" in data or "issue" in data:
                    fields.append("issue_number = %s")
                    params.append(clean_str(data.get("issue_number") or data.get("issue")))
                if "page_range" in data or "pages" in data:
                    fields.append("page_range = %s")
                    params.append(clean_str(data.get("page_range") or data.get("pages")))
                if "doi" in data:
                    fields.append("doi = %s")
                    params.append(clean_str(data["doi"]))
                if "scopus_id" in data:
                    fields.append("scopus_id = %s")
                    params.append(clean_str(data["scopus_id"]))
                if "external_url" in data or "url" in data:
                    fields.append("external_url = %s")
                    params.append(clean_str(data.get("external_url") or data.get("url")))
                if "quartile" in data:
                    fields.append("quartile = %s")
                    params.append(normalize_quartile(data["quartile"]))
                if "percentile" in data:
                    p_val = None
                    if data["percentile"] is not None:
                        try:
                            p_val = float(str(data["percentile"]).replace("%", "").strip())
                        except (ValueError, TypeError):
                            pass
                    fields.append("percentile = %s")
                    params.append(p_val)
                if "status" in data:
                    fields.append("status = %s")
                    params.append(clean_str(data["status"]) or "Active")

                if "published_date" in data:
                    p_date = None
                    if data["published_date"]:
                        try:
                            p_date = datetime.date.fromisoformat(str(data["published_date"])[:10])
                        except (ValueError, TypeError):
                            pass
                    fields.append("published_date = %s")
                    params.append(p_date)
                elif "publication_year" in data:
                    p_date = None
                    if data["publication_year"]:
                        try:
                            y = int(data["publication_year"])
                            if y > 2400:
                                y -= 543
                            if 1900 <= y <= 2100:
                                p_date = datetime.date(y, 1, 1)
                        except (ValueError, TypeError):
                            pass
                    fields.append("published_date = %s")
                    params.append(p_date)

                # Journal handling
                if "journal_id" in data and data["journal_id"] is not None:
                    fields.append("journal_id = %s")
                    params.append(data["journal_id"])
                elif "journal_name" in data:
                    j_id = upsert_journal_by_name(cur, data.get("journal_name"), data.get("issn"))
                    fields.append("journal_id = %s")
                    params.append(j_id)

                # Always update updated_at
                fields.append("updated_at = NOW()")

                if fields:
                    query = f"UPDATE publications SET {', '.join(fields)} WHERE id = %s;"
                    params.append(pub_id)
                    cur.execute(query, tuple(params))

                # Update authors if passed
                if "authors" in data:
                    lead_id = sync_publication_authors(cur, pub_id, data["authors"])
                    if lead_id:
                        cur.execute("UPDATE publications SET lead_researcher_id = %s WHERE id = %s;", (lead_id, pub_id))
                    cur.execute("DELETE FROM publication_departments WHERE publication_id = %s;", (pub_id,))
                    sync_publication_departments(cur, pub_id)

                # Update SDGs if passed
                if "sdgs" in data:
                    sync_publication_sdgs(cur, pub_id, data["sdgs"])

            conn.commit()

        realtime_broker.publish(
            entity="publications",
            action="updated",
            record_id=pub_id,
            summary="อัปเดตรายละเอียดผลงานตีพิมพ์",
        )

        return jsonify({
            "success": True,
            "id": pub_id,
            "message": "อัปเดตข้อมูลผลงานวิจัยสำเร็จ"
        })
    except Exception as e:
        logger.error(f"Error updating publication {pub_id}: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/publications/<int:pub_id>", methods=["DELETE"])
def delete_publication(pub_id):
    """Delete a publication and associated relational mappings"""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id, title_en FROM publications WHERE id = %s;", (pub_id,))
                pub = cur.fetchone()
                if not pub:
                    return jsonify({"error": "Publication not found"}), 404



                # Delete publication (cascades to publication_authors and publication_sdgs)
                cur.execute("DELETE FROM publications WHERE id = %s;", (pub_id,))
            conn.commit()

        realtime_broker.publish(
            entity="publications",
            action="deleted",
            record_id=pub_id,
            summary="ลบรายการผลงานตีพิมพ์ออกจากระบบ",
        )

        return jsonify({
            "success": True,
            "id": pub_id,
            "message": "ลบผลงานวิจัยเรียบร้อยแล้ว"
        })
    except Exception as e:
        logger.error(f"Error deleting publication {pub_id}: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/publications/export", methods=["GET"])
def export_publications():
    """
    Export filtered publications to Excel (.xlsx) or CSV:
    Query params:
    - q: search keyword
    - quartile: filter Q1-Q4
    - year: filter year
    - sdg: filter SDG
    - format: 'xlsx' (default) or 'csv'
    """
    try:
        q = request.args.get("q", "").strip()
        quartile = request.args.get("quartile", "").strip().upper()
        publication_type = normalize_publication_type(request.args.get("publication_type")) if request.args.get("publication_type") else ""
        database_source = request.args.get("database_source", "").strip()
        collab = request.args.get("collab", "").strip().upper()
        department = request.args.get("department", "").strip()
        year = request.args.get("year", "").strip()
        sdg = request.args.get("sdg", "").strip().upper()
        export_format = request.args.get("format", "xlsx").strip().lower()

        query = """
            SELECT 
                p.id,
                p.title_en,
                p.title_th,
                p.publication_type,
                p.volume,
                p.issue_number,
                p.page_range,
                p.doi,
                p.scopus_id,
                p.external_url,
                p.quartile,
                p.percentile,
                p.published_date,
                EXTRACT(YEAR FROM p.published_date)::INT as publication_year,
                p.status,
                j.journal_name,
                j.issn,
                r_lead.full_name_th as lead_researcher_name,
                COALESCE(
                    (
                        SELECT string_agg(
                            COALESCE(r.full_name_th, r.full_name_en), ', ' 
                            ORDER BY pa.author_order ASC
                        )
                        FROM publication_authors pa
                        JOIN researchers r ON pa.researcher_id = r.id
                        WHERE pa.publication_id = p.id
                    ), ''
                ) as authors_str,
                COALESCE(
                    (
                        SELECT string_agg(g.sdg_code, ', ' ORDER BY g.id ASC)
                        FROM publication_sdgs ps
                        JOIN sdg_goals g ON ps.sdg_id = g.id
                        WHERE ps.publication_id = p.id
                    ), ''
                ) as sdgs_str
            FROM publications p
            LEFT JOIN journals j ON p.journal_id = j.id
            LEFT JOIN researchers r_lead ON p.lead_researcher_id = r_lead.id
            LEFT JOIN import_rows ir ON ir.id = COALESCE(
                p.source_row_id,
                (SELECT psr.source_row_id FROM publication_source_rows psr WHERE psr.publication_id = p.id LIMIT 1)
            )
            LEFT JOIN import_batches ib ON ib.id = ir.batch_id
            WHERE 1=1
        """
        params = []

        if q:
            query += """
                AND (
                    p.title_en ILIKE %s
                    OR p.title_th ILIKE %s
                    OR j.journal_name ILIKE %s
                    OR p.doi ILIKE %s
                    OR p.scopus_id ILIKE %s
                    OR p.database_source ILIKE %s
                    OR p.related_project ILIKE %s
                    OR EXISTS (
                        SELECT 1 FROM publication_authors pa2
                        JOIN researchers r2 ON pa2.researcher_id = r2.id
                        WHERE pa2.publication_id = p.id
                        AND (r2.full_name_th ILIKE %s OR r2.full_name_en ILIKE %s)
                    )
                )
            """
            search_param = f"%{q}%"
            params.extend([search_param] * 9)

        if quartile and quartile != "ALL":
            query += " AND p.quartile = %s"
            params.append(quartile)

        if publication_type and publication_type != "ALL":
            if publication_type == "Journal Article":
                query += " AND (p.publication_type NOT ILIKE '%%proceeding%%' AND p.publication_type NOT ILIKE '%%conference%%' AND p.publication_type NOT ILIKE '%%chapter%%')"
            else:
                query += " AND p.publication_type = %s"
                params.append(publication_type)

        if database_source and database_source.upper() != "ALL":
            query += " AND p.database_source ILIKE %s"
            params.append(f"%{database_source}%")

        if collab == "EXTERNAL_COAUTHOR":
            query += """
                AND EXISTS (
                    SELECT 1 FROM publication_authors pa_c
                    JOIN researchers r_c ON pa_c.researcher_id = r_c.id
                    WHERE pa_c.publication_id = p.id
                    AND NOT COALESCE(r_c.is_internal, TRUE)
                )
            """
        elif collab == "GRADUATION":
            query += " AND UPPER(TRIM(COALESCE(p.is_student_graduation, ''))) = 'Y'"

        if department and department != "ALL":
            dept_upper = department.upper()
            if dept_upper == "UNASSIGNED":
                query += """
                    AND NOT EXISTS (
                        SELECT 1
                        FROM publication_departments pd_filter
                        WHERE pd_filter.publication_id = p.id
                    )
                """
            elif dept_upper == "OTHER_FACULTY":
                query += """
                    AND NOT EXISTS (
                        SELECT 1
                        FROM publication_departments pd_filter
                        WHERE pd_filter.publication_id = p.id
                    )
                    AND EXISTS (
                        SELECT 1
                        FROM publication_authors pa_f
                        JOIN researchers r_f ON pa_f.researcher_id = r_f.id
                        WHERE pa_f.publication_id = p.id
                        AND COALESCE(r_f.is_internal, TRUE) = TRUE
                        AND (COALESCE(r_f.full_name_th, '') ~ '[ก-๙]' OR COALESCE(r_f.full_name_en, '') ~ '[ก-๙]')
                    )
                """
            elif dept_upper == "NO_INTERNAL":
                query += """
                    AND NOT EXISTS (
                        SELECT 1
                        FROM publication_departments pd_filter
                        WHERE pd_filter.publication_id = p.id
                    )
                    AND NOT EXISTS (
                        SELECT 1
                        FROM publication_authors pa_f
                        JOIN researchers r_f ON pa_f.researcher_id = r_f.id
                        WHERE pa_f.publication_id = p.id
                        AND COALESCE(r_f.is_internal, TRUE) = TRUE
                    )
                """
            else:
                query += """
                    AND EXISTS (
                        SELECT 1
                        FROM publication_departments pd_filter
                        JOIN departments d_filter ON pd_filter.department_id = d_filter.id
                        WHERE pd_filter.publication_id = p.id
                        AND d_filter.name = %s
                    )
                """
                params.append(department)

        if year and year != "ALL":
            try:
                y_val = int(year)
                query += " AND EXTRACT(YEAR FROM p.published_date) = %s"
                params.append(y_val)
            except ValueError:
                pass

        if sdg and sdg != "ALL":
            query += """
                AND EXISTS (
                    SELECT 1 FROM publication_sdgs ps2
                    JOIN sdg_goals g2 ON ps2.sdg_id = g2.id
                    WHERE ps2.publication_id = p.id
                    AND (g2.sdg_code = %s OR g2.sdg_code = %s)
                )
            """
            clean_sdg = sdg if sdg.startswith("SDG-") else f"SDG-{sdg}"
            params.extend([clean_sdg, sdg])

        query += " ORDER BY p.published_date DESC NULLS LAST, p.id DESC;"

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(query, tuple(params))
                rows = cur.fetchall()

        # Build clean export rows
        export_data = []
        for idx, r in enumerate(rows, start=1):
            export_data.append({
                "ลำดับ": idx,
                "ชื่องานวิจัย (EN)": r["title_en"] or "",
                "ชื่องานวิจัย (TH)": r["title_th"] or "",
                "คณะผู้วิจัย": r["authors_str"] or "",
                "หัวหน้าทีมวิจัย": r["lead_researcher_name"] or "",
                "วารสาร": r["journal_name"] or "",
                "ISSN": r["issn"] or "",
                "ปีที่ตีพิมพ์": r["publication_year"] or "",
                "วันที่ตีพิมพ์": str(r["published_date"]) if r["published_date"] else "",
                "Quartile": r["quartile"] or "",
                "Percentile (%)": float(r["percentile"]) if r["percentile"] is not None else "",
                "ประเภทผลงาน": r["publication_type"] or "Article",
                "เล่มที่ (Volume)": r["volume"] or "",
                "ฉบับที่ (Issue)": r["issue_number"] or "",
                "เลขหน้า (Pages)": r["page_range"] or "",
                "DOI": r["doi"] or "",
                "Scopus ID": r["scopus_id"] or "",
                "URL": r["external_url"] or "",
                "เป้าหมาย SDG": r["sdgs_str"] or "",
                "สถานะ": r["status"] or "Active",
            })

        df_export = pd.DataFrame(export_data)
        file_date = datetime.date.today().strftime("%Y%m%d")

        if export_format == "csv":
            csv_str = df_export.to_csv(index=False, encoding="utf-8-sig")
            return send_file(
                BytesIO(csv_str.encode("utf-8-sig")),
                mimetype="text/csv; charset=utf-8",
                as_attachment=True,
                download_name=f"kmutnb_publications_{file_date}.csv"
            )
        else:
            output = BytesIO()
            with pd.ExcelWriter(output, engine="openpyxl") as writer:
                df_export.to_excel(writer, index=False, sheet_name="Publications")
                worksheet = writer.sheets["Publications"]
                for col in worksheet.columns:
                    max_len = max(len(str(cell.value or "")) for cell in col)
                    col_letter = col[0].column_letter
                    worksheet.column_dimensions[col_letter].width = min(max(max_len + 3, 12), 60)
            output.seek(0)
            return send_file(
                output,
                mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                as_attachment=True,
                download_name=f"kmutnb_publications_{file_date}.xlsx"
            )
    except Exception as e:
        logger.error(f"Error exporting publications: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


# ============================================================================
# STATS & DASHBOARD ANALYTICS API
# ============================================================================

@app.route("/api/stats", methods=["GET"])
def get_stats():
    """Get system summary statistics for the dashboard"""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                # 1. Total counts
                cur.execute("SELECT COUNT(*) as count FROM publications;")
                total_publications = cur.fetchone()["count"]

                cur.execute("SELECT COUNT(*) as count FROM researchers;")
                total_researchers = cur.fetchone()["count"]

                cur.execute("SELECT COUNT(*) as count FROM journals;")
                total_journals = cur.fetchone()["count"]

                cur.execute("SELECT COUNT(*) as count FROM research_projects;")
                total_projects = cur.fetchone()["count"]

                # Plan KPIs (Target: 290 Scopus, 80 International, 4 Industry)
                cur.execute("""
                    SELECT COUNT(DISTINCT p.id) as count 
                    FROM publications p 
                    JOIN publication_authors pa ON p.id = pa.publication_id 
                    JOIN researchers r ON pa.researcher_id = r.id 
                    WHERE r.is_internal = FALSE;
                """)
                inter_authors_count = cur.fetchone()["count"]
                international_current = inter_authors_count
                cur.execute("""
                    SELECT COUNT(DISTINCT p.id) as count
                    FROM research_projects p
                    LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
                    WHERE (fs.source_type = 'EXTERNAL' OR p.project_type = 'external_grant')
                    AND (
                        p.title_th ILIKE '%%อุตสาหกรรม%%' OR p.title_th ILIKE '%%บริษัท%%'
                        OR fs.name ILIKE '%%บริษัท%%' OR fs.name ILIKE '%%จำกัด%%'
                        OR fs.name ILIKE '%%อุตสาหกรรม%%'
                    );
                """)
                industry_current = cur.fetchone()["count"]

                # 2. Quartile distribution
                cur.execute("""
                    SELECT 
                        COALESCE(quartile, 'Unranked') as quartile, 
                        COUNT(*) as count 
                    FROM publications 
                    GROUP BY quartile 
                    ORDER BY quartile;
                """)
                quartiles = {row["quartile"]: row["count"] for row in cur.fetchall()}

                # 3. Yearly publication trend
                cur.execute("""
                    SELECT 
                        EXTRACT(YEAR FROM published_date)::INT as year, 
                        COUNT(*) as count 
                    FROM publications 
                    WHERE published_date IS NOT NULL 
                    GROUP BY year 
                    ORDER BY year DESC 
                    LIMIT 8;
                """)
                yearly = [dict(row) for row in cur.fetchall()]

                # 4. Top SDG Goals
                cur.execute("""
                    SELECT 
                        g.sdg_code, 
                        g.description_th, 
                        COUNT(ps.publication_id) as count 
                    FROM sdg_goals g 
                    LEFT JOIN publication_sdgs ps ON g.id = ps.sdg_id 
                    GROUP BY g.id, g.sdg_code, g.description_th 
                    ORDER BY count DESC, g.id ASC 
                    LIMIT 6;
                """)
                top_sdgs = [dict(row) for row in cur.fetchall()]

                # 5. Top Researchers
                cur.execute("""
                    SELECT 
                        r.id,
                        r.prefix_title,
                        r.full_name_th,
                        r.full_name_en,
                        COUNT(pa.publication_id) as publication_count
                    FROM researchers r
                    JOIN publication_authors pa ON r.id = pa.researcher_id
                    GROUP BY r.id, r.prefix_title, r.full_name_th, r.full_name_en
                    ORDER BY publication_count DESC
                    LIMIT 5;
                """)
                top_researchers = [dict(row) for row in cur.fetchall()]

                return jsonify({
                    "total_publications": total_publications,
                    "total_researchers": total_researchers,
                    "total_projects": total_projects,
                    "total_journals": total_journals,
                    "plan_targets": {
                        "scopus": {"target": 290, "current": total_publications, "unit": "เรื่อง"},
                        "international": {"target": 80, "current": international_current, "unit": "เรื่อง"},
                        "industry": {"target": 4, "current": industry_current, "unit": "เรื่อง"}
                    },
                    "quartile_distribution": quartiles,
                    "yearly_trend": yearly,
                    "top_sdgs": top_sdgs,
                    "top_researchers": top_researchers,
                })
    except Exception as e:
        logger.error(f"Error fetching stats: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500

@app.route("/api/dashboard/analytics", methods=["GET"])
def get_dashboard_analytics():
    """Comprehensive BI analytics endpoint with global year & department filtering."""
    try:
        year_param = (request.args.get("year") or "ALL").strip()
        dept_param = (request.args.get("department") or "ALL").strip()

        selected_year_ce = None
        selected_year_be = "ALL"
        if year_param.upper() not in {"ALL", "0", ""}:
            try:
                y_val = int(year_param)
                if y_val > 2400:
                    selected_year_be = y_val
                    selected_year_ce = y_val - 543
                else:
                    selected_year_ce = y_val
                    selected_year_be = y_val + 543
            except ValueError:
                selected_year_ce = None
                selected_year_be = "ALL"

        selected_dept = None
        if dept_param.upper() not in {"ALL", ""}:
            selected_dept = normalize_department(dept_param) or dept_param

        # Helper builder for publication WHERE clauses (table alias: p)
        def build_pub_where(include_year=True, include_dept=True):
            clauses = []
            params = []
            if include_year and selected_year_ce is not None:
                clauses.append("EXTRACT(YEAR FROM p.published_date) = %s")
                params.append(selected_year_ce)
            if include_dept and selected_dept:
                clauses.append(
                    """EXISTS (
                        SELECT 1
                        FROM publication_departments pd_f
                        JOIN departments d_f ON d_f.id = pd_f.department_id
                        WHERE pd_f.publication_id = p.id AND d_f.name = %s
                    )"""
                )
                params.append(selected_dept)
            return ("WHERE " + " AND ".join(clauses)) if clauses else "", params

        pub_where, pub_params = build_pub_where(include_year=True, include_dept=True)
        pub_where_no_year, pub_params_no_year = build_pub_where(include_year=False, include_dept=True)

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                # 0. Available filter options (all years & 8 official departments)
                cur.execute("""
                    SELECT DISTINCT y FROM (
                        SELECT EXTRACT(YEAR FROM published_date)::INT AS y
                        FROM publications
                        WHERE published_date IS NOT NULL AND EXTRACT(YEAR FROM published_date) BETWEEN 2015 AND 2030
                        UNION
                        SELECT fiscal_year AS y
                        FROM research_projects
                        WHERE fiscal_year IS NOT NULL AND fiscal_year BETWEEN 2015 AND 2030
                    ) years
                    ORDER BY y DESC;
                """)
                available_years = [int(r["y"]) + 543 for r in cur.fetchall()]
                if 2569 not in available_years:
                    available_years.insert(0, 2569)

                cur.execute("SELECT id, name FROM departments ORDER BY name ASC;")
                all_departments = [dict(r) for r in cur.fetchall()]
                available_departments = [d["name"] for d in all_departments]

                # 1. Publications overview + statistical quality metrics
                cur.execute(
                    f"""
                    SELECT
                        COUNT(*) AS total,
                        COUNT(CASE WHEN p.publication_type ILIKE '%%proceeding%%' OR p.publication_type ILIKE '%%conference%%' OR p.publication_type ILIKE '%%chapter%%' THEN 1 END) AS proceeding_count,
                        COUNT(CASE WHEN p.publication_type NOT ILIKE '%%proceeding%%' AND p.publication_type NOT ILIKE '%%conference%%' AND p.publication_type NOT ILIKE '%%chapter%%' THEN 1 END) AS journal_count,
                        COUNT(CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q1' THEN 1 END) AS q1_count,
                        COUNT(CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q2' THEN 1 END) AS q2_count,
                        COUNT(CASE WHEN UPPER(COALESCE(p.quartile, '')) IN ('Q1', 'Q2') THEN 1 END) AS q1_q2_count,
                        ROUND(AVG(p.percentile)::NUMERIC, 1) AS avg_percentile,
                        COUNT(CASE WHEN UPPER(COALESCE(p.is_student_graduation, 'N')) = 'Y' THEN 1 END) AS student_grad_count
                    FROM publications p
                    {pub_where};
                    """,
                    pub_params,
                )
                pub_ov = cur.fetchone()

                # International collaboration count under active filters
                cur.execute(
                    f"""
                    SELECT COUNT(DISTINCT p.id) AS count
                    FROM publications p
                    JOIN publication_authors pa ON pa.publication_id = p.id
                    JOIN researchers r ON r.id = pa.researcher_id
                    {pub_where + (' AND ' if pub_where else 'WHERE ')} r.is_internal = FALSE;
                    """,
                    pub_params,
                )
                intl_collab_count = cur.fetchone()["count"] or 0

                # 2. Researchers, departments, journals, publishers
                res_dept_where = ""
                res_dept_params = []
                if selected_dept:
                    res_dept_where = "JOIN departments d_r ON d_r.id = r.department_id WHERE d_r.name = %s"
                    res_dept_params = [selected_dept]
                cur.execute(
                    f"""
                    SELECT
                        COUNT(*) AS total,
                        COUNT(CASE WHEN r.is_internal = TRUE THEN 1 END) AS internal_count,
                        COUNT(CASE WHEN r.is_internal = FALSE THEN 1 END) AS external_count
                    FROM researchers r
                    {res_dept_where};
                    """,
                    res_dept_params,
                )
                res_ov = cur.fetchone()

                dept_count = len(all_departments)
                cur.execute("SELECT COUNT(*) AS c FROM journals;")
                journal_venue_count = cur.fetchone()["c"]
                cur.execute("SELECT COUNT(*) AS c FROM publishers;")
                publisher_count = cur.fetchone()["c"]

                # 3. Publications by year (Journal vs Proceeding + Q1/Q2 quality overlay)
                year_series_where = (
                    f"{pub_where_no_year} AND p.published_date IS NOT NULL AND EXTRACT(YEAR FROM p.published_date) BETWEEN 2018 AND 2030"
                    if pub_where_no_year
                    else "WHERE p.published_date IS NOT NULL AND EXTRACT(YEAR FROM p.published_date) BETWEEN 2018 AND 2030"
                )
                cur.execute(
                    f"""
                    SELECT
                        EXTRACT(YEAR FROM p.published_date)::INT AS year_ce,
                        COUNT(CASE WHEN p.publication_type ILIKE '%%proceeding%%' OR p.publication_type ILIKE '%%conference%%' OR p.publication_type ILIKE '%%chapter%%' THEN 1 END) AS proceeding,
                        COUNT(CASE WHEN p.publication_type NOT ILIKE '%%proceeding%%' AND p.publication_type NOT ILIKE '%%conference%%' AND p.publication_type NOT ILIKE '%%chapter%%' THEN 1 END) AS journal,
                        COUNT(CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q1' THEN 1 END) AS q1_count,
                        COUNT(CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q2' THEN 1 END) AS q2_count,
                        COUNT(*) AS total
                    FROM publications p
                    {year_series_where}
                    GROUP BY year_ce
                    ORDER BY year_ce ASC;
                    """,
                    pub_params_no_year,
                )
                pubs_by_year = [
                    {
                        "year_ce": r["year_ce"],
                        "year_be": r["year_ce"] + 543,
                        "journal": r["journal"],
                        "proceeding": r["proceeding"],
                        "q1_count": r["q1_count"],
                        "q2_count": r["q2_count"],
                        "q1_rate": round((r["q1_count"] / r["total"]) * 100, 1) if r["total"] else 0,
                        "total": r["total"],
                    }
                    for r in cur.fetchall()
                ]

                # Compute YoY publication growth (latest completed year vs previous year)
                yoy_info = {
                    "growth_pct": None,
                    "latest_year_be": None,
                    "prev_year_be": None,
                    "latest_count": 0,
                    "prev_count": 0,
                }
                if len(pubs_by_year) >= 2:
                    # Prefer comparing selected year vs year-1, or last two years with >=10 papers
                    target_idx = len(pubs_by_year) - 1
                    if selected_year_ce is not None:
                        for idx_y, item_y in enumerate(pubs_by_year):
                            if item_y["year_ce"] == selected_year_ce:
                                target_idx = idx_y
                                break
                    elif pubs_by_year[-1]["total"] < 20 and len(pubs_by_year) >= 3:
                        # Latest partial year (e.g. current calendar year just started) -> compare previous full year
                        target_idx = len(pubs_by_year) - 2
                    if target_idx >= 1:
                        curr_y = pubs_by_year[target_idx]
                        prev_y = pubs_by_year[target_idx - 1]
                        if prev_y["total"] > 0:
                            yoy_info = {
                                "growth_pct": round(((curr_y["total"] - prev_y["total"]) / prev_y["total"]) * 100, 1),
                                "latest_year_be": curr_y["year_be"],
                                "prev_year_be": prev_y["year_be"],
                                "latest_count": curr_y["total"],
                                "prev_count": prev_y["total"],
                            }

                # 4. Quartile distribution
                cur.execute(
                    f"""
                    SELECT
                        COALESCE(NULLIF(TRIM(p.quartile), ''), 'Unranked') AS quartile,
                        COUNT(*) AS count
                    FROM publications p
                    {pub_where}
                    GROUP BY 1;
                    """,
                    pub_params,
                )
                q_map = {r["quartile"]: r["count"] for r in cur.fetchall()}
                quartile_order = ["Q1", "Q2", "Q3", "Q4", "Unranked"]
                quartile_distribution = [{"quartile": q, "count": q_map.get(q, 0)} for q in quartile_order]

                # 5. Publications by department (all 8 official departments under active year filter)
                dept_pub_year_clause = "AND EXTRACT(YEAR FROM p.published_date) = %s" if selected_year_ce is not None else ""
                dept_pub_params = [selected_year_ce] if selected_year_ce is not None else []
                cur.execute(
                    f"""
                    SELECT
                        d.name AS department,
                        COUNT(DISTINCT r_all.id) AS researcher_count,
                        COUNT(DISTINCT CASE WHEN p.id IS NOT NULL THEN p.id END) AS count,
                        COUNT(DISTINCT CASE WHEN p.id IS NOT NULL AND (p.publication_type NOT ILIKE '%%proceeding%%' AND p.publication_type NOT ILIKE '%%conference%%' AND p.publication_type NOT ILIKE '%%chapter%%') THEN p.id END) AS journal_count,
                        COUNT(DISTINCT CASE WHEN p.id IS NOT NULL AND (p.publication_type ILIKE '%%proceeding%%' OR p.publication_type ILIKE '%%conference%%' OR p.publication_type ILIKE '%%chapter%%') THEN p.id END) AS proceeding_count,
                        COUNT(DISTINCT CASE WHEN p.id IS NOT NULL AND UPPER(COALESCE(p.quartile, '')) = 'Q1' THEN p.id END) AS q1_count,
                        ROUND(AVG(CASE WHEN p.id IS NOT NULL THEN p.percentile END)::NUMERIC, 1) AS avg_percentile
                    FROM departments d
                    LEFT JOIN researchers r_all ON r_all.department_id = d.id
                    LEFT JOIN publication_departments pd ON pd.department_id = d.id
                    LEFT JOIN publications p ON p.id = pd.publication_id {dept_pub_year_clause}
                    GROUP BY d.id, d.name
                    ORDER BY count DESC, d.name ASC;
                    """,
                    dept_pub_params,
                )
                dept_pub_rows = [dict(r) for r in cur.fetchall()]
                pubs_by_department = [
                    {"department": r["department"], "count": r["count"]}
                    for r in dept_pub_rows
                ]

                # 6. Top SDGs (respecting active filters)
                cur.execute(
                    f"""
                    SELECT g.sdg_code AS code, g.description_th, COUNT(DISTINCT ps.publication_id) AS count
                    FROM sdg_goals g
                    JOIN publication_sdgs ps ON g.id = ps.sdg_id
                    JOIN publications p ON p.id = ps.publication_id
                    {pub_where}
                    GROUP BY g.id, g.sdg_code, g.description_th
                    ORDER BY count DESC, g.id ASC
                    LIMIT 10;
                    """,
                    pub_params,
                )
                top_sdgs = [dict(r) for r in cur.fetchall()]

                # 7. Top Journals Leaderboard
                cur.execute(
                    f"""
                    SELECT
                        j.id,
                        j.journal_name,
                        j.issn,
                        COUNT(p.id) AS pub_count,
                        COUNT(CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q1' THEN 1 END) AS q1_count,
                        MIN(CASE
                            WHEN UPPER(COALESCE(p.quartile, '')) = 'Q1' THEN 'Q1'
                            WHEN UPPER(COALESCE(p.quartile, '')) = 'Q2' THEN 'Q2'
                            WHEN UPPER(COALESCE(p.quartile, '')) = 'Q3' THEN 'Q3'
                            WHEN UPPER(COALESCE(p.quartile, '')) = 'Q4' THEN 'Q4'
                            ELSE NULL
                        END) AS top_quartile,
                        ROUND(AVG(p.percentile)::NUMERIC, 1) AS avg_percentile
                    FROM publications p
                    JOIN journals j ON j.id = p.journal_id
                    {pub_where}
                    GROUP BY j.id, j.journal_name, j.issn
                    ORDER BY pub_count DESC, q1_count DESC
                    LIMIT 8;
                    """,
                    pub_params,
                )
                top_journals = [
                    {
                        "id": r["id"],
                        "journal_name": r["journal_name"],
                        "issn": r["issn"],
                        "pub_count": r["pub_count"],
                        "q1_count": r["q1_count"],
                        "top_quartile": r["top_quartile"] or "-",
                        "avg_percentile": float(r["avg_percentile"]) if r["avg_percentile"] is not None else None,
                    }
                    for r in cur.fetchall()
                ]

                # 8. Top internal faculty researchers (with Q1/Q2 & percentile stats)
                res_extra_clauses = ["r.is_internal = TRUE"]
                res_extra_params = []
                if selected_year_ce is not None:
                    res_extra_clauses.append("EXTRACT(YEAR FROM p.published_date) = %s")
                    res_extra_params.append(selected_year_ce)
                if selected_dept:
                    res_extra_clauses.append("d.name = %s")
                    res_extra_params.append(selected_dept)
                cur.execute(
                    f"""
                    SELECT
                        r.id,
                        TRIM(COALESCE(r.prefix_title, '') || ' ' || COALESCE(r.full_name_th, r.full_name_en, '')) AS name,
                        COALESCE(d.name, 'คณะวิทยาศาสตร์ประยุกต์') AS department,
                        COUNT(DISTINCT pa.publication_id) AS publication_count,
                        COUNT(DISTINCT CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q1' THEN p.id END) AS q1_count,
                        COUNT(DISTINCT CASE WHEN UPPER(COALESCE(p.quartile, '')) = 'Q2' THEN p.id END) AS q2_count,
                        ROUND(AVG(p.percentile)::NUMERIC, 1) AS avg_percentile
                    FROM researchers r
                    JOIN publication_authors pa ON r.id = pa.researcher_id
                    JOIN publications p ON p.id = pa.publication_id
                    LEFT JOIN departments d ON d.id = r.department_id
                    WHERE {' AND '.join(res_extra_clauses)}
                    GROUP BY r.id, r.prefix_title, r.full_name_th, r.full_name_en, d.name
                    ORDER BY publication_count DESC, q1_count DESC
                    LIMIT 10;
                    """,
                    res_extra_params,
                )
                top_researchers = [
                    {
                        "id": r["id"],
                        "name": r["name"],
                        "department": r["department"],
                        "publication_count": r["publication_count"],
                        "q1_count": r["q1_count"],
                        "q2_count": r["q2_count"],
                        "avg_percentile": float(r["avg_percentile"]) if r["avg_percentile"] is not None else None,
                    }
                    for r in cur.fetchall()
                ]

                # 9. Projects full enrichment (supports both unfiltered trend & filtered BI views)
                cur.execute("""
                    SELECT
                        p.id,
                        p.project_code,
                        p.title_th,
                        p.title_en,
                        p.project_type,
                        p.fiscal_year,
                        p.start_date,
                        p.end_date,
                        p.budget,
                        p.status,
                        fs.id AS funding_source_id,
                        fs.name AS funding_source_name,
                        fs.source_type AS funding_source_type,
                        ir.sheet_name AS source_sheet,
                        ir.raw_data AS source_raw_data,
                        COALESCE(
                            (
                                SELECT json_agg(
                                    json_build_object(
                                        'id', pe.id,
                                        'previous_end_date', pe.previous_end_date,
                                        'requested_end_date', pe.requested_end_date,
                                        'approved_end_date', pe.approved_end_date,
                                        'reason', pe.reason,
                                        'status', pe.status
                                    ) ORDER BY pe.created_at ASC
                                )
                                FROM project_extensions pe
                                WHERE pe.project_id = p.id
                            ),
                            '[]'::json
                        ) AS db_extensions
                    FROM research_projects p
                    LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
                    LEFT JOIN import_rows ir ON p.source_row_id = ir.id
                    ORDER BY p.fiscal_year DESC NULLS LAST, p.id DESC;
                """)
                all_proj_unfiltered = [enrich_project_record(r, include_raw=False) for r in cur.fetchall()]

                # Filter projects for active BI filters
                def _proj_year_ce(proj):
                    fy = proj.get("fiscal_year")
                    if fy is None:
                        return None
                    try:
                        y = int(fy)
                        return (y - 543) if y > 2400 else y
                    except (TypeError, ValueError):
                        return None

                proj_for_trend = [
                    x for x in all_proj_unfiltered
                    if (not selected_dept or x.get("department_name") == selected_dept)
                ]
                all_proj_rows = [
                    x for x in proj_for_trend
                    if (selected_year_ce is None or _proj_year_ce(x) == selected_year_ce)
                ]

                # Projects by year trend (last 10 years, filtered by department if selected)
                proj_year_buckets = {}
                for x in proj_for_trend:
                    y_ce = _proj_year_ce(x)
                    if y_ce is None or not (2012 <= y_ce <= 2030):
                        continue
                    b = proj_year_buckets.setdefault(
                        y_ce,
                        {
                            "year_ce": y_ce,
                            "year_be": y_ce + 543,
                            "internal_count": 0,
                            "external_count": 0,
                            "total_count": 0,
                            "total_budget": 0.0,
                        },
                    )
                    is_ext = x.get("program_group") in {"EXT_GOV", "EXT_PRIVATE"} or x.get("funding_source_type") == "EXTERNAL"
                    if is_ext:
                        b["external_count"] += 1
                    else:
                        b["internal_count"] += 1
                    b["total_count"] += 1
                    if x.get("budget"):
                        b["total_budget"] += float(x["budget"])
                projs_by_year = [
                    {**proj_year_buckets[y], "total_budget": round(proj_year_buckets[y]["total_budget"], 2)}
                    for y in sorted(proj_year_buckets.keys())[-10:]
                ]

                # Aggregate project overview under active filters
                proj_total_count = len(all_proj_rows)
                proj_ext_rows = [
                    x for x in all_proj_rows
                    if x.get("program_group") in {"EXT_GOV", "EXT_PRIVATE"} or x.get("funding_source_type") == "EXTERNAL"
                ]
                proj_int_rows = [x for x in all_proj_rows if x not in proj_ext_rows]
                total_budget_val = round(sum(float(x["budget"]) for x in all_proj_rows if x.get("budget")), 2)
                internal_budget_val = round(sum(float(x["budget"]) for x in proj_int_rows if x.get("budget")), 2)
                external_budget_val = round(sum(float(x["budget"]) for x in proj_ext_rows if x.get("budget")), 2)
                closed_proj_count = sum(1 for x in all_proj_rows if x["status_group"] == "CLOSED")
                closure_rate_pct = round((closed_proj_count / proj_total_count) * 100, 1) if proj_total_count else 0.0
                avg_budget_per_project = round(total_budget_val / proj_total_count, 2) if proj_total_count else 0.0

                # Build 8-Department Statistical Scorecard (combining pubs + researchers + projects!)
                dept_proj_stats = {}
                for x in all_proj_unfiltered:
                    if selected_year_ce is not None and _proj_year_ce(x) != selected_year_ce:
                        continue
                    dn = x.get("department_name")
                    if not dn:
                        continue
                    s = dept_proj_stats.setdefault(
                        dn,
                        {"project_count": 0, "total_budget": 0.0, "closed_project_count": 0, "overdue_project_count": 0},
                    )
                    s["project_count"] += 1
                    if x.get("budget"):
                        s["total_budget"] += float(x["budget"])
                    if x["status_group"] == "CLOSED":
                        s["closed_project_count"] += 1
                    if x.get("is_overdue"):
                        s["overdue_project_count"] += 1

                department_matrix = []
                for row in dept_pub_rows:
                    dname = row["department"]
                    code_match = re.search(r"\(([A-Z]+)\)$", dname)
                    code = code_match.group(1) if code_match else dname[:4]
                    pstats = dept_proj_stats.get(
                        dname,
                        {"project_count": 0, "total_budget": 0.0, "closed_project_count": 0, "overdue_project_count": 0},
                    )
                    p_cnt = row["count"] or 0
                    r_cnt = row["researcher_count"] or 0
                    q1_cnt = row["q1_count"] or 0
                    department_matrix.append({
                        "department": dname,
                        "code": code,
                        "researcher_count": r_cnt,
                        "publication_count": p_cnt,
                        "journal_count": row["journal_count"] or 0,
                        "proceeding_count": row["proceeding_count"] or 0,
                        "q1_count": q1_cnt,
                        "q1_rate": round((q1_cnt / p_cnt) * 100, 1) if p_cnt else 0.0,
                        "avg_percentile": float(row["avg_percentile"]) if row["avg_percentile"] is not None else None,
                        "project_count": pstats["project_count"],
                        "total_budget": round(pstats["total_budget"], 2),
                        "closed_project_count": pstats["closed_project_count"],
                        "overdue_project_count": pstats["overdue_project_count"],
                        "pubs_per_researcher": round(p_cnt / r_cnt, 2) if r_cnt else 0.0,
                    })

                # 10. DATA.txt Pillar 1: Exact Grant Program Breakdown & Sci. Applied Grant Tracking
                internal_order = [
                    ("FF", "FF (Fundamental Fund)"),
                    ("NEW", "New (นักวิจัยรุ่นใหม่)"),
                    ("KNOW", "Know (พัฒนาองค์ความรู้ใหม่)"),
                    ("BASIC", "Basic (วิจัยพื้นฐาน)"),
                    ("PHD", "PHD (ดุษฎีบัณฑิต)"),
                    ("POSTDOC", "PostDoc (หลังปริญญาเอก)"),
                    ("SCI_APPLIED", "ทุนวิจัยคณะวิทยาศาสตร์ประยุกต์"),
                ]
                internal_programs = []
                for key, label in internal_order:
                    group_items = [x for x in all_proj_rows if x["program_group"] == key]
                    internal_programs.append({
                        "key": key,
                        "label": label,
                        "count": len(group_items),
                        "budget": round(sum(float(x["budget"]) for x in group_items if x.get("budget")), 2),
                        "closed_count": sum(1 for x in group_items if x["status_group"] == "CLOSED"),
                        "extended_count": sum(1 for x in group_items if x["has_extension"] and x["status_group"] != "CLOSED"),
                        "overdue_count": sum(1 for x in group_items if x["is_overdue"]),
                    })

                ext_gov_items = [x for x in all_proj_rows if x["program_group"] == "EXT_GOV"]
                ext_priv_items = [
                    x for x in all_proj_rows
                    if x["program_group"] == "EXT_PRIVATE"
                    and "อุตสาหกรรม" not in (x.get("funding_source_name") or "")
                ]
                ext_ind_items = [
                    x for x in all_proj_rows
                    if x["program_group"] == "EXT_PRIVATE"
                    and "อุตสาหกรรม" in (x.get("funding_source_name") or "")
                ]
                external_categories = [
                    {
                        "key": "EXT_GOV",
                        "label": "ภาครัฐ (Government)",
                        "count": len(ext_gov_items),
                        "budget": round(sum(float(x["budget"]) for x in ext_gov_items if x.get("budget")), 2),
                    },
                    {
                        "key": "EXT_PRIVATE",
                        "label": "บริษัทเอกชน (Private Company)",
                        "count": len(ext_priv_items),
                        "budget": round(sum(float(x["budget"]) for x in ext_priv_items if x.get("budget")), 2),
                    },
                    {
                        "key": "EXT_INDUSTRY",
                        "label": "ภาคอุตสาหกรรม (Industry)",
                        "count": len(ext_ind_items),
                        "budget": round(sum(float(x["budget"]) for x in ext_ind_items if x.get("budget")), 2),
                    },
                ]

                sci_items = [x for x in all_proj_rows if x["program_group"] == "SCI_APPLIED"]
                sci_overdue_extended = [
                    {
                        "id": x["id"],
                        "project_code": x.get("project_code"),
                        "title_th": x.get("title_th") or x.get("title_en"),
                        "fiscal_year": (x["fiscal_year"] + 543) if (x.get("fiscal_year") and x["fiscal_year"] < 2500) else x.get("fiscal_year"),
                        "department_name": x.get("department_name"),
                        "status": x.get("status"),
                        "has_extension": x.get("has_extension"),
                        "extended_end_date_th": x.get("extended_end_date_th"),
                        "deadline_alert_text": x.get("deadline_alert_text"),
                        "is_overdue": x.get("is_overdue"),
                    }
                    for x in sci_items
                    if x.get("has_extension") and x.get("status_group") != "CLOSED"
                ][:6]

                sci_applied_tracking = {
                    "total": len(sci_items),
                    "total_budget": round(sum(float(x["budget"]) for x in sci_items if x.get("budget")), 2),
                    "closed_count": sum(1 for x in sci_items if x["status_group"] == "CLOSED"),
                    "extended_count": sum(1 for x in sci_items if x["has_extension"] and x["status_group"] != "CLOSED"),
                    "overdue_count": sum(1 for x in sci_items if x["is_overdue"]),
                    "ongoing_count": sum(1 for x in sci_items if x["status_group"] != "CLOSED" and not x["has_extension"]),
                    "highlighted_extended": sci_overdue_extended,
                }

                # Accurate overall project status breakdown synced with deadline engine
                accurate_status_counts = {
                    "ปิดทุนแล้ว": closed_proj_count,
                    "ขอขยายเวลา": sum(1 for x in all_proj_rows if x["has_extension"] and x["status_group"] != "CLOSED"),
                    "เลยกำหนดปิดทุน": sum(1 for x in all_proj_rows if x["is_overdue"] and not x["has_extension"]),
                    "อยู่ระหว่างดำเนินโครงการ": sum(1 for x in all_proj_rows if x["status_group"] != "CLOSED" and not x["is_overdue"] and not x["has_extension"]),
                }
                project_status_breakdown = [
                    {"status_group": k, "count": v}
                    for k, v in accurate_status_counts.items()
                    if v > 0
                ]

                # 11. DATA.txt Pillar 2: Paper_Scopus Subtypes (Article, Conference Paper, Book Chapter)
                cur.execute(
                    f"""
                    SELECT
                        COUNT(*) AS total,
                        COUNT(CASE WHEN COALESCE(p.database_source, '') ILIKE '%%scopus%%' OR COALESCE(p.scopus_id, '') <> '' THEN 1 END) AS scopus_indexed,
                        COUNT(CASE WHEN p.publication_type NOT ILIKE '%%proceeding%%' AND p.publication_type NOT ILIKE '%%conference%%' AND p.publication_type NOT ILIKE '%%chapter%%' THEN 1 END) AS journal_total,
                        COUNT(CASE WHEN LOWER(COALESCE(ir.raw_data->>'ประเภทบทความวารสาร', '')) = 'article' OR (p.publication_type = 'Journal Article' AND ir.raw_data->>'ประเภทบทความวารสาร' IS NULL) THEN 1 END) AS article_count,
                        COUNT(CASE WHEN p.publication_type ILIKE '%%proceeding%%' OR p.publication_type ILIKE '%%conference%%' OR p.publication_type ILIKE '%%chapter%%' THEN 1 END) AS proceeding_total,
                        COUNT(CASE WHEN (p.publication_type ILIKE '%%proceeding%%' OR p.publication_type ILIKE '%%conference%%') AND LOWER(COALESCE(ir.raw_data->>'ประเภทบทความประชุมวิชาการ', '')) NOT LIKE '%%book chapter%%' THEN 1 END) AS conference_paper_count,
                        COUNT(CASE WHEN LOWER(COALESCE(ir.raw_data->>'ประเภทบทความประชุมวิชาการ', '')) LIKE '%%book chapter%%' OR LOWER(COALESCE(p.publication_type, '')) LIKE '%%chapter%%' THEN 1 END) AS book_chapter_count
                    FROM publications p
                    LEFT JOIN import_rows ir ON ir.id = p.source_row_id
                    {pub_where};
                    """,
                    pub_params,
                )
                paper_sub = cur.fetchone()

                # 12. Publishers Domestic vs International
                cur.execute("""
                    SELECT
                        COUNT(*) AS total,
                        COUNT(CASE WHEN LOWER(COALESCE(country, '')) LIKE '%%thai%%' OR COALESCE(country, '') LIKE '%%ไทย%%' THEN 1 END) AS domestic_count,
                        COUNT(CASE WHEN COALESCE(TRIM(country), '') <> '' AND LOWER(COALESCE(country, '')) NOT LIKE '%%thai%%' AND COALESCE(country, '') NOT LIKE '%%ไทย%%' THEN 1 END) AS international_count
                    FROM publishers;
                """)
                pub_origin = cur.fetchone()

                total_pubs = pub_ov["total"] or 0
                q1_count = pub_ov["q1_count"] or 0
                q2_count = pub_ov["q2_count"] or 0
                q1_q2_count = pub_ov["q1_q2_count"] or 0
                q1_rate = round((q1_count / total_pubs) * 100, 1) if total_pubs > 0 else 0.0
                q1_q2_rate = round((q1_q2_count / total_pubs) * 100, 1) if total_pubs > 0 else 0.0
                intl_collab_rate = round((intl_collab_count / total_pubs) * 100, 1) if total_pubs > 0 else 0.0
                student_grad_count = pub_ov["student_grad_count"] or 0
                student_grad_rate = round((student_grad_count / total_pubs) * 100, 1) if total_pubs > 0 else 0.0

                return jsonify({
                    "filters": {
                        "year": selected_year_be,
                        "department": selected_dept or "ALL",
                        "available_years": available_years,
                        "available_departments": available_departments,
                    },
                    "overview": {
                        "total_publications": total_pubs,
                        "journal_count": pub_ov["journal_count"] or 0,
                        "proceeding_count": pub_ov["proceeding_count"] or 0,
                        "q1_count": q1_count,
                        "q1_rate": q1_rate,
                        "q2_count": q2_count,
                        "q1_q2_count": q1_q2_count,
                        "q1_q2_rate": q1_q2_rate,
                        "avg_percentile": float(pub_ov["avg_percentile"]) if pub_ov["avg_percentile"] is not None else None,
                        "international_collab_count": intl_collab_count,
                        "international_collab_rate": intl_collab_rate,
                        "student_graduation_count": student_grad_count,
                        "student_graduation_rate": student_grad_rate,
                        "total_projects": proj_total_count,
                        "internal_projects": len(proj_int_rows),
                        "external_projects": len(proj_ext_rows),
                        "closed_projects": closed_proj_count,
                        "closure_rate_pct": closure_rate_pct,
                        "total_budget": total_budget_val,
                        "internal_budget": internal_budget_val,
                        "external_budget": external_budget_val,
                        "avg_budget_per_project": avg_budget_per_project,
                        "total_researchers": res_ov["total"] or 0,
                        "internal_researchers": res_ov["internal_count"] or 0,
                        "external_researchers": res_ov["external_count"] or 0,
                        "department_count": dept_count,
                        "journal_venue_count": journal_venue_count,
                        "publisher_count": publisher_count,
                        "overdue_projects": sum(1 for x in all_proj_rows if x["is_overdue"]),
                        "extended_projects": sum(1 for x in all_proj_rows if x["has_extension"] and x["status_group"] != "CLOSED"),
                        "yoy_pub_growth": yoy_info,
                    },
                    "data_txt": {
                        "internal_programs": internal_programs,
                        "external_categories": external_categories,
                        "sci_applied_tracking": sci_applied_tracking,
                        "paper_scopus": {
                            "total": paper_sub["total"] or 0,
                            "scopus_indexed": paper_sub["scopus_indexed"] or 0,
                            "journal_total": paper_sub["journal_total"] or 0,
                            "article_count": paper_sub["article_count"] or 0,
                            "journal_other_count": max(0, (paper_sub["journal_total"] or 0) - (paper_sub["article_count"] or 0)),
                            "proceeding_total": paper_sub["proceeding_total"] or 0,
                            "conference_paper_count": paper_sub["conference_paper_count"] or 0,
                            "book_chapter_count": paper_sub["book_chapter_count"] or 0,
                        },
                        "publishers": {
                            "total": pub_origin["total"] or 0,
                            "domestic_count": pub_origin["domestic_count"] or 0,
                            "international_count": pub_origin["international_count"] or 0,
                        },
                    },
                    "department_matrix": department_matrix,
                    "top_journals": top_journals,
                    "publications_by_year": pubs_by_year,
                    "quartile_distribution": quartile_distribution,
                    "publications_by_department": pubs_by_department,
                    "projects_by_year": projs_by_year,
                    "project_status_breakdown": project_status_breakdown,
                    "top_sdgs": top_sdgs,
                    "top_researchers": top_researchers,
                })
    except Exception as e:
        logger.error(f"Error fetching dashboard analytics: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


# ============================================================================
# FILE UPLOAD ENDPOINT (EXCEL RELATIONAL INGESTION)
# ============================================================================

@app.route("/api/upload", methods=["POST"])
def upload_file():
    """Unified smart Excel upload: auto-detects dataset type from headers/sheets/filename and ingests."""
    if "file" not in request.files:
        return jsonify({"error": "กรุณาเลือกไฟล์ที่ต้องการนำเข้า"}), 400

    file = request.files["file"]
    if not file.filename:
        return jsonify({"error": "ไม่พบชื่อไฟล์ที่เลือก"}), 400

    original_filename = os.path.basename(file.filename.replace("\\", "/")).strip()
    _, ext = os.path.splitext(original_filename)
    ext = ext.lower()
    if ext not in (".xls", ".xlsx"):
        return jsonify({"error": "รองรับเฉพาะไฟล์ Excel (.xlsx, .xls) เท่านั้น"}), 400

    try:
        import uuid

        safe_stem = secure_filename(os.path.splitext(original_filename)[0]) or "upload"
        disk_filename = f"{uuid.uuid4().hex[:10]}_{safe_stem}{ext}"
        file_path = os.path.join(app.config["UPLOAD_FOLDER"], disk_filename)
        file.save(file_path)
        logger.info(f"File '{original_filename}' saved to: {file_path}")

        from research_importer import DATASET_TYPE_META, classify_workbook, import_workbooks

        dataset_type, source_rows = classify_workbook(file_path, display_name=original_filename)
        logger.info(f"Auto-classified '{original_filename}' as '{dataset_type}' ({source_rows} rows)")

        supported_types = {
            "internal_grant",
            "external_grant",
            "journal_publication",
            "conference_publication",
            "researcher",
            "publisher",
            "research_unit",
        }

        if dataset_type in supported_types:
            if not source_rows:
                return jsonify({"error": "ไม่พบแถวข้อมูลที่รองรับในไฟล์ Excel นี้"}), 400

            imp = import_workbooks(
                app.config["UPLOAD_FOLDER"],
                paths=[file_path],
                original_names={file_path: original_filename},
            )
            meta = DATASET_TYPE_META.get(
                dataset_type,
                {
                    "label_th": "ชุดข้อมูลงานวิจัย",
                    "category": "other",
                    "route": "/dashboard",
                    "route_label": "ไปที่แดชบอร์ดภาพรวม",
                },
            )

            skipped_rows = max(0, imp["rows"] - imp["accepted"])
            # Enrich stats with backwards-compatible publication aliases as well
            unified_stats = {
                **imp,
                "skipped_rows": skipped_rows,
                "inserted_publications": imp["publications"],
                "inserted_researchers": imp["new_researchers"],
                "inserted_journals": imp["journals"],
                "inserted_sdgs": imp["sdgs"],
            }

            if dataset_type in {"internal_grant", "external_grant"}:
                primary_count = imp["projects"]
                budget_txt = (
                    f", งบประมาณรวม {imp['total_budget']:,.0f} บาท"
                    if imp.get("total_budget", 0) > 0
                    else ""
                )
                message = (
                    f"ตรวจพบประเภท: {meta['label_th']} — เพิ่มโครงการใหม่ {imp['projects']:,} รายการ, "
                    f"ประมวลผล {imp['rows']:,} แถว, ข้ามรายการซ้ำ {imp['skipped_projects']:,} รายการ{budget_txt}"
                )
                rt_entity = "projects"
                rt_summary = f"นำเข้า{meta['label_th']}สำเร็จ (+{imp['projects']:,} โครงการ)"
            elif dataset_type in {"journal_publication", "conference_publication"}:
                primary_count = imp["publications"]
                message = (
                    f"ตรวจพบประเภท: {meta['label_th']} — เพิ่มบทความใหม่ {imp['publications']:,} รายการ, "
                    f"ข้ามรายการซ้ำ {imp['skipped_publications']:,} รายการ, "
                    f"วารสารใหม่ {imp['journals']:,} แห่ง, นักวิจัยใหม่ {imp['new_researchers']:,} ท่าน"
                )
                rt_entity = "publications"
                rt_summary = f"นำเข้า{meta['label_th']}สำเร็จ (+{imp['publications']:,} บทความ)"
            elif dataset_type == "researcher":
                primary_count = imp["new_researchers"] or imp["researchers"]
                updated_existing = max(0, imp["researchers"] - imp["new_researchers"])
                message = (
                    f"ตรวจพบประเภท: {meta['label_th']} — เพิ่มบุคลากรใหม่ {imp['new_researchers']:,} ท่าน, "
                    f"อัปเดตข้อมูลที่มีอยู่แล้ว {updated_existing:,} ท่าน (จาก {imp['rows']:,} แถว)"
                )
                rt_entity = "researchers"
                rt_summary = f"นำเข้าข้อมูลบุคลากรสำเร็จ (+{imp['new_researchers']:,} ท่านใหม่)"
            elif dataset_type == "publisher":
                primary_count = imp["publishers"]
                message = (
                    f"ตรวจพบประเภท: {meta['label_th']} — เพิ่มสำนักพิมพ์ใหม่ {imp['publishers']:,} แห่ง, "
                    f"ข้ามรายการซ้ำ {imp['skipped_publishers']:,} แห่ง (จาก {imp['rows']:,} แถว)"
                )
                rt_entity = "import"
                rt_summary = f"นำเข้าข้อมูลสำนักพิมพ์สำเร็จ (+{imp['publishers']:,} แห่ง)"
            else:  # research_unit
                primary_count = imp["research_units"]
                message = (
                    f"ตรวจพบประเภท: {meta['label_th']} — เพิ่มรายการใหม่ {imp['research_units']:,} รายการ, "
                    f"ข้ามรายการซ้ำ {imp['skipped_units']:,} รายการ (จาก {imp['rows']:,} แถว)"
                )
                rt_entity = "import"
                rt_summary = f"นำเข้าข้อมูลหน่วยวิจัยสำเร็จ (+{imp['research_units']:,} รายการ)"

            realtime_broker.publish(
                entity=rt_entity,
                action="uploaded",
                summary=rt_summary,
                meta={"dataset_type": dataset_type, "count": primary_count, "filename": original_filename},
            )

            return jsonify({
                "success": True,
                "original_filename": original_filename,
                "dataset_type": dataset_type,
                "dataset_label_th": meta["label_th"],
                "category": meta["category"],
                "route": meta["route"],
                "route_label": meta["route_label"],
                "sheets": imp.get("sheets", []),
                "message": message,
                "stats": unified_stats,
                "count": primary_count,
            })

        # Fallback for generic / custom publication spreadsheets
        df = parse_uploaded_file(file_path, original_filename)
        logger.info(f"Fallback parsed {len(df)} rows from '{original_filename}'")

        if df.empty:
            return jsonify({"error": "ไม่สามารถแยกประเภทหรืออ่านข้อมูลที่รองรับจากไฟล์ Excel นี้ได้"}), 400

        stats = ingest_dataframe_to_db(df)
        fallback_meta = DATASET_TYPE_META["journal_publication"]

        realtime_broker.publish(
            entity="publications",
            action="uploaded",
            summary=f"นำเข้าไฟล์ผลงานตีพิมพ์สำเร็จ (+{stats['inserted_publications']:,} บทความ)",
            meta={"dataset_type": "journal_publication", "inserted_publications": stats["inserted_publications"]},
        )

        return jsonify({
            "success": True,
            "original_filename": original_filename,
            "dataset_type": "journal_publication",
            "dataset_label_th": fallback_meta["label_th"],
            "category": fallback_meta["category"],
            "route": fallback_meta["route"],
            "route_label": fallback_meta["route_label"],
            "sheets": [],
            "message": (
                f"ตรวจพบประเภท: {fallback_meta['label_th']} — เพิ่มบทความใหม่ {stats['inserted_publications']:,} รายการ, "
                f"ข้ามรายการซ้ำ {stats['skipped_publications']:,} รายการ, "
                f"วารสารใหม่ {stats['inserted_journals']:,} แห่ง, นักวิจัยใหม่ {stats['inserted_researchers']:,} ท่าน"
            ),
            "stats": {
                **stats,
                "publications": stats["inserted_publications"],
                "new_researchers": stats["inserted_researchers"],
                "journals": stats["inserted_journals"],
                "sdgs": stats["inserted_sdgs"],
                "rows": len(df),
            },
            "count": stats["inserted_publications"],
        })
    except Exception as e:
        logger.error(f"Error uploading and parsing file: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


# ============================================================================
# RESEARCHERS & FACULTIES & JOURNALS & SDGS ENDPOINTS
# ============================================================================

@app.route("/api/researchers", methods=["GET"])
def get_researchers():
    """Get all researchers with department, publication, and grant project counts"""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT 
                        r.*, 
                        f.name_th as faculty_name_th,
                        d.name as department_name,
                        COUNT(DISTINCT pa.publication_id) as publication_count,
                        COUNT(DISTINCT pr.project_id) as project_count
                    FROM researchers r 
                    LEFT JOIN faculties f ON r.faculty_id = f.id 
                    LEFT JOIN departments d ON r.department_id = d.id
                    LEFT JOIN publication_authors pa ON r.id = pa.researcher_id
                    LEFT JOIN project_researchers pr ON r.id = pr.researcher_id
                    GROUP BY r.id, f.name_th, d.name
                    ORDER BY publication_count DESC, project_count DESC, r.full_name_th ASC;
                """)
                records = cur.fetchall()
                return jsonify([dict(row) for row in records])
    except Exception as e:
        logger.error(f"Error fetching researchers: {e}")
        return jsonify({"error": str(e)}), 500


@app.route("/api/researchers/<int:researcher_id>", methods=["GET"])
def get_researcher_profile(researcher_id):
    """Get researcher profile, statistics, authored publications, and research grant projects"""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                # 1. Researcher basic info
                cur.execute("""
                    SELECT 
                        r.*, 
                        f.name_th as faculty_name_th,
                        f.name_en as faculty_name_en,
                        d.name as department_name
                    FROM researchers r 
                    LEFT JOIN faculties f ON r.faculty_id = f.id 
                    LEFT JOIN departments d ON r.department_id = d.id
                    WHERE r.id = %s;
                """, (researcher_id,))
                researcher = cur.fetchone()
                if not researcher:
                    return jsonify({"error": "Researcher not found"}), 404

                # 2. Associated publications
                cur.execute("""
                    SELECT 
                        p.id,
                        p.title_en,
                        p.title_th,
                        p.publication_type,
                        p.quartile,
                        p.percentile,
                        p.published_date,
                        EXTRACT(YEAR FROM p.published_date)::INT as publication_year,
                        p.doi,
                        p.scopus_id,
                        j.journal_name,
                        pa.author_role,
                        pa.author_order
                    FROM publication_authors pa
                    JOIN publications p ON pa.publication_id = p.id
                    LEFT JOIN journals j ON p.journal_id = j.id
                    WHERE pa.researcher_id = %s
                    ORDER BY p.published_date DESC NULLS LAST, p.id DESC;
                """, (researcher_id,))
                pubs = [dict(row) for row in cur.fetchall()]

                # 3. Associated research grant projects
                cur.execute("""
                    SELECT
                        rp.id,
                        rp.project_code,
                        rp.title_th,
                        rp.title_en,
                        rp.fiscal_year,
                        rp.budget,
                        rp.status,
                        fs.name AS funding_source_name,
                        fs.source_type AS funding_source_type,
                        pr.role
                    FROM project_researchers pr
                    JOIN research_projects rp ON pr.project_id = rp.id
                    LEFT JOIN funding_sources fs ON rp.funding_source_id = fs.id
                    WHERE pr.researcher_id = %s
                    ORDER BY rp.fiscal_year DESC NULLS LAST, rp.id DESC;
                """, (researcher_id,))
                projects = []
                for row in cur.fetchall():
                    item = dict(row)
                    if item.get("budget") is not None:
                        item["budget"] = float(item["budget"])
                    projects.append(item)

                # 4. Associated aliases (former surnames / spelling variants)
                cur.execute(
                    """
                    SELECT id, alias_name, alias_type
                    FROM researcher_aliases
                    WHERE researcher_id = %s
                    ORDER BY created_at ASC;
                    """,
                    (researcher_id,),
                )
                aliases = [dict(row) for row in cur.fetchall()]

                # 5. Compute stats
                q_counts = {"Q1": 0, "Q2": 0, "Q3": 0, "Q4": 0, "Unranked": 0}
                for p in pubs:
                    q = p.get("quartile") or "Unranked"
                    if q in q_counts:
                        q_counts[q] += 1
                    else:
                        q_counts["Unranked"] += 1

                res_data = dict(researcher)
                res_data["total_publications"] = len(pubs)
                res_data["total_projects"] = len(projects)
                res_data["quartile_counts"] = q_counts
                res_data["publications"] = pubs
                res_data["projects"] = projects
                res_data["aliases"] = aliases
                return jsonify(res_data)
    except Exception as e:
        logger.error(f"Error fetching researcher {researcher_id}: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/researchers/merge", methods=["POST"])
def merge_researchers():
    """Merge duplicate or former-surname researcher (source_id) into canonical researcher (target_id)."""
    try:
        data = request.get_json(force=True, silent=True) or {}
        source_id = data.get("source_id")
        target_id = data.get("target_id")
        alias_type = clean_str(data.get("alias_type")) or "former_surname"
        if alias_type not in {"former_surname", "spelling", "alias"}:
            alias_type = "alias"

        if not source_id or not target_id:
            return jsonify({"error": "กรุณาระบุ source_id และ target_id"}), 400
        try:
            source_id = int(source_id)
            target_id = int(target_id)
        except (TypeError, ValueError):
            return jsonify({"error": "รหัสนักวิจัยไม่ถูกต้อง"}), 400
        if source_id == target_id:
            return jsonify({"error": "ไม่สามารถรวมรายชื่อเดียวกันได้"}), 400

        from research_importer import prefix_rank, rebuild_publication_departments, register_researcher_alias

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM researchers WHERE id IN (%s, %s);", (source_id, target_id))
                found = {r["id"]: dict(r) for r in cur.fetchall()}
                if source_id not in found or target_id not in found:
                    return jsonify({"error": "ไม่พบข้อมูลนักวิจัยที่ต้องการรวม"}), 404

                src = found[source_id]
                dst = found[target_id]

                best_prefix = dst.get("prefix_title")
                if src.get("prefix_title") and prefix_rank(src["prefix_title"]) > prefix_rank(best_prefix):
                    best_prefix = src["prefix_title"]
                best_dept = dst.get("department_id") or src.get("department_id")
                best_fac = dst.get("faculty_id") or src.get("faculty_id")
                best_acad = dst.get("academic_position") or src.get("academic_position")
                best_pos = dst.get("position_type") or src.get("position_type")
                best_en = dst.get("full_name_en") or src.get("full_name_en")
                best_internal = bool(dst.get("is_internal") or src.get("is_internal"))
                best_current = bool(dst.get("is_current_staff") or src.get("is_current_staff"))

                cur.execute(
                    """
                    UPDATE researchers
                    SET prefix_title = %s, department_id = %s, faculty_id = %s,
                        academic_position = %s, position_type = %s, full_name_en = %s,
                        is_internal = %s, is_current_staff = %s
                    WHERE id = %s;
                    """,
                    (
                        best_prefix, best_dept, best_fac, best_acad,
                        best_pos, best_en, best_internal, best_current, target_id,
                    ),
                )

                if src.get("full_name_th"):
                    register_researcher_alias(cur, target_id, src["full_name_th"], alias_type=alias_type)
                cur.execute(
                    "UPDATE researcher_aliases SET researcher_id = %s WHERE researcher_id = %s;",
                    (target_id, source_id),
                )

                cur.execute(
                    """
                    DELETE FROM publication_authors pa_src
                    WHERE pa_src.researcher_id = %s
                      AND EXISTS (
                          SELECT 1 FROM publication_authors pa_dst
                          WHERE pa_dst.publication_id = pa_src.publication_id AND pa_dst.researcher_id = %s
                      );
                    """,
                    (source_id, target_id),
                )
                cur.execute(
                    "UPDATE publication_authors SET researcher_id = %s WHERE researcher_id = %s;",
                    (target_id, source_id),
                )

                cur.execute(
                    """
                    DELETE FROM project_researchers pr_src
                    WHERE pr_src.researcher_id = %s
                      AND EXISTS (
                          SELECT 1 FROM project_researchers pr_dst
                          WHERE pr_dst.project_id = pr_src.project_id AND pr_dst.researcher_id = %s
                      );
                    """,
                    (source_id, target_id),
                )
                cur.execute(
                    "UPDATE project_researchers SET researcher_id = %s WHERE researcher_id = %s;",
                    (target_id, source_id),
                )

                cur.execute(
                    "UPDATE publications SET lead_researcher_id = %s WHERE lead_researcher_id = %s;",
                    (target_id, source_id),
                )
                cur.execute(
                    "UPDATE publications SET created_by = %s WHERE created_by = %s;",
                    (target_id, source_id),
                )
                cur.execute(
                    "UPDATE publications SET updated_by = %s WHERE updated_by = %s;",
                    (target_id, source_id),
                )
                cur.execute("DELETE FROM researchers WHERE id = %s;", (source_id,))
                rebuild_publication_departments(cur)
            conn.commit()

        realtime_broker.publish(
            entity="researchers",
            action="merged",
            record_id=target_id,
            summary=f"รวมรายชื่อ '{src.get('full_name_th')}' เข้ากับ '{dst.get('full_name_th')}' สำเร็จ",
        )

        return jsonify({
            "success": True,
            "target_id": target_id,
            "merged_from": src.get("full_name_th"),
            "merged_into": dst.get("full_name_th"),
            "message": f"รวมรายชื่อ '{src.get('full_name_th')}' เข้ากับ '{dst.get('full_name_th')}' และบันทึกชื่อเดิมเรียบร้อยแล้ว",
        })
    except Exception as e:
        logger.error(f"Error merging researchers: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/researchers", methods=["POST"])
def create_researcher():
    """Create a new researcher record"""
    try:
        data = request.get_json(force=True, silent=True) or {}
        name_th = clean_str(data.get("full_name_th"))
        name_en = clean_str(data.get("full_name_en"))
        if not name_th and not name_en:
            return jsonify({"error": "ต้องระบุชื่อ-นามสกุลนักวิจัย (ภาษาไทยหรือภาษาอังกฤษ)"}), 400

        prefix = clean_str(data.get("prefix_title"))
        position = clean_str(data.get("academic_position"))
        pos_type = clean_str(data.get("position_type"))

        def _parse_opt_int(val):
            if val is None or val == "":
                return None
            return int(val)

        try:
            faculty_id = _parse_opt_int(data.get("faculty_id"))
            department_id = _parse_opt_int(data.get("department_id"))
        except (TypeError, ValueError):
            return jsonify({"error": "รหัสคณะหรือภาควิชาไม่ถูกต้อง"}), 400

        is_current_staff = bool(data.get("is_current_staff", False))
        is_internal = True if is_current_staff else bool(data.get("is_internal", True))
        if not is_internal:
            is_current_staff = False

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO researchers 
                    (prefix_title, full_name_th, full_name_en, academic_position, position_type, faculty_id, department_id, is_internal, is_current_staff)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id;
                """, (prefix, name_th or name_en, name_en, position, pos_type, faculty_id, department_id, is_internal, is_current_staff))
                new_id = cur.fetchone()["id"]
            conn.commit()

        realtime_broker.publish(
            entity="researchers",
            action="created",
            record_id=new_id,
            summary=f"เพิ่มข้อมูลนักวิจัยใหม่: {name_th or name_en}",
        )

        return jsonify({
            "success": True,
            "id": new_id,
            "message": "เพิ่มข้อมูลนักวิจัยสำเร็จ"
        }), 201
    except Exception as e:
        logger.error(f"Error creating researcher: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/researchers/<int:researcher_id>", methods=["PUT"])
def update_researcher(researcher_id):
    """Update researcher record and keep publication department mappings in sync"""
    try:
        data = request.get_json(force=True, silent=True) or {}
        if not data:
            return jsonify({"error": "ไม่พบข้อมูลที่ต้องการแก้ไข"}), 400

        def _parse_opt_int(val):
            if val is None or val == "":
                return None
            return int(val)

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM researchers WHERE id = %s;", (researcher_id,))
                existing = cur.fetchone()
                if not existing:
                    return jsonify({"error": "ไม่พบข้อมูลนักวิจัย"}), 404
                existing = dict(existing)

                updates = {}
                for str_field in ["prefix_title", "full_name_th", "full_name_en", "academic_position", "position_type"]:
                    if str_field in data:
                        updates[str_field] = clean_str(data.get(str_field))

                for int_field in ["faculty_id", "department_id"]:
                    if int_field in data:
                        try:
                            updates[int_field] = _parse_opt_int(data.get(int_field))
                        except (TypeError, ValueError):
                            return jsonify({"error": f"ค่า {int_field} ไม่ถูกต้อง"}), 400

                # Validate non-empty primary display name (full_name_th is NOT NULL)
                next_name_th = updates.get("full_name_th", existing.get("full_name_th"))
                next_name_en = updates.get("full_name_en", existing.get("full_name_en"))
                if "full_name_th" in updates and not next_name_th:
                    if next_name_en:
                        updates["full_name_th"] = next_name_en
                        next_name_th = next_name_en
                    else:
                        return jsonify({"error": "กรุณาระบุชื่อ-นามสกุล (ภาษาไทยหรือภาษาอังกฤษ)"}), 400

                # Keep is_internal and is_current_staff consistent
                if "is_internal" in data or "is_current_staff" in data:
                    next_is_internal = bool(data["is_internal"]) if "is_internal" in data else bool(existing.get("is_internal"))
                    next_is_current = bool(data["is_current_staff"]) if "is_current_staff" in data else bool(existing.get("is_current_staff"))
                    if "is_current_staff" in data and next_is_current:
                        next_is_internal = True
                    if not next_is_internal:
                        next_is_current = False
                    updates["is_internal"] = next_is_internal
                    updates["is_current_staff"] = next_is_current

                if not updates:
                    return jsonify({"error": "ไม่มีข้อมูลที่ต้องการอัปเดต"}), 400

                fields = [f"{col} = %s" for col in updates.keys()]
                params = list(updates.values()) + [researcher_id]
                cur.execute(f"UPDATE researchers SET {', '.join(fields)} WHERE id = %s;", tuple(params))

                # Optionally record the previous Thai name as an alias when renaming (e.g., surname change)
                old_name = clean_str(existing.get("full_name_th"))
                if (
                    bool(data.get("save_old_name_as_alias"))
                    and old_name
                    and next_name_th
                    and old_name.strip().lower() != next_name_th.strip().lower()
                ):
                    from research_importer import register_researcher_alias
                    alias_type = clean_str(data.get("old_name_alias_type")) or "former_surname"
                    if alias_type not in {"former_surname", "spelling", "alias"}:
                        alias_type = "former_surname"
                    register_researcher_alias(cur, researcher_id, old_name, alias_type=alias_type)

                # Rebuild publication_departments whenever department or internal affiliation changed
                dept_changed = (
                    ("department_id" in updates and updates["department_id"] != existing.get("department_id"))
                    or ("is_internal" in updates and updates["is_internal"] != existing.get("is_internal"))
                )
                if dept_changed:
                    from research_importer import rebuild_publication_departments
                    rebuild_publication_departments(cur)

            conn.commit()

        realtime_broker.publish(
            entity="researchers",
            action="updated",
            record_id=researcher_id,
            summary=f"อัปเดตข้อมูลนักวิจัย: {next_name_th or next_name_en}",
        )

        return jsonify({
            "success": True,
            "id": researcher_id,
            "message": "แก้ไขข้อมูลนักวิจัยสำเร็จ"
        })
    except Exception as e:
        logger.error(f"Error updating researcher {researcher_id}: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/researchers/<int:researcher_id>/aliases", methods=["POST"])
def add_researcher_alias(researcher_id):
    """Add a former surname or spelling alias to a researcher"""
    try:
        data = request.get_json(force=True, silent=True) or {}
        alias_name = clean_str(data.get("alias_name"))
        alias_type = clean_str(data.get("alias_type")) or "former_surname"
        if alias_type not in {"former_surname", "spelling", "alias"}:
            alias_type = "alias"
        if not alias_name:
            return jsonify({"error": "กรุณาระบุชื่อเดิมหรือตัวสะกดอื่น"}), 400

        from research_importer import register_researcher_alias

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM researchers WHERE id = %s;", (researcher_id,))
                if not cur.fetchone():
                    return jsonify({"error": "ไม่พบข้อมูลนักวิจัย"}), 404
                register_researcher_alias(cur, researcher_id, alias_name, alias_type=alias_type)
            conn.commit()

        realtime_broker.publish(
            entity="researchers",
            action="updated",
            record_id=researcher_id,
            summary=f"เพิ่มชื่อเดิม/ตัวสะกดอื่น: {alias_name}",
        )
        return jsonify({"success": True, "message": "เพิ่มชื่อเดิม/ตัวสะกดอื่นสำเร็จ"}), 201
    except Exception as e:
        logger.error(f"Error adding alias for researcher {researcher_id}: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/researchers/<int:researcher_id>/aliases/<int:alias_id>", methods=["DELETE"])
def delete_researcher_alias(researcher_id, alias_id):
    """Remove an alias from a researcher"""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM researcher_aliases WHERE id = %s AND researcher_id = %s RETURNING id;",
                    (alias_id, researcher_id),
                )
                if not cur.fetchone():
                    return jsonify({"error": "ไม่พบชื่อเดิมที่ต้องการลบ"}), 404
            conn.commit()

        realtime_broker.publish(
            entity="researchers",
            action="updated",
            record_id=researcher_id,
            summary="ลบชื่อเดิม/ตัวสะกดอื่นของนักวิจัย",
        )
        return jsonify({"success": True, "message": "ลบชื่อเดิมสำเร็จ"})
    except Exception as e:
        logger.error(f"Error deleting alias {alias_id} for researcher {researcher_id}: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/researchers/<int:researcher_id>", methods=["DELETE"])
def delete_researcher(researcher_id):
    """Delete researcher record"""
    try:
        from research_importer import rebuild_publication_departments

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id, department_id FROM researchers WHERE id = %s;", (researcher_id,))
                row = cur.fetchone()
                if not row:
                    return jsonify({"error": "ไม่พบข้อมูลนักวิจัย"}), 404

                had_dept = row["department_id"] is not None
                cur.execute("DELETE FROM researchers WHERE id = %s;", (researcher_id,))
                if had_dept:
                    rebuild_publication_departments(cur)
            conn.commit()

        realtime_broker.publish(
            entity="researchers",
            action="deleted",
            record_id=researcher_id,
            summary="ลบข้อมูลนักวิจัยออกจากระบบ",
        )

        return jsonify({
            "success": True,
            "id": researcher_id,
            "message": "ลบข้อมูลนักวิจัยสำเร็จ"
        })
    except Exception as e:
        logger.error(f"Error deleting researcher {researcher_id}: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/faculties", methods=["GET"])
def get_faculties():
    """Get all faculties with researcher count"""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT 
                        f.*,
                        COUNT(r.id) as researcher_count
                    FROM faculties f
                    LEFT JOIN researchers r ON f.id = r.faculty_id
                    GROUP BY f.id
                    ORDER BY f.id;
                """)
                records = cur.fetchall()
                return jsonify([dict(row) for row in records])
    except Exception as e:
        logger.error(f"Error fetching faculties: {e}")
        return jsonify({"error": str(e)}), 500


@app.route("/api/departments", methods=["GET"])
def get_departments():
    """Get departments with researcher and publication counts."""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT
                        d.id,
                        d.name,
                        COUNT(DISTINCT r.id) AS researcher_count,
                        COUNT(DISTINCT pd.publication_id) AS publication_count
                    FROM departments d
                    LEFT JOIN researchers r ON r.department_id = d.id
                    LEFT JOIN publication_departments pd ON pd.department_id = d.id
                    GROUP BY d.id, d.name
                    ORDER BY d.name;
                """)
                return jsonify([dict(row) for row in cur.fetchall()])
    except Exception as e:
        logger.error(f"Error fetching departments: {e}")
        return jsonify({"error": str(e)}), 500


# ============================================================================
# GRANT PROGRAM CATALOG, FUNDING SOURCES & PROJECTS APIS
# ============================================================================

GRANT_PROGRAM_CATALOG = [
    {
        "key": "FF",
        "short_label": "FF (Fundamental Fund)",
        "name_th": "ทุน Fundamental Fund (กองทุน ววน.)",
        "name_en": "Fundamental Fund (FF)",
        "category": "INTERNAL",
        "what_it_does": "งบประมาณสนับสนุนงานวิจัยและนวัตกรรมตามพันธกิจหลักของมหาวิทยาลัย ภายใต้กองทุนส่งเสริมวิทยาศาสตร์ วิจัยและนวัตกรรม (ววน.) เพื่อสร้างองค์ความรู้เชิงลึก โครงสร้างพื้นฐานด้านการวิจัย และต่อยอดผลงานวิจัยสู่การใช้ประโยชน์เชิงวิชาการ เศรษฐกิจ และสังคม",
        "who_is_eligible": "อาจารย์และนักวิจัยประจำคณะวิทยาศาสตร์ประยุกต์ มจพ.",
        "activities": [
            "พัฒนาโครงการวิจัยเชิงลึกและแผนงานวิจัยแบบบูรณาการตามยุทธศาสตร์ชาติ",
            "สนับสนุนครุภัณฑ์ วัสดุวิจัย ค่าตอบแทน และการจัดทำบทความตีพิมพ์ในฐานข้อมูลนานาชาติ (Scopus / WoS)",
            "ติดตามผลการดำเนินงานตามสัญญาและรายงานความก้าวหน้าผ่านสำนักวิจัยฯ (STRI)",
        ],
        "official_url": "https://stri.kmutnb.ac.th/",
        "official_label": "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ. (STRI)",
        "portal_url": "https://research.kmutnb.ac.th/",
        "portal_label": "ฐานข้อมูลวิจัย มจพ.",
    },
    {
        "key": "SCI_APPLIED",
        "short_label": "ทุนคณะวิทยาศาสตร์ประยุกต์",
        "name_th": "ทุนวิจัยคณะวิทยาศาสตร์ประยุกต์ (Sci. Applied Grant)",
        "name_en": "Faculty of Applied Science Research Grant",
        "category": "INTERNAL",
        "what_it_does": "ทุนอุดหนุนการวิจัยจากเงินรายได้คณะวิทยาศาสตร์ประยุกต์ มจพ. (ครอบคลุมทุนวิจัยคณะวิทยาศาสตร์ประยุกต์และทุนนักวิจัยทั่วไป ตั้งแต่ปีงบประมาณ พ.ศ. 2555–2569) เพื่อสนับสนุนโครงการวิจัยพื้นฐาน วิจัยเชิงประยุกต์ และวิจัยเพื่อการพัฒนาของคณาจารย์ทุกภาควิชา",
        "who_is_eligible": "คณาจารย์และบุคลากรประจำทุกภาควิชาในคณะวิทยาศาสตร์ประยุกต์ มจพ.",
        "activities": [
            "ยื่นข้อเสนอโครงการและประเมินผ่านระบบบริหารจัดการทุนวิจัยของคณะฯ (sci.kmutnb.ac.th/rp)",
            "สนับสนุนงบประมาณโครงการวิจัยพื้นฐาน เชิงประยุกต์ และเพื่อการพัฒนา",
            "ติดตามการเผยแพร่ผลงานในวารสารวิชาการ/การประชุมวิชาการ และการนำไปใช้ประโยชน์จนปิดทุน",
        ],
        "official_url": "http://sci.kmutnb.ac.th/rp/home",
        "official_label": "ระบบเสนอโครงการวิจัย คณะวิทยาศาสตร์ประยุกต์",
        "portal_url": "https://sci.kmutnb.ac.th/",
        "portal_label": "เว็บไซต์คณะวิทยาศาสตร์ประยุกต์ มจพ.",
    },
    {
        "key": "KNOW",
        "short_label": "Know (พัฒนาองค์ความรู้ใหม่)",
        "name_th": "ทุนพัฒนาองค์ความรู้ใหม่ (Knowledge Management)",
        "name_en": "Knowledge Management Research Grant (Know)",
        "category": "INTERNAL",
        "what_it_does": "ทุนสนับสนุนการวิจัยเพื่อพัฒนาองค์ความรู้ใหม่ นวัตกรรม และเทคโนโลยีที่ตอบสนองต่อเป้าหมายของภาคอุตสาหกรรม การยกระดับกระบวนการทำงาน และการแก้ปัญหาเชิงประยุกต์อย่างเป็นระบบ",
        "who_is_eligible": "อาจารย์และนักวิจัย มจพ. ที่พัฒนาโครงการวิจัยเชื่อมโยงองค์ความรู้ใหม่และภาคอุตสาหกรรม",
        "activities": [
            "เบิกจ่ายงบประมาณเป็นงวด (งวดที่ 1–3) ตามแผนการดำเนินงานในสัญญา",
            "สร้างต้นแบบ นวัตกรรม หรือองค์ความรู้ใหม่ที่พร้อมถ่ายทอดสู่หน่วยงาน/ภาคอุตสาหกรรม",
            "ส่งรายงานความก้าวหน้า รายงานฉบับสมบูรณ์ และเผยแพร่ผลงานตามเงื่อนไขทุน",
        ],
        "official_url": "https://stri.kmutnb.ac.th/",
        "official_label": "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ. (STRI)",
        "portal_url": "https://research.kmutnb.ac.th/",
        "portal_label": "ฐานข้อมูลวิจัย มจพ.",
    },
    {
        "key": "BASIC",
        "short_label": "Basic (วิจัยพื้นฐาน)",
        "name_th": "ทุนวิจัยพื้นฐาน (Basic Research)",
        "name_en": "Basic Research Grant",
        "category": "INTERNAL",
        "what_it_does": "ทุนส่งเสริมการวิจัยพื้นฐานเพื่อเพิ่มพูนองค์ความรู้ ทฤษฎี และค้นพบหลักการใหม่ทางวิทยาศาสตร์ คณิตศาสตร์ และเทคโนโลยี อันเป็นรากฐานสำคัญในการต่อยอดงานวิจัยและตีพิมพ์ในวารสารระดับนานาชาติ",
        "who_is_eligible": "อาจารย์และนักวิจัยประจำคณะวิทยาศาสตร์ประยุกต์ มจพ.",
        "activities": [
            "ดำเนินการศึกษาค้นคว้าเชิงทฤษฎี การทดลอง และการสร้างแบบจำลองทางวิทยาศาสตร์",
            "รับการจัดสรรงบประมาณและเบิกจ่ายรายงวดตามเงื่อนไขสัญญารับทุน มจพ.",
            "ผลิตผลงานตีพิมพ์ในวารสารวิชาการระดับนานาชาติตามเกณฑ์ปิดทุน",
        ],
        "official_url": "https://stri.kmutnb.ac.th/",
        "official_label": "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ. (STRI)",
        "portal_url": "https://research.kmutnb.ac.th/",
        "portal_label": "ฐานข้อมูลวิจัย มจพ.",
    },
    {
        "key": "NEW",
        "short_label": "New (นักวิจัยรุ่นใหม่)",
        "name_th": "ทุนนักวิจัยรุ่นใหม่ (New Researcher)",
        "name_en": "New Researcher Grant",
        "category": "INTERNAL",
        "what_it_does": "ทุนสนับสนุนอาจารย์และนักวิจัยรุ่นใหม่ที่เพิ่งเริ่มต้นเส้นทางงานวิจัยอย่างเต็มตัว เพื่อสร้างประสบการณ์การบริหารโครงการวิจัย สร้างเครือข่ายความร่วมมือ และผลิตผลงานตีพิมพ์วิชาการ",
        "who_is_eligible": "อาจารย์บรรจุใหม่หรือผู้สำเร็จการศึกษาระดับปริญญาเอกในช่วง 2–3 ปีแรกของการปฏิบัติงาน",
        "activities": [
            "สนับสนุนทุนตั้งต้นในการทำวิจัยอิสระหรือวิจัยร่วมกับอาจารย์พี่เลี้ยง",
            "ติดตามการเบิกจ่ายรายงวดและรายงานความก้าวหน้าตลอดอายุสัญญา",
            "ส่งเสริมการตีพิมพ์บทความวิจัยในฐานข้อมูลระดับชาติและนานาชาติ",
        ],
        "official_url": "https://stri.kmutnb.ac.th/",
        "official_label": "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ. (STRI)",
        "portal_url": "http://sci.kmutnb.ac.th/rp/home",
        "portal_label": "ระบบเสนอโครงการวิจัย คณะวิทยาศาสตร์ประยุกต์",
    },
    {
        "key": "POSTDOC",
        "short_label": "PostDoc (หลังปริญญาเอก)",
        "name_th": "ทุนนักวิจัยหลังปริญญาเอก (Postdoctoral Fellowship)",
        "name_en": "Postdoctoral Fellowship Grant",
        "category": "INTERNAL",
        "what_it_does": "ทุนสนับสนุนการดำเนินโครงการวิจัยของนักวิจัยระดับหลังปริญญาเอก (ทั้งชาวไทยและต่างชาติ) ร่วมกับอาจารย์ที่ปรึกษาคณะวิทยาศาสตร์ประยุกต์ เพื่อยกระดับคุณภาพงานวิจัยและผลงานตีพิมพ์ระดับนานาชาติ",
        "who_is_eligible": "นักวิจัยผู้สำเร็จการศึกษาระดับปริญญาเอก ภายใต้การดูแลของอาจารย์ที่ปรึกษา มจพ.",
        "activities": [
            "ทำวิจัยเต็มเวลาร่วมกับกลุ่มวิจัยและอาจารย์ที่ปรึกษาในคณะวิทยาศาสตร์ประยุกต์",
            "สร้างความร่วมมือกับนักวิจัยนานาชาติและผลิตบทความในวารสาร Scopus Q1/Q2",
            "ติดตามสถานะสัญญาและผลงานตีพิมพ์ตามเงื่อนไขทุนหลังปริญญาเอก",
        ],
        "official_url": "https://stri.kmutnb.ac.th/",
        "official_label": "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ. (STRI)",
        "portal_url": "https://research.kmutnb.ac.th/",
        "portal_label": "ฐานข้อมูลวิจัย มจพ.",
    },
    {
        "key": "PHD",
        "short_label": "PhD (ดุษฎีบัณฑิต)",
        "name_th": "ทุนโครงการดุษฎีบัณฑิต (Doctoral Scholarship)",
        "name_en": "Doctoral Scholarship Grant (PhD)",
        "category": "INTERNAL",
        "what_it_does": "ทุนสนับสนุนนักศึกษาระดับปริญญาเอกและอาจารย์ที่ปรึกษาในการทำวิจัยวิทยานิพนธ์เชิงลึก เพื่อผลิตดุษฎีบัณฑิตที่มีศักยภาพสูงและสร้างผลงานวิจัยที่เป็นที่ยอมรับในระดับสากล",
        "who_is_eligible": "นักศึกษาระดับปริญญาเอกและอาจารย์ที่ปรึกษาประจำคณะวิทยาศาสตร์ประยุกต์ มจพ.",
        "activities": [
            "สนับสนุนการดำเนินงานวิจัยเพื่อวิทยานิพนธ์ระดับดุษฎีบัณฑิตตามสัญญา",
            "ติดตามความก้าวหน้าการทำวิจัยและการเผยแพร่บทความวิจัยระดับนานาชาติ",
        ],
        "official_url": "https://stri.kmutnb.ac.th/",
        "official_label": "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ. (STRI)",
        "portal_url": "https://grad.kmutnb.ac.th/",
        "portal_label": "บัณฑิตวิทยาลัย มจพ.",
    },
    {
        "key": "OTHER_INTERNAL",
        "short_label": "ทุนภายในอื่นๆ",
        "name_th": "ทุนส่งเสริมและพัฒนานักวิจัยภายในอื่นๆ",
        "name_en": "Other Internal Research Grants",
        "category": "INTERNAL",
        "what_it_does": "ทุนส่งเสริมศักยภาพนักวิจัยเฉพาะทางอื่นๆ เช่น ทุนพัฒนานักวิจัย (เมธีวิจัย สกว.) และทุนสนับสนุนนักวิจัยร่วมกับหน่วยงานวิชาการ",
        "who_is_eligible": "คณาจารย์และนักวิจัยคณะวิทยาศาสตร์ประยุกต์ มจพ.",
        "activities": [
            "สนับสนุนการสร้างนักวิจัยแกนนำและโครงการวิจัยต่อเนื่อง",
            "จัดเก็บข้อมูลและติดตามการปิดทุนร่วมกับส่วนงานวิจัยของคณะฯ",
        ],
        "official_url": "https://research.kmutnb.ac.th/",
        "official_label": "ฐานข้อมูลวิจัย มจพ.",
        "portal_url": "https://stri.kmutnb.ac.th/",
        "portal_label": "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ.",
    },
    {
        "key": "EXT_GOV",
        "short_label": "ทุนภายนอก ภาครัฐ",
        "name_th": "ทุนวิจัยภายนอก — หน่วยงานภาครัฐ (Government)",
        "name_en": "External Government Research Grants",
        "category": "EXTERNAL",
        "what_it_does": "งบประมาณวิจัยและงานบริการวิชาการที่คณาจารย์ได้รับโดยตรงจากหน่วยงานภาครัฐและองค์การมหาชนภายนอกมหาวิทยาลัย เช่น วช., บพข., สป.อว., สสน., สพธอ., สศส., สคช., กรมประชาสัมพันธ์ และสำนักงานอัยการสูงสุด",
        "who_is_eligible": "คณาจารย์และคณะผู้วิจัยที่ยื่นข้อเสนอผ่านสำนักวิจัยฯ (STRI) หรืออุทยานเทคโนโลยี (Technopark)",
        "activities": [
            "ดำเนินโครงการวิจัยระดับประเทศ โครงการเพิ่มขีดความสามารถในการแข่งขัน และงานจ้างที่ปรึกษาภาครัฐ",
            "ประสานงานทำสัญญาและบริหารงบประมาณผ่าน STRI หรือ Technopark มจพ.",
            "ส่งมอบผลงานวิจัย ต้นแบบ หรือรายงานการตรวจสอบตามข้อกำหนดของหน่วยงานผู้ให้ทุน",
        ],
        "official_url": "https://nriis.go.th/",
        "official_label": "ระบบข้อมูลสารสนเทศวิจัยและนวัตกรรมแห่งชาติ (NRIIS)",
        "portal_url": "https://stri.kmutnb.ac.th/",
        "portal_label": "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ.",
    },
    {
        "key": "EXT_PRIVATE",
        "short_label": "ทุนภายนอก เอกชน/อุตสาหกรรม",
        "name_th": "ทุนวิจัยภายนอก — บริษัทเอกชนและภาคอุตสาหกรรม",
        "name_en": "External Private & Industry Research Grants",
        "category": "EXTERNAL",
        "what_it_does": "ทุนสนับสนุนการวิจัย พัฒนาเทคโนโลยี ทดสอบมาตรฐานผลิตภัณฑ์ และสร้างนวัตกรรมร่วมกับบริษัทเอกชนและภาคอุตสาหกรรม เพื่อนำองค์ความรู้ทางวิทยาศาสตร์ไปใช้ประโยชน์เชิงพาณิชย์",
        "who_is_eligible": "คณาจารย์และทีมวิจัยที่ร่วมพัฒนาโจทย์วิจัยกับสถานประกอบการเอกชนและภาคอุตสาหกรรม",
        "activities": [
            "วิจัยและพัฒนาเทคโนโลยีหรือทดสอบประสิทธิภาพผลิตภัณฑ์ตามมาตรฐานสากลร่วมกับภาคเอกชน",
            "ถ่ายทอดเทคโนโลยีและต่อยอดผลงานวิจัยสู่ภาคอุตสาหกรรมและเชิงพาณิชย์",
        ],
        "official_url": "https://technopark.kmutnb.ac.th/",
        "official_label": "อุทยานเทคโนโลยี มจพ. (Technopark)",
        "portal_url": "https://research.kmutnb.ac.th/",
        "portal_label": "ฐานข้อมูลวิจัย มจพ.",
    },
]

GRANT_PROGRAM_MAP = {item["key"]: item for item in GRANT_PROGRAM_CATALOG}

EXTERNAL_AGENCY_DIRECTORY = [
    ("สำนักงานการวิจัยแห่งชาติ", "https://www.nrct.go.th/", "หน่วยงานหลักในการให้ทุนวิจัยและนวัตกรรมแห่งชาติ (วช.) ภายใต้กระทรวง อว."),
    ("วช.", "https://www.nrct.go.th/", "สำนักงานการวิจัยแห่งชาติ (วช.) สนับสนุนทุนวิจัยและนวัตกรรมระดับประเทศ"),
    ("บพข.", "https://pmuc.or.th/", "หน่วยบริหารและจัดการทุนด้านการเพิ่มความสามารถในการแข่งขันของประเทศ (บพข.) สนับสนุนงานวิจัยต่อยอดอุตสาหกรรมและเชิงพาณิชย์"),
    ("เพิ่มความสามารถในการแข่งขัน", "https://pmuc.or.th/", "หน่วยบริหารและจัดการทุนด้านการเพิ่มความสามารถในการแข่งขันของประเทศ (บพข.)"),
    ("สำนักงานปลัดกระทรวงการอุดมศึกษา", "https://www.mhesi.go.th/", "สำนักงานปลัดกระทรวง อว. สนับสนุนโครงการวิจัยและพัฒนากำลังคนด้านอุดมศึกษาและวิทยาศาสตร์"),
    ("สารสนเทศทรัพยากรน้ำ", "https://www.hii.or.th/", "สถาบันสารสนเทศทรัพยากรน้ำ (องค์การมหาชน) สนับสนุนงานวิจัยและแบบจำลองด้านการบริหารจัดการน้ำและอุทกภัย"),
    ("เศรษฐกิจสร้างสรรค์", "https://www.cea.or.th/", "สำนักงานส่งเสริมเศรษฐกิจสร้างสรรค์ (องค์การมหาชน) สนับสนุนโครงการพัฒนาระบบและเทคโนโลยีสารสนเทศ"),
    ("ธุรกรรมทางอิเล็กทรอนิกส์", "https://www.etda.or.th/", "สำนักงานพัฒนาธุรกรรมทางอิเล็กทรอนิกส์ (ETDA) สนับสนุนงานตรวจสอบและยกระดับมาตรฐานความมั่นคงปลอดภัยสารสนเทศ"),
    ("คุณวุฒิวิชาชีพ", "https://www.tpqi.go.th/", "สถาบันคุณวุฒิวิชาชีพ (องค์การมหาชน) สนับสนุนโครงการพัฒนามาตรฐานอาชีพและระบบสารสนเทศ"),
    ("กรมประชาสัมพันธ์", "https://www.prd.go.th/", "หน่วยงานภาครัฐที่สนับสนุนงานบริการวิชาการและการพัฒนาความมั่นคงปลอดภัยระบบสารสนเทศ"),
    ("สำนักงานอัยการสูงสุด", "https://www.ago.go.th/", "หน่วยงานภาครัฐที่สนับสนุนงานวิจัยและบริการวิชาการด้านเทคโนโลยีสารสนเทศ"),
    ("นำวิวัฒน์", "https://www.namwiwat.com/", "บริษัท นำวิวัฒน์ เมดิคอล คอร์ปอเรชั่น จำกัด (มหาชน) ผู้ผลิตเครื่องมือแพทย์ สนับสนุนงานวิจัยและทดสอบมาตรฐานเครื่องมือแพทย์"),
    ("คณะวิทยาศาสตร์ประยุกต์", "http://sci.kmutnb.ac.th/rp/home", "ระบบบริหารจัดการทุนวิจัย คณะวิทยาศาสตร์ประยุกต์ มจพ."),
    ("ทุนนักวิจัยทั่วไป", "http://sci.kmutnb.ac.th/rp/home", "ทุนอุดหนุนวิจัยจากเงินรายได้คณะวิทยาศาสตร์ประยุกต์ สำหรับคณาจารย์และนักวิจัยทั่วไป"),
    ("ทุนนักวิจัยรุ่นใหม่", "https://stri.kmutnb.ac.th/", "ทุนอุดหนุนวิจัยสำหรับนักวิจัยรุ่นใหม่ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ"),
    ("องค์ความรู้ใหม่", "https://stri.kmutnb.ac.th/", "ทุนสนับสนุนการวิจัยเพื่อพัฒนาองค์ความรู้ใหม่ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ"),
    ("ทุนวิจัยภายใน มจพ.", "https://stri.kmutnb.ac.th/", "สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี มจพ. (STRI) ผู้บริหารทุนวิจัยภายในมหาวิทยาลัย"),
]


def resolve_agency_metadata(agency_name, program_key):
    text = (agency_name or "").strip()
    for keyword, url, desc in EXTERNAL_AGENCY_DIRECTORY:
        if keyword in text:
            return {"official_url": url, "description": desc}
    prog = GRANT_PROGRAM_MAP.get(program_key) or GRANT_PROGRAM_MAP["OTHER_INTERNAL"]
    return {"official_url": prog["official_url"], "description": prog["what_it_does"]}


def classify_project_program(project_code, funding_source_name, funding_source_type, project_type, source_sheet):
    code_upper = (project_code or "").strip().upper()
    sheet_upper = (source_sheet or "").strip().upper()
    fs_text = (funding_source_name or "").strip()
    is_ext = (funding_source_type or "").upper() == "EXTERNAL" or (project_type or "").lower() == "external_grant"

    if is_ext:
        if "องค์การมหาชน" in fs_text:
            return "EXT_GOV"
        if any(tok in fs_text for tok in ("บริษัท", "จำกัด", "บมจ.", "ห้างหุ้นส่วน", "เอกชน", "อุตสาหกรรม")):
            return "EXT_PRIVATE"
        return "EXT_GOV"

    if "-FF-" in code_upper or sheet_upper.startswith("FF-"):
        return "FF"
    if "-POST" in code_upper or "POSTDOC" in code_upper or "POST-DOC" in sheet_upper or "POSTDOC" in sheet_upper:
        return "POSTDOC"
    if "-PHD-" in code_upper or sheet_upper.startswith("PHD-"):
        return "PHD"
    if "-KNOW-" in code_upper or sheet_upper.startswith("KNOW-") or "องค์ความรู้ใหม่" in fs_text:
        return "KNOW"
    if "-BASIC-" in code_upper or sheet_upper.startswith("BASIC-"):
        return "BASIC"
    if "-NEW-" in code_upper or sheet_upper.startswith("NEW-") or "นักวิจัยรุ่นใหม่" in fs_text:
        return "NEW"
    if (
        "SCI" in code_upper
        or "คณะวิทยาศาสตร์ประยุกต์" in fs_text
        or "นักวิจัยทั่วไป" in fs_text
        or re.match(r"^25[56]\d$", sheet_upper)
    ):
        return "SCI_APPLIED"
    return "OTHER_INTERNAL"


def _first_raw_value(raw_data, keys):
    if not isinstance(raw_data, dict):
        return None
    for key in keys:
        if key in raw_data and raw_data[key] is not None:
            val = str(raw_data[key]).strip()
            if val and val.lower() not in {"nan", "none", "-", "null"}:
                return val
    return None


def _extract_installments(raw_data):
    if not isinstance(raw_data, dict):
        return []
    items = []
    for idx in (1, 2, 3, 4):
        key = f"งวดที่ {idx}"
        val = _first_raw_value(raw_data, [key])
        if val:
            items.append({"label": key, "value": val})
    return items


THAI_MONTH_MAP = {
    "มกราคม": 1, "ม.ค.": 1, "มค.": 1, "มค": 1,
    "กุมภาพันธ์": 2, "ก.พ.": 2, "กพ.": 2, "กพ": 2,
    "มีนาคม": 3, "มี.ค.": 3, "มีค.": 3, "มีค": 3,
    "เมษายน": 4, "เม.ย.": 4, "เมย.": 4, "เมย": 4,
    "พฤษภาคม": 5, "พ.ค.": 5, "พค.": 5, "พค": 5,
    "มิถุนายน": 6, "มิ.ย.": 6, "มิย.": 6, "มิย": 6,
    "กรกฎาคม": 7, "ก.ค.": 7, "กค.": 7, "กค": 7,
    "สิงหาคม": 8, "ส.ค.": 8, "สค.": 8, "สค": 8,
    "กันยายน": 9, "ก.ย.": 9, "กย.": 9, "กย": 9,
    "ตุลาคม": 10, "ต.ค.": 10, "ตค.": 10, "ตค": 10,
    "พฤศจิกายน": 11, "พ.ย.": 11, "พย.": 11, "พย": 11,
    "ธันวาคม": 12, "ธ.ค.": 12, "ธค.": 12, "ธค": 12,
}


def _last_day_of_month(year_ad, month):
    if month == 12:
        return datetime.date(year_ad, 12, 31)
    return datetime.date(year_ad, month + 1, 1) - datetime.timedelta(days=1)


def _normalize_thai_year(year_num):
    if year_num < 100:
        return (2500 + year_num) - 543
    if year_num >= 2400:
        return year_num - 543
    return year_num


def format_ddmmyyyy_be(date_obj):
    if not date_obj:
        return None
    if isinstance(date_obj, str):
        try:
            date_obj = datetime.date.fromisoformat(date_obj[:10])
        except ValueError:
            return date_obj
    return f"{date_obj.day:02d}/{date_obj.month:02d}/{date_obj.year + 543}"


def parse_thai_dates_in_text(text):
    """Extract chronological list of datetime.date values found in Thai text (e.g. '30 มีค. 68', 'ธันวาคม 2567', '30/09/2569')."""
    if not text:
        return []
    found = []
    # 1. Numeric DD/MM/YYYY or DD/MM/YY
    for m in re.finditer(r"(\d{1,2})\s*/\s*(\d{1,2})\s*/\s*(\d{2,4})", text):
        d, mo, y = int(m.group(1)), int(m.group(2)), _normalize_thai_year(int(m.group(3)))
        if 1 <= mo <= 12 and 1990 <= y <= 2100:
            try:
                found.append((m.start(), datetime.date(y, mo, min(d, _last_day_of_month(y, mo).day))))
            except ValueError:
                pass

    # 2. Thai month with optional day: "(DD) (ThaiMonth) (YY or YYYY)"
    month_pattern = "|".join(sorted((re.escape(k) for k in THAI_MONTH_MAP.keys()), key=len, reverse=True))
    regex = re.compile(rf"(?:(\d{{1,2}})\s+)?({month_pattern})\s*\.?\s*(\d{{2,4}})")
    for m in regex.finditer(text):
        day_str, month_tok, year_str = m.group(1), m.group(2), m.group(3)
        mo = THAI_MONTH_MAP.get(month_tok) or THAI_MONTH_MAP.get(month_tok.rstrip("."))
        if not mo:
            continue
        y = _normalize_thai_year(int(year_str))
        if not (1990 <= y <= 2100):
            continue
        try:
            if day_str:
                d = min(int(day_str), _last_day_of_month(y, mo).day)
                dt = datetime.date(y, mo, d)
            else:
                dt = _last_day_of_month(y, mo)
            found.append((m.start(), dt))
        except ValueError:
            pass

    found.sort(key=lambda pair: pair[0])
    return [dt for _, dt in found]


def extract_excel_extension_info(status_text, remarks_text):
    """Detect real grant extensions recorded in Excel status/remarks columns (never project title)."""
    combined_sources = [s for s in (status_text, remarks_text) if s]
    for src in combined_sources:
        if any(kw in src for kw in ("ขยาย", "ต่อเวลา")):
            dates = parse_thai_dates_in_text(src)
            ext_end = dates[-1] if dates else None
            return {
                "has_excel_extension": True,
                "extended_end_date": ext_end,
                "extension_note": src.strip(),
            }
    return {
        "has_excel_extension": False,
        "extended_end_date": None,
        "extension_note": None,
    }


def normalize_project_status_group(status, raw_data, db_extensions=None):
    status_text = (status or "").strip()
    lower = status_text.lower()
    remarks_text = _first_raw_value(raw_data, ["หมายเหตุ", "การดำเนินการ"]) or ""
    closed_date = _first_raw_value(raw_data, ["วันที่ปิดทุน"])
    excel_ext = extract_excel_extension_info(status_text, remarks_text)
    has_ext = excel_ext["has_excel_extension"] or bool(db_extensions)

    # Explicit "ยังไม่ปิดทุน" or "ขยายเวลา" in status always takes precedence over memo numbers in วันที่ปิดทุน
    if "ยังไม่ปิดทุน" in lower or "ขยายเวลา" in lower:
        return "EXTENDED" if has_ext else "ONGOING"
    if lower == "คืนทุน":
        return "CLOSED"
    # "สิ้นสุดสัญญา" (Contract End Date) is NOT "ปิดทุน" (Closed Grant).
    if any(tok in lower for tok in ("ปิดทุน", "ปิดโครงการ", "เสร็จสิ้น")) or closed_date:
        return "CLOSED"
    if has_ext:
        return "EXTENDED"
    return "ONGOING"


def compute_project_deadline_info(item, raw_data, status_group, db_extensions=None):
    """
    Compute KMUTNB contract timeline (1 Oct -> 30 Sep default or explicit Excel dates),
    extension history (Excel + project_extensions table), and overdue alert message:
      'ต้องปฏิบัติแล้วเสร็จภายใน DD/MM/25XX (เลยกำหนด)'
    """
    db_extensions = db_extensions or []
    status_text = (item.get("status") or "").strip()
    remarks_text = _first_raw_value(raw_data, ["หมายเหตุ", "การดำเนินการ"]) or ""
    excel_ext = extract_excel_extension_info(status_text, remarks_text)

    # 1. Base contract start & end dates
    start_dt = item.get("start_date")
    end_dt = item.get("end_date")
    if isinstance(start_dt, str):
        try:
            start_dt = datetime.date.fromisoformat(start_dt[:10])
        except ValueError:
            start_dt = None
    if isinstance(end_dt, str):
        try:
            end_dt = datetime.date.fromisoformat(end_dt[:10])
        except ValueError:
            end_dt = None

    fy = item.get("fiscal_year")
    fy_ad = (fy - 543) if (fy and fy > 2500) else fy
    if not fy_ad and item.get("project_code"):
        m = re.search(r"(?:^|-)(\d{2})(?:-|$)", str(item["project_code"]))
        if m:
            two = int(m.group(1))
            if 55 <= two <= 75:
                fy_ad = (2500 + two) - 543

    if start_dt or end_dt:
        contract_dates_source = "EXCEL"
        contract_start_dt = start_dt or (datetime.date(fy_ad - 1, 10, 1) if fy_ad else None)
        contract_end_dt = end_dt or (datetime.date(fy_ad, 9, 30) if fy_ad else None)
    elif fy_ad:
        contract_dates_source = "FISCAL_YEAR_DEFAULT"
        contract_start_dt = datetime.date(fy_ad - 1, 10, 1)
        contract_end_dt = datetime.date(fy_ad, 9, 30)
    else:
        contract_dates_source = "UNKNOWN"
        contract_start_dt = None
        contract_end_dt = None

    # 2. Build unified extension timeline (Excel + DB records)
    extensions_list = []
    if excel_ext["has_excel_extension"]:
        extensions_list.append({
            "source": "EXCEL",
            "previous_end_date": contract_end_dt.isoformat() if contract_end_dt else None,
            "approved_end_date": excel_ext["extended_end_date"].isoformat() if excel_ext["extended_end_date"] else None,
            "approved_end_date_th": format_ddmmyyyy_be(excel_ext["extended_end_date"]),
            "reason": excel_ext["extension_note"],
            "status": "บันทึกขยายเวลาจากทะเบียน Excel",
        })

    latest_db_ext_dt = None
    latest_db_reason = None
    for ext in db_extensions:
        eff = ext.get("approved_end_date") or ext.get("requested_end_date")
        eff_dt = None
        if isinstance(eff, datetime.date):
            eff_dt = eff
        elif isinstance(eff, str):
            try:
                eff_dt = datetime.date.fromisoformat(eff[:10])
            except ValueError:
                eff_dt = None
        if eff_dt and (latest_db_ext_dt is None or eff_dt > latest_db_ext_dt):
            latest_db_ext_dt = eff_dt
            latest_db_reason = ext.get("reason")
        extensions_list.append({
            "id": ext.get("id"),
            "source": "SYSTEM",
            "previous_end_date": ext.get("previous_end_date").isoformat() if hasattr(ext.get("previous_end_date"), "isoformat") else ext.get("previous_end_date"),
            "requested_end_date": ext.get("requested_end_date").isoformat() if hasattr(ext.get("requested_end_date"), "isoformat") else ext.get("requested_end_date"),
            "approved_end_date": eff_dt.isoformat() if eff_dt else None,
            "approved_end_date_th": format_ddmmyyyy_be(eff_dt),
            "reason": ext.get("reason") or "ขอขยายระยะเวลาดำเนินโครงการ",
            "status": ext.get("status") or "อนุมัติขยายเวลา",
            "created_at": ext.get("created_at").isoformat() if hasattr(ext.get("created_at"), "isoformat") else ext.get("created_at"),
        })

    has_extension = len(extensions_list) > 0
    extended_end_dt = latest_db_ext_dt or excel_ext["extended_end_date"]
    extension_note = latest_db_reason or excel_ext["extension_note"]

    # 3. Effective deadline & KMUTNB alert formatting
    effective_deadline_dt = extended_end_dt or contract_end_dt
    today = datetime.date.today()
    is_overdue = False
    overdue_days = 0
    deadline_alert_level = "NORMAL"
    deadline_alert_text = None

    if status_group == "CLOSED":
        deadline_alert_level = "CLOSED"
    elif effective_deadline_dt:
        days_diff = (effective_deadline_dt - today).days
        ddmmyyyy = format_ddmmyyyy_be(effective_deadline_dt)
        if days_diff < 0:
            is_overdue = True
            overdue_days = abs(days_diff)
            deadline_alert_level = "OVERDUE_EXTENDED" if has_extension else "OVERDUE"
            deadline_alert_text = f"ต้องปฏิบัติแล้วเสร็จภายใน {ddmmyyyy} (เลยกำหนด)"
        elif has_extension:
            deadline_alert_level = "EXTENDED_ACTIVE"
            deadline_alert_text = f"ต้องปฏิบัติแล้วเสร็จภายใน {ddmmyyyy} (อยู่ระหว่างขยายเวลา)"
        elif days_diff <= 90:
            deadline_alert_level = "DUE_SOON"
            deadline_alert_text = f"ต้องปฏิบัติแล้วเสร็จภายใน {ddmmyyyy} (ใกล้ครบกำหนด)"

    return {
        "contract_start_date": contract_start_dt.isoformat() if contract_start_dt else None,
        "contract_end_date": contract_end_dt.isoformat() if contract_end_dt else None,
        "contract_start_date_th": format_ddmmyyyy_be(contract_start_dt),
        "contract_end_date_th": format_ddmmyyyy_be(contract_end_dt),
        "contract_dates_source": contract_dates_source,
        "has_extension": has_extension,
        "extended_end_date": extended_end_dt.isoformat() if extended_end_dt else None,
        "extended_end_date_th": format_ddmmyyyy_be(extended_end_dt),
        "extension_note": extension_note,
        "extensions": extensions_list,
        "effective_deadline": effective_deadline_dt.isoformat() if effective_deadline_dt else None,
        "effective_deadline_th": format_ddmmyyyy_be(effective_deadline_dt),
        "is_overdue": is_overdue,
        "overdue_days": overdue_days,
        "deadline_alert_level": deadline_alert_level,
        "deadline_alert_text": deadline_alert_text,
    }


def enrich_project_record(row, include_raw=False):
    item = dict(row)
    raw_data = item.get("source_raw_data") if isinstance(item.get("source_raw_data"), dict) else {}
    db_extensions = item.get("db_extensions") or []
    program_key = classify_project_program(
        item.get("project_code"),
        item.get("funding_source_name"),
        item.get("funding_source_type"),
        item.get("project_type"),
        item.get("source_sheet"),
    )
    prog_meta = GRANT_PROGRAM_MAP.get(program_key, GRANT_PROGRAM_MAP["OTHER_INTERNAL"])
    agency_meta = resolve_agency_metadata(item.get("funding_source_name"), program_key)

    # Extract key human-important fields from raw Excel provenance
    researchers = item.get("researchers") or []
    dept_from_researcher = next((r.get("department_name") for r in researchers if r.get("department_name")), None)
    raw_dept = _first_raw_value(raw_data, ["ภาควิชา", "สังกัดหน่วยงานย่อยของนักวิจัย (ตอนเสนอขอ)", "ส่วนงาน", "คณะ/วิทยาลัย"])
    department_name = normalize_department(dept_from_researcher) or normalize_department(raw_dept) or dept_from_researcher or raw_dept
    research_category = _first_raw_value(raw_data, ["ประเภทงานวิจัย", "ประเภททุน", "ภาครัฐ/เอกชน"])
    closed_date = _first_raw_value(raw_data, ["วันที่ปิดทุน"])
    coordinating_agency = _first_raw_value(raw_data, ["หน่วยงานที่ผ่านเรื่อง"])
    utilization = _first_raw_value(raw_data, ["นำไปใช้ประโยชน์"])
    remarks = _first_raw_value(raw_data, ["หมายเหตุ", "การดำเนินการ", "ทำสัญญา"])
    advisor_name = _first_raw_value(raw_data, ["ชื่ออาจารย์ที่ปรึกษา", "ชื่ออาจารย์ที่ปรึกษา (ภาษาไทย)"])
    fellow_name = _first_raw_value(raw_data, ["ชื่อนักศึกษาผู้รับทุน", "ชื่อนักวิจัยผู้รับทุน"])
    nationality = _first_raw_value(raw_data, ["Nationality"])
    installments = _extract_installments(raw_data)

    pub_parts = []
    for k in ("ตีพิมพ์", "ตีพิมพ์ ในวารสาร", "นำผลงานไปเสนอ", "ฐานข้อมูล", "จำนวนบทความ"):
        v = _first_raw_value(raw_data, [k])
        if v and v not in pub_parts:
            pub_parts.append(f"{k}: {v}" if k == "จำนวนบทความ" else v)
    publication_output = " • ".join(pub_parts) if pub_parts else None

    status_group = normalize_project_status_group(item.get("status"), raw_data, db_extensions)
    # Don't show extension approval memo in วันที่ปิดทุน as a "closed_date" if project is not closed
    if status_group != "CLOSED":
        closed_date = None

    deadline_info = compute_project_deadline_info(item, raw_data, status_group, db_extensions)

    if item.get("budget") is not None:
        item["budget"] = str(item["budget"])
    for date_col in ("start_date", "end_date", "created_at", "updated_at"):
        if item.get(date_col) is not None and hasattr(item[date_col], "isoformat"):
            item[date_col] = item[date_col].isoformat()

    item.pop("db_extensions", None)
    item.update({
        "program_group": program_key,
        "program_label": prog_meta["short_label"],
        "program_name_th": prog_meta["name_th"],
        "program_summary": prog_meta["what_it_does"],
        "program_url": prog_meta["official_url"],
        "program_portal_url": prog_meta["portal_url"],
        "agency_url": agency_meta["official_url"],
        "agency_description": agency_meta["description"],
        "department_name": department_name,
        "research_category": research_category,
        "closed_date": closed_date,
        "coordinating_agency": coordinating_agency,
        "publication_output": publication_output,
        "utilization": utilization,
        "installments": installments,
        "advisor_name": advisor_name,
        "fellow_name": fellow_name,
        "nationality": nationality,
        "remarks": remarks,
        "status_group": status_group,
        **deadline_info,
    })
    if not include_raw:
        item.pop("source_raw_data", None)
    return item


@app.route("/api/funding-sources", methods=["GET"])
def get_funding_sources_catalog():
    """Return canonical grant programs & funding agencies with live project/budget totals and official links."""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        p.id,
                        p.project_code,
                        p.project_type,
                        p.fiscal_year,
                        p.budget,
                        p.status,
                        fs.id AS funding_source_id,
                        fs.name AS funding_source_name,
                        fs.source_type AS funding_source_type,
                        ir.sheet_name AS source_sheet,
                        ir.raw_data AS source_raw_data,
                        COALESCE(
                            (
                                SELECT json_agg(
                                    json_build_object(
                                        'id', pe.id,
                                        'approved_end_date', pe.approved_end_date,
                                        'requested_end_date', pe.requested_end_date,
                                        'reason', pe.reason,
                                        'status', pe.status
                                    ) ORDER BY pe.created_at ASC
                                )
                                FROM project_extensions pe
                                WHERE pe.project_id = p.id
                            ),
                            '[]'::json
                        ) AS db_extensions
                    FROM research_projects p
                    LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
                    LEFT JOIN import_rows ir ON p.source_row_id = ir.id
                    """
                )
                rows = cur.fetchall()

        program_stats = {
            item["key"]: {
                **item,
                "project_count": 0,
                "total_budget": 0.0,
                "closed_count": 0,
                "ongoing_count": 0,
                "extended_count": 0,
                "year_min": None,
                "year_max": None,
            }
            for item in GRANT_PROGRAM_CATALOG
        }
        agency_stats = {}
        available_years_be = set()

        for row in rows:
            prog_key = classify_project_program(
                row.get("project_code"),
                row.get("funding_source_name"),
                row.get("funding_source_type"),
                row.get("project_type"),
                row.get("source_sheet"),
            )
            st_group = normalize_project_status_group(
                row.get("status"), row.get("source_raw_data"), row.get("db_extensions")
            )
            budget_val = float(row["budget"]) if row.get("budget") is not None else 0.0
            fy = row.get("fiscal_year")
            fy_be = (fy + 543) if (fy and fy < 2500) else fy
            if fy_be:
                available_years_be.add(fy_be)

            ps = program_stats[prog_key]
            ps["project_count"] += 1
            ps["total_budget"] += budget_val
            if st_group == "CLOSED":
                ps["closed_count"] += 1
            elif st_group == "EXTENDED":
                ps["extended_count"] += 1
            else:
                ps["ongoing_count"] += 1
            if fy_be:
                ps["year_min"] = fy_be if ps["year_min"] is None else min(ps["year_min"], fy_be)
                ps["year_max"] = fy_be if ps["year_max"] is None else max(ps["year_max"], fy_be)

            fs_id = row.get("funding_source_id")
            fs_name = row.get("funding_source_name")
            if fs_id and fs_name:
                if fs_id not in agency_stats:
                    agency_meta = resolve_agency_metadata(fs_name, prog_key)
                    agency_stats[fs_id] = {
                        "id": fs_id,
                        "name": fs_name,
                        "source_type": row.get("funding_source_type") or "INTERNAL",
                        "program_group": prog_key,
                        "project_count": 0,
                        "total_budget": 0.0,
                        "official_url": agency_meta["official_url"],
                        "description": agency_meta["description"],
                    }
                agency_stats[fs_id]["project_count"] += 1
                agency_stats[fs_id]["total_budget"] += budget_val

        programs_out = [
            {**ps, "total_budget": round(ps["total_budget"], 2)}
            for ps in program_stats.values()
            if ps["project_count"] > 0
        ]
        agencies_out = sorted(
            [{**a, "total_budget": round(a["total_budget"], 2)} for a in agency_stats.values()],
            key=lambda x: (-x["project_count"], -x["total_budget"]),
        )
        return jsonify({
            "programs": programs_out,
            "agencies": agencies_out,
            "available_years": sorted(available_years_be, reverse=True),
        })
    except Exception as e:
        logger.error(f"Error fetching funding sources catalog: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/projects", methods=["GET"])
def get_projects():
    """Get research projects with accurate filtering, researcher search, pagination, extension & overdue alerts."""
    try:
        q = request.args.get("q", "").strip()
        year = request.args.get("year", "").strip()
        status = request.args.get("status", "").strip()
        status_group = request.args.get("status_group", "").strip().upper()
        source_type = request.args.get("source_type", "").strip()
        program_group = request.args.get("program_group", "").strip().upper()
        funding_source_id = request.args.get("funding_source_id", "").strip()
        limit = min(int(request.args.get("limit", 20)), 200)
        offset = max(int(request.args.get("offset", 0)), 0)

        where_clauses = ["1=1"]
        params = []

        if q:
            where_clauses.append(
                """(
                    p.title_th ILIKE %s
                    OR p.title_en ILIKE %s
                    OR p.project_code ILIKE %s
                    OR fs.name ILIKE %s
                    OR EXISTS (
                        SELECT 1 FROM project_researchers pr_q
                        JOIN researchers r_q ON pr_q.researcher_id = r_q.id
                        LEFT JOIN departments d_q ON r_q.department_id = d_q.id
                        WHERE pr_q.project_id = p.id
                        AND (
                            r_q.full_name_th ILIKE %s
                            OR r_q.full_name_en ILIKE %s
                            OR d_q.name ILIKE %s
                        )
                    )
                    OR COALESCE(ir.raw_data::text, '') ILIKE %s
                )"""
            )
            wildcard = f"%{q}%"
            params.extend([wildcard] * 8)

        if year:
            try:
                y_int = int(year)
                y_ad = y_int - 543 if y_int > 2500 else y_int
                where_clauses.append("p.fiscal_year = %s")
                params.append(y_ad)
            except ValueError:
                pass

        if status:
            where_clauses.append("p.status ILIKE %s")
            params.append(f"%{status}%")

        if source_type and source_type.upper() != "ALL":
            where_clauses.append("fs.source_type ILIKE %s")
            params.append(f"%{source_type}%")

        if funding_source_id and funding_source_id.isdigit():
            where_clauses.append("p.funding_source_id = %s")
            params.append(int(funding_source_id))

        where_sql = " AND ".join(where_clauses)

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                data_query = f"""
                    SELECT
                        p.id,
                        p.project_code,
                        p.title_th,
                        p.title_en,
                        p.project_type,
                        p.fiscal_year,
                        p.start_date,
                        p.end_date,
                        p.budget,
                        p.status,
                        fs.id AS funding_source_id,
                        fs.name AS funding_source_name,
                        fs.source_type AS funding_source_type,
                        ir.sheet_name AS source_sheet,
                        ir.raw_data AS source_raw_data,
                        COALESCE(
                            (
                                SELECT json_agg(
                                    json_build_object(
                                        'researcher_id', r.id,
                                        'prefix_title', r.prefix_title,
                                        'full_name_th', r.full_name_th,
                                        'full_name_en', r.full_name_en,
                                        'academic_position', r.academic_position,
                                        'department_name', d.name,
                                        'role', pr.role
                                    )
                                )
                                FROM project_researchers pr
                                JOIN researchers r ON pr.researcher_id = r.id
                                LEFT JOIN departments d ON r.department_id = d.id
                                WHERE pr.project_id = p.id
                            ),
                            '[]'::json
                        ) AS researchers,
                        COALESCE(
                            (
                                SELECT json_agg(
                                    json_build_object(
                                        'id', pe.id,
                                        'previous_end_date', pe.previous_end_date,
                                        'requested_end_date', pe.requested_end_date,
                                        'approved_end_date', pe.approved_end_date,
                                        'reason', pe.reason,
                                        'status', pe.status,
                                        'created_at', pe.created_at
                                    ) ORDER BY pe.created_at ASC
                                )
                                FROM project_extensions pe
                                WHERE pe.project_id = p.id
                            ),
                            '[]'::json
                        ) AS db_extensions
                    FROM research_projects p
                    LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
                    LEFT JOIN import_rows ir ON p.source_row_id = ir.id
                    WHERE {where_sql}
                    ORDER BY p.fiscal_year DESC NULLS LAST, p.id DESC;
                """
                cur.execute(data_query, params)
                all_enriched = [enrich_project_record(row, include_raw=False) for row in cur.fetchall()]

        if program_group and program_group != "ALL":
            all_enriched = [item for item in all_enriched if item["program_group"] == program_group]

        if status_group and status_group != "ALL":
            if status_group == "OVERDUE":
                all_enriched = [item for item in all_enriched if item["is_overdue"]]
            elif status_group == "EXTENDED":
                all_enriched = [item for item in all_enriched if item["has_extension"]]
            else:
                all_enriched = [item for item in all_enriched if item["status_group"] == status_group]

        total = len(all_enriched)
        total_budget = round(sum(float(item["budget"]) for item in all_enriched if item.get("budget")), 2)
        closed_count = sum(1 for item in all_enriched if item["status_group"] == "CLOSED")
        extended_count = sum(1 for item in all_enriched if item["has_extension"] and item["status_group"] != "CLOSED")
        overdue_count = sum(1 for item in all_enriched if item["is_overdue"])
        ongoing_count = total - closed_count - extended_count

        page_records = all_enriched[offset : offset + limit]

        return jsonify({
            "data": page_records,
            "total": total,
            "limit": limit,
            "offset": offset,
            "summary": {
                "total_projects": total,
                "total_budget": total_budget,
                "closed_count": closed_count,
                "ongoing_count": ongoing_count,
                "extended_count": extended_count,
                "overdue_count": overdue_count,
            },
        })
    except Exception as e:
        logger.error(f"Error fetching projects: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


def _fetch_single_project_detail(cur, project_id):
    query = """
        SELECT
            p.id,
            p.project_code,
            p.title_th,
            p.title_en,
            p.project_type,
            p.fiscal_year,
            p.start_date,
            p.end_date,
            p.budget,
            p.status,
            p.created_at,
            p.updated_at,
            fs.id AS funding_source_id,
            fs.name AS funding_source_name,
            fs.source_type AS funding_source_type,
            ir.sheet_name AS source_sheet,
            ir.source_row AS source_row_number,
            ir.raw_data AS source_raw_data,
            ib.source_file AS source_file,
            COALESCE(
                (
                    SELECT json_agg(
                        json_build_object(
                            'researcher_id', r.id,
                            'prefix_title', r.prefix_title,
                            'full_name_th', r.full_name_th,
                            'full_name_en', r.full_name_en,
                            'academic_position', r.academic_position,
                            'department_name', d.name,
                            'role', pr.role
                        )
                    )
                    FROM project_researchers pr
                    JOIN researchers r ON pr.researcher_id = r.id
                    LEFT JOIN departments d ON r.department_id = d.id
                    WHERE pr.project_id = p.id
                ),
                '[]'::json
            ) AS researchers,
            COALESCE(
                (
                    SELECT json_agg(
                        json_build_object(
                            'id', pe.id,
                            'previous_end_date', pe.previous_end_date,
                            'requested_end_date', pe.requested_end_date,
                            'approved_end_date', pe.approved_end_date,
                            'reason', pe.reason,
                            'status', pe.status,
                            'created_at', pe.created_at
                        ) ORDER BY pe.created_at ASC
                    )
                    FROM project_extensions pe
                    WHERE pe.project_id = p.id
                ),
                '[]'::json
            ) AS db_extensions
        FROM research_projects p
        LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
        LEFT JOIN import_rows ir ON p.source_row_id = ir.id
        LEFT JOIN import_batches ib ON ir.batch_id = ib.id
        WHERE p.id = %s;
    """
    cur.execute(query, (project_id,))
    record = cur.fetchone()
    if not record:
        return None
    result = enrich_project_record(record, include_raw=True)
    prog = GRANT_PROGRAM_MAP.get(result["program_group"], GRANT_PROGRAM_MAP["OTHER_INTERNAL"])
    result["program_who_is_eligible"] = prog["who_is_eligible"]
    result["program_activities"] = prog["activities"]
    result["program_official_label"] = prog["official_label"]
    result["program_portal_label"] = prog["portal_label"]
    return result


@app.route("/api/projects/<int:project_id>", methods=["GET"])
def get_project_by_id(project_id):
    """Get full details for a single research project, including extension timeline and raw Excel provenance."""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                result = _fetch_single_project_detail(cur, project_id)
                if not result:
                    return jsonify({"error": "Project not found"}), 404
                return jsonify(result)
    except Exception as e:
        logger.error(f"Error fetching project {project_id}: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/projects/<int:project_id>/extensions", methods=["POST"])
def create_project_extension(project_id):
    """Record a grant / project deadline extension and return updated project details."""
    try:
        payload = request.get_json(silent=True) or {}
        requested_end_str = (payload.get("requested_end_date") or "").strip()
        reason = (payload.get("reason") or "").strip() or "ขอขยายระยะเวลาดำเนินโครงการตามความจำเป็น"
        ext_status = (payload.get("status") or "อนุมัติขยายเวลา").strip()

        if not requested_end_str:
            return jsonify({"success": False, "error": "กรุณาระบุวันที่สิ้นสุดใหม่ที่ขอขยายเวลา"}), 400

        try:
            requested_dt = datetime.date.fromisoformat(requested_end_str[:10])
        except ValueError:
            return jsonify({"success": False, "error": "รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)"}), 400

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                existing = _fetch_single_project_detail(cur, project_id)
                if not existing:
                    return jsonify({"success": False, "error": "ไม่พบโครงการวิจัยที่ระบุ"}), 404

                prev_str = existing.get("effective_deadline")
                prev_dt = datetime.date.fromisoformat(prev_str[:10]) if prev_str else None
                approved_dt = requested_dt if "อนุมัติ" in ext_status else requested_dt

                cur.execute(
                    """
                    INSERT INTO project_extensions (
                        project_id, previous_end_date, requested_end_date, approved_end_date, reason, status
                    ) VALUES (%s, %s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (project_id, prev_dt, requested_dt, approved_dt, reason, ext_status),
                )
                ddmmyyyy = format_ddmmyyyy_be(approved_dt)
                cur.execute(
                    """
                    UPDATE research_projects
                    SET status = %s, updated_at = NOW()
                    WHERE id = %s;
                    """,
                    (f"ขอขยายเวลาถึง {ddmmyyyy}", project_id),
                )
                conn.commit()
                updated = _fetch_single_project_detail(cur, project_id)
                realtime_broker.publish(
                    entity="projects",
                    action="extended",
                    record_id=project_id,
                    summary=f"บันทึกการขอขยายเวลาโครงการถึง {ddmmyyyy}",
                )
                return jsonify({"success": True, "project": updated}), 201
    except Exception as e:
        logger.error(f"Error creating project extension for {project_id}: {e}", exc_info=True)
        return jsonify({"success": False, "error": str(e)}), 500


# ============================================================================
# DYNAMIC KPI TARGETS & PLAN REPORTS (3 ตัวชี้วัดตามแผนงานคณะ)
# ============================================================================

KPI_INDUSTRY_FILTER_SQL = """
    (fs.source_type = 'EXTERNAL' OR p.project_type = 'external_grant')
    AND (
        p.title_th ILIKE '%%อุตสาหกรรม%%'
        OR p.title_th ILIKE '%%บริษัท%%'
        OR fs.name ILIKE '%%บริษัท%%'
        OR fs.name ILIKE '%%จำกัด%%'
        OR fs.name ILIKE '%%อุตสาหกรรม%%'
    )
"""

KPI_INTERNAL_AUTHOR_SQL = """
    COALESCE(
        (
            SELECT CONCAT_WS(
                ' ',
                NULLIF(TRIM(COALESCE(NULLIF(r.prefix_title, ''), r.academic_position, '')), ''),
                NULLIF(TRIM(COALESCE(NULLIF(r.full_name_th, ''), r.full_name_en)), '')
            )
            FROM publication_authors pa
            JOIN researchers r ON pa.researcher_id = r.id
            WHERE pa.publication_id = p.id AND r.is_internal = TRUE
            ORDER BY pa.author_order ASC, pa.id ASC
            LIMIT 1
        ),
        (
            SELECT CONCAT_WS(
                ' ',
                NULLIF(TRIM(COALESCE(NULLIF(r.prefix_title, ''), r.academic_position, '')), ''),
                NULLIF(TRIM(COALESCE(NULLIF(r.full_name_th, ''), r.full_name_en)), '')
            )
            FROM publication_authors pa
            JOIN researchers r ON pa.researcher_id = r.id
            WHERE pa.publication_id = p.id
            ORDER BY pa.author_order ASC, pa.id ASC
            LIMIT 1
        ),
        'ไม่ระบุชื่อผู้วิจัย'
    )
"""

KPI_PROJECT_LEAD_SQL = """
    COALESCE(
        (
            SELECT CONCAT_WS(
                ' ',
                NULLIF(TRIM(COALESCE(NULLIF(r.prefix_title, ''), r.academic_position, '')), ''),
                NULLIF(TRIM(COALESCE(NULLIF(r.full_name_th, ''), r.full_name_en)), '')
            )
            FROM project_researchers pr
            JOIN researchers r ON pr.researcher_id = r.id
            WHERE pr.project_id = p.id
            ORDER BY CASE WHEN pr.role ILIKE '%%หัวหน้า%%' OR pr.role ILIKE '%%lead%%' THEN 0 ELSE 1 END, r.id ASC
            LIMIT 1
        ),
        'หัวหน้าโครงการวิจัย คณะวิทยาศาสตร์ประยุกต์'
    )
"""


def _parse_kpi_year(year_param):
    """Parse fiscal year parameter (e.g. '2569', '2026', 'ALL') into (is_all, be_year, ce_year)."""
    raw = (year_param or "2569").strip()
    is_all = raw.upper() == "ALL" or raw == "0"
    if is_all:
        return True, 0, None
    try:
        y_val = int(raw)
        if y_val > 2500:
            return False, y_val, y_val - 543
        return False, y_val + 543, y_val
    except ValueError:
        return False, 2569, 2026


@app.route("/api/kpi/stats", methods=["GET"])
def get_kpi_stats():
    """
    Get dynamic KPI stats and targets for a specific fiscal year (or all).
    Handles:
      - Fiscal Year selector (e.g. 2569, 2568, 2567... or ALL)
      - Customizable KPI Targets per year (stored in kpi_targets table)
      - Scopus breakdown: Publication (Article) vs Proceeding (Conference/Book Chapter)
      - International collaboration count
      - Industry collaboration count
    """
    try:
        year_param = request.args.get("year", "2569").strip()
        is_all, be_year, ce_year = _parse_kpi_year(year_param)

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                # 1. Fetch configured target for this year from kpi_targets
                cur.execute("SELECT * FROM kpi_targets WHERE fiscal_year = %s;", (be_year,))
                target_row = cur.fetchone()
                if not target_row:
                    cur.execute("""
                        INSERT INTO kpi_targets (fiscal_year, scopus_target, international_target, industry_target)
                        VALUES (%s, 290, 80, 4)
                        ON CONFLICT (fiscal_year) DO NOTHING;
                    """, (be_year,))
                    conn.commit()
                    target_row = {"scopus_target": 290, "international_target": 80, "industry_target": 4}

                scopus_target = target_row["scopus_target"]
                international_target = target_row["international_target"]
                industry_target = target_row["industry_target"]

                # 2. Query Scopus publications and breakdown (Requirement 2)
                year_filter_pub = ""
                params_pub = []
                if ce_year is not None:
                    year_filter_pub = "WHERE EXTRACT(YEAR FROM p.published_date) = %s"
                    params_pub = [ce_year]

                query_pub = f"""
                    SELECT 
                        COUNT(*) as total,
                        COUNT(CASE WHEN p.publication_type ILIKE '%%proceeding%%' OR p.publication_type ILIKE '%%conference%%' OR p.publication_type ILIKE '%%chapter%%' THEN 1 END) as proceeding_count,
                        COUNT(CASE WHEN p.publication_type NOT ILIKE '%%proceeding%%' AND p.publication_type NOT ILIKE '%%conference%%' AND p.publication_type NOT ILIKE '%%chapter%%' THEN 1 END) as article_count
                    FROM publications p
                    {year_filter_pub};
                """
                cur.execute(query_pub, params_pub)
                pub_res = cur.fetchone()
                scopus_current = pub_res["total"]
                article_count = pub_res["article_count"]
                proceeding_count = pub_res["proceeding_count"]

                # 3. Query International Collaboration count
                query_inter = f"""
                    SELECT COUNT(DISTINCT p.id) as count
                    FROM publications p
                    JOIN publication_authors pa ON p.id = pa.publication_id
                    JOIN researchers r ON pa.researcher_id = r.id
                    WHERE r.is_internal = FALSE
                    {'AND EXTRACT(YEAR FROM p.published_date) = %s' if ce_year is not None else ''};
                """
                cur.execute(query_inter, params_pub)
                inter_current = cur.fetchone()["count"]

                # 4. Industry Collaboration count
                query_industry = f"""
                    SELECT COUNT(DISTINCT p.id) as count
                    FROM research_projects p
                    LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
                    WHERE {KPI_INDUSTRY_FILTER_SQL}
                    {'AND p.fiscal_year = %s' if ce_year is not None else ''};
                """
                cur.execute(query_industry, params_pub)
                ind_count = cur.fetchone()["count"]
                industry_current = ind_count

                # Available fiscal years
                cur.execute("""
                    SELECT DISTINCT EXTRACT(YEAR FROM published_date)::int as y
                    FROM publications
                    WHERE published_date IS NOT NULL
                    ORDER BY y DESC;
                """)
                ce_years = [r["y"] for r in cur.fetchall()]
                available_years = [y + 543 for y in ce_years]
                if 2569 not in available_years:
                    available_years.insert(0, 2569)

                return jsonify({
                    "fiscal_year": "ALL" if is_all else be_year,
                    "is_all": is_all,
                    "targets": {
                        "scopus": scopus_target,
                        "international": international_target,
                        "industry": industry_target
                    },
                    "scopus": {
                        "current": scopus_current,
                        "target": scopus_target,
                        "percent": round((scopus_current / max(1, scopus_target)) * 100),
                        "article_count": article_count,
                        "proceeding_count": proceeding_count
                    },
                    "international": {
                        "current": inter_current,
                        "target": international_target,
                        "percent": round((inter_current / max(1, international_target)) * 100)
                    },
                    "industry": {
                        "current": industry_current,
                        "target": industry_target,
                        "percent": round((industry_current / max(1, industry_target)) * 100)
                    },
                    "available_years": available_years
                })
    except Exception as e:
        logger.error(f"Error in get_kpi_stats: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/kpi/targets", methods=["POST"])
def update_kpi_targets():
    """Update customizable KPI targets for a specific fiscal year"""
    try:
        data = request.get_json() or {}
        year_val = data.get("fiscal_year", 2569)
        be_year = int(year_val) if str(year_val).upper() != "ALL" else 0
        scopus_target = int(data.get("scopus_target", 290))
        international_target = int(data.get("international_target", 80))
        industry_target = int(data.get("industry_target", 4))
        notes = data.get("notes", "")

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO kpi_targets (fiscal_year, scopus_target, international_target, industry_target, notes, updated_at)
                    VALUES (%s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (fiscal_year) DO UPDATE SET
                        scopus_target = EXCLUDED.scopus_target,
                        international_target = EXCLUDED.international_target,
                        industry_target = EXCLUDED.industry_target,
                        notes = EXCLUDED.notes,
                        updated_at = NOW();
                """, (be_year, scopus_target, international_target, industry_target, notes))
                conn.commit()

        realtime_broker.publish(
            entity="kpi",
            action="updated",
            summary=f"อัปเดตค่าเป้าหมายตัวชี้วัด KPI ปีงบประมาณ {be_year}",
            meta={"fiscal_year": be_year},
        )

        return jsonify({"success": True, "message": f"Updated KPI targets for {be_year}"})
    except Exception as e:
        logger.error(f"Error updating KPI targets: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/kpi/report", methods=["GET"])
def get_kpi_report():
    """
    Fetch granular report data matching exact Plan Dept Requirements (3.1, 3.2, 3.3).
    Uses unified JSON keys matching frontend KpiReportRow:
      id, owner_name, title, journal_name, issue_number, volume, page_range,
      pub_type, inter_authors, inter_affiliation, publisher, industry_org, year
    """
    try:
        report_type = request.args.get("type", "scopus").lower()
        year_param = request.args.get("year", "2569").strip()
        q = request.args.get("q", "").strip()
        limit = min(int(request.args.get("limit", 50)), 200)
        offset = int(request.args.get("offset", 0))

        is_all, _be_year, ce_year = _parse_kpi_year(year_param)

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                if report_type == "scopus":
                    # Requirement 3.1: Scopus Publications
                    where_clauses = ["1=1"]
                    params = []
                    if ce_year is not None:
                        where_clauses.append("EXTRACT(YEAR FROM p.published_date) = %s")
                        params.append(ce_year)
                    if q:
                        where_clauses.append(
                            """(
                                p.title_th ILIKE %s
                                OR p.title_en ILIKE %s
                                OR j.journal_name ILIKE %s
                                OR EXISTS (
                                    SELECT 1 FROM publication_authors pa_q
                                    JOIN researchers r_q ON pa_q.researcher_id = r_q.id
                                    WHERE pa_q.publication_id = p.id
                                      AND (r_q.full_name_th ILIKE %s OR r_q.full_name_en ILIKE %s)
                                )
                            )"""
                        )
                        w = f"%{q}%"
                        params.extend([w, w, w, w, w])

                    where_sql = " AND ".join(where_clauses)

                    count_q = f"SELECT COUNT(*) as total FROM publications p LEFT JOIN journals j ON p.journal_id = j.id WHERE {where_sql};"
                    cur.execute(count_q, params)
                    total = cur.fetchone()["total"]

                    data_q = f"""
                        SELECT 
                            p.id,
                            {KPI_INTERNAL_AUTHOR_SQL} as owner_name,
                            COALESCE(NULLIF(TRIM(p.title_th), ''), NULLIF(TRIM(p.title_en), ''), '-') as title,
                            COALESCE(NULLIF(TRIM(j.journal_name), ''), 'Conference/Proceedings') as journal_name,
                            COALESCE(NULLIF(TRIM(p.issue_number), ''), '-') as issue_number,
                            COALESCE(NULLIF(TRIM(p.volume), ''), '-') as volume,
                            COALESCE(NULLIF(TRIM(p.page_range), ''), '-') as page_range,
                            CASE 
                                WHEN p.publication_type ILIKE '%%proceeding%%' OR p.publication_type ILIKE '%%conference%%' OR p.publication_type ILIKE '%%chapter%%'
                                THEN 'บทความประชุมวิชาการ (Proceeding)'
                                ELSE 'บทความวารสาร (Publication)'
                            END as pub_type,
                            EXTRACT(YEAR FROM p.published_date)::int as year
                        FROM publications p
                        LEFT JOIN journals j ON p.journal_id = j.id
                        WHERE {where_sql}
                        ORDER BY p.published_date DESC NULLS LAST, p.id DESC
                        LIMIT %s OFFSET %s;
                    """
                    cur.execute(data_q, params + [limit, offset])
                    records = [dict(r) for r in cur.fetchall()]

                elif report_type == "international":
                    # Requirement 3.2: International Collaboration
                    where_clauses = ["r_ext.is_internal = FALSE"]
                    params = []
                    if ce_year is not None:
                        where_clauses.append("EXTRACT(YEAR FROM p.published_date) = %s")
                        params.append(ce_year)
                    if q:
                        where_clauses.append(
                            """(
                                p.title_th ILIKE %s
                                OR p.title_en ILIKE %s
                                OR j.journal_name ILIKE %s
                                OR r_ext.full_name_en ILIKE %s
                                OR r_ext.full_name_th ILIKE %s
                                OR EXISTS (
                                    SELECT 1 FROM publication_authors pa_q
                                    JOIN researchers r_q ON pa_q.researcher_id = r_q.id
                                    WHERE pa_q.publication_id = p.id
                                      AND (r_q.full_name_th ILIKE %s OR r_q.full_name_en ILIKE %s)
                                )
                            )"""
                        )
                        w = f"%{q}%"
                        params.extend([w, w, w, w, w, w, w])

                    where_sql = " AND ".join(where_clauses)

                    count_q = f"""
                        SELECT COUNT(DISTINCT p.id) as total
                        FROM publications p
                        JOIN publication_authors pa_ext ON p.id = pa_ext.publication_id
                        JOIN researchers r_ext ON pa_ext.researcher_id = r_ext.id
                        LEFT JOIN journals j ON p.journal_id = j.id
                        WHERE {where_sql};
                    """
                    cur.execute(count_q, params)
                    total = cur.fetchone()["total"]

                    data_q = f"""
                        SELECT 
                            p.id,
                            COALESCE(NULLIF(TRIM(p.title_th), ''), NULLIF(TRIM(p.title_en), ''), '-') as title,
                            COALESCE(NULLIF(TRIM(j.journal_name), ''), 'International Source') as journal_name,
                            {KPI_INTERNAL_AUTHOR_SQL} as owner_name,
                            COALESCE(
                                NULLIF(string_agg(DISTINCT COALESCE(NULLIF(TRIM(r_ext.full_name_en), ''), NULLIF(TRIM(r_ext.full_name_th), '')), '; '), ''),
                                'International Co-author'
                            ) as inter_authors,
                            'สถาบัน/มหาวิทยาลัยในต่างประเทศ (International Affiliate)' as inter_affiliation,
                            'ต่างประเทศ (International)' as publisher,
                            EXTRACT(YEAR FROM p.published_date)::int as year
                        FROM publications p
                        JOIN publication_authors pa_ext ON p.id = pa_ext.publication_id
                        JOIN researchers r_ext ON pa_ext.researcher_id = r_ext.id
                        LEFT JOIN journals j ON p.journal_id = j.id
                        WHERE {where_sql}
                        GROUP BY p.id, j.journal_name
                        ORDER BY p.published_date DESC NULLS LAST, p.id DESC
                        LIMIT %s OFFSET %s;
                    """
                    cur.execute(data_q, params + [limit, offset])
                    records = [dict(r) for r in cur.fetchall()]

                else:
                    # Requirement 3.3: Industry Collaboration (same criteria as /api/kpi/stats)
                    where_clauses = [KPI_INDUSTRY_FILTER_SQL]
                    params = []
                    if ce_year is not None:
                        where_clauses.append("p.fiscal_year = %s")
                        params.append(ce_year)
                    if q:
                        where_clauses.append(
                            """(
                                p.title_th ILIKE %s
                                OR p.title_en ILIKE %s
                                OR p.project_code ILIKE %s
                                OR fs.name ILIKE %s
                                OR EXISTS (
                                    SELECT 1 FROM project_researchers pr_q
                                    JOIN researchers r_q ON pr_q.researcher_id = r_q.id
                                    WHERE pr_q.project_id = p.id
                                      AND (r_q.full_name_th ILIKE %s OR r_q.full_name_en ILIKE %s)
                                )
                            )"""
                        )
                        w = f"%{q}%"
                        params.extend([w, w, w, w, w, w])

                    where_sql = " AND ".join(where_clauses)

                    count_q = f"""
                        SELECT COUNT(DISTINCT p.id) as total
                        FROM research_projects p
                        LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
                        WHERE {where_sql};
                    """
                    cur.execute(count_q, params)
                    total = cur.fetchone()["total"]

                    data_q = f"""
                        SELECT 
                            p.id,
                            {KPI_PROJECT_LEAD_SQL} as owner_name,
                            COALESCE(NULLIF(TRIM(p.title_th), ''), NULLIF(TRIM(p.title_en), ''), '-') as title,
                            COALESCE(NULLIF(TRIM(p.project_code), ''), 'โครงการวิจัยและบริการวิชาการ') as journal_name,
                            COALESCE(NULLIF(TRIM(fs.name), ''), 'ภาคอุตสาหกรรม/บริษัทเอกชน') as industry_org,
                            p.fiscal_year as year
                        FROM research_projects p
                        LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
                        WHERE {where_sql}
                        ORDER BY p.fiscal_year DESC NULLS LAST, p.id DESC
                        LIMIT %s OFFSET %s;
                    """
                    cur.execute(data_q, params + [limit, offset])
                    records = [dict(r) for r in cur.fetchall()]

                return jsonify({
                    "data": records,
                    "total": total,
                    "limit": limit,
                    "offset": offset,
                    "report_type": report_type,
                    "year": year_param
                })
    except Exception as e:
        logger.error(f"Error fetching KPI report: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/kpi/export", methods=["GET"])
def export_kpi_excel():
    """Export standard Excel sheet for Plan Department submission (.xlsx) filtered by selected year"""
    try:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment
        from io import BytesIO

        report_type = request.args.get("type", "scopus").lower()
        year_param = request.args.get("year", "2569").strip()
        is_all, _be_year, ce_year = _parse_kpi_year(year_param)

        wb = openpyxl.Workbook()
        ws = wb.active

        header_fill = PatternFill(start_color="EA580C", end_color="EA580C", fill_type="solid")
        header_font = Font(name="Prompt", size=11, bold=True, color="FFFFFF")
        center_align = Alignment(horizontal="center", vertical="center", wrap_text=True)

        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                if report_type == "scopus":
                    ws.title = f"3.1_Scopus_{year_param}"[:31]
                    headers = [
                        "ลำดับ",
                        "ชื่อเจ้าของบทความ (ชื่อนามสกุล+ตำแหน่งวิชาการ)",
                        "ชื่อบทความ (Article Title)",
                        "ชื่อวารสาร/งานประชุม (Journal/Conference)",
                        "ฉบับที่ (Number)",
                        "ปีที่ (Volume)",
                        "หน้าที่ตีพิมพ์ (Pages)",
                        "ประเภท (Publication/Proceeding)"
                    ]
                    ws.append(headers)

                    where_sql = "WHERE EXTRACT(YEAR FROM p.published_date) = %s" if ce_year is not None else ""
                    params = [ce_year] if ce_year is not None else []
                    cur.execute(f"""
                        SELECT 
                            {KPI_INTERNAL_AUTHOR_SQL} as owner_name,
                            COALESCE(NULLIF(TRIM(p.title_th), ''), NULLIF(TRIM(p.title_en), ''), '-') as title,
                            COALESCE(NULLIF(TRIM(j.journal_name), ''), 'Conference/Proceedings') as journal_name,
                            COALESCE(NULLIF(TRIM(p.issue_number), ''), '-') as issue_number,
                            COALESCE(NULLIF(TRIM(p.volume), ''), '-') as volume,
                            COALESCE(NULLIF(TRIM(p.page_range), ''), '-') as page_range,
                            CASE 
                                WHEN p.publication_type ILIKE '%%proceeding%%' OR p.publication_type ILIKE '%%conference%%' OR p.publication_type ILIKE '%%chapter%%'
                                THEN 'บทความประชุมวิชาการ (Proceeding)'
                                ELSE 'บทความวารสาร (Publication)'
                            END as pub_type
                        FROM publications p
                        LEFT JOIN journals j ON p.journal_id = j.id
                        {where_sql}
                        ORDER BY p.published_date DESC NULLS LAST, p.id DESC;
                    """, params)
                    rows = cur.fetchall()
                    for idx, r in enumerate(rows, 1):
                        ws.append([idx, r["owner_name"], r["title"], r["journal_name"], r["issue_number"], r["volume"], r["page_range"], r["pub_type"]])

                elif report_type == "international":
                    ws.title = f"3.2_International_{year_param}"[:31]
                    headers = [
                        "ลำดับ",
                        "ชื่อบทความ (Article Title)",
                        "ชื่อวารสาร (Journal Name)",
                        "ชื่อเจ้าของบทความ (ชื่อนามสกุล+ตำแหน่งวิชาการ)",
                        "Inter Author (ชื่อนักวิจัยต่างชาติ)",
                        "Inter (ที่อยู่นักวิจัยต่างชาติ)",
                        "Publisher (ในประเทศ/ต่างประเทศ)"
                    ]
                    ws.append(headers)

                    where_sql = "WHERE r_ext.is_internal = FALSE"
                    params = []
                    if ce_year is not None:
                        where_sql += " AND EXTRACT(YEAR FROM p.published_date) = %s"
                        params.append(ce_year)

                    cur.execute(f"""
                        SELECT 
                            COALESCE(NULLIF(TRIM(p.title_th), ''), NULLIF(TRIM(p.title_en), ''), '-') as title,
                            COALESCE(NULLIF(TRIM(j.journal_name), ''), 'International Journal') as journal_name,
                            {KPI_INTERNAL_AUTHOR_SQL} as owner_name,
                            COALESCE(
                                NULLIF(string_agg(DISTINCT COALESCE(NULLIF(TRIM(r_ext.full_name_en), ''), NULLIF(TRIM(r_ext.full_name_th), '')), '; '), ''),
                                'International Co-author'
                            ) as inter_authors
                        FROM publications p
                        JOIN publication_authors pa_ext ON p.id = pa_ext.publication_id
                        JOIN researchers r_ext ON pa_ext.researcher_id = r_ext.id
                        LEFT JOIN journals j ON p.journal_id = j.id
                        {where_sql}
                        GROUP BY p.id, j.journal_name
                        ORDER BY p.published_date DESC NULLS LAST, p.id DESC;
                    """, params)
                    rows = cur.fetchall()
                    for idx, r in enumerate(rows, 1):
                        ws.append([idx, r["title"], r["journal_name"], r["owner_name"], r["inter_authors"], "สถาบัน/มหาวิทยาลัยในต่างประเทศ (International Affiliate)", "ต่างประเทศ (International)"])

                else:
                    ws.title = f"3.3_Industry_{year_param}"[:31]
                    headers = [
                        "ลำดับ",
                        "ชื่อหัวหน้าโครงการ (ชื่อนามสกุล+ตำแหน่งวิชาการ)",
                        "ชื่อโครงการวิจัย",
                        "รหัสโครงการ",
                        "ชื่อหน่วยงานภาคอุตสาหกรรม (ภาครัฐและเอกชนในประเทศและต่างประเทศ)"
                    ]
                    ws.append(headers)

                    where_sql = f"WHERE {KPI_INDUSTRY_FILTER_SQL}"
                    params = []
                    if ce_year is not None:
                        where_sql += " AND p.fiscal_year = %s"
                        params.append(ce_year)

                    cur.execute(f"""
                        SELECT 
                            {KPI_PROJECT_LEAD_SQL} as owner_name,
                            COALESCE(NULLIF(TRIM(p.title_th), ''), NULLIF(TRIM(p.title_en), ''), '-') as title,
                            COALESCE(NULLIF(TRIM(p.project_code), ''), 'โครงการวิจัยและบริการวิชาการ') as journal_name,
                            COALESCE(NULLIF(TRIM(fs.name), ''), 'ภาคอุตสาหกรรมและเอกชน') as industry_org
                        FROM research_projects p
                        LEFT JOIN funding_sources fs ON p.funding_source_id = fs.id
                        {where_sql}
                        ORDER BY p.fiscal_year DESC NULLS LAST, p.id DESC;
                    """, params)
                    rows = cur.fetchall()
                    for idx, r in enumerate(rows, 1):
                        ws.append([idx, r["owner_name"], r["title"], r["journal_name"], r["industry_org"]])

        # Format header styles
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = center_align

        for col in ws.columns:
            max_len = max(len(str(cell.value or '')) for cell in col)
            col_letter = openpyxl.utils.get_column_letter(col[0].column)
            ws.column_dimensions[col_letter].width = min(max(max_len + 4, 12), 45)

        stream = BytesIO()
        wb.save(stream)
        stream.seek(0)

        filename = f"KMUTNB_Plan_KPI_{report_type}_{year_param}.xlsx"
        return send_file(
            stream,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=filename
        )
    except Exception as e:
        logger.error(f"Error exporting KPI excel: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/journals", methods=["GET"])
def get_journals():
    """Get all journals with publication counts"""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT 
                        j.*,
                        COUNT(p.id) as publication_count
                    FROM journals j
                    LEFT JOIN publications p ON j.id = p.journal_id
                    GROUP BY j.id
                    ORDER BY publication_count DESC, j.journal_name ASC;
                """)
                records = cur.fetchall()
                return jsonify([dict(row) for row in records])
    except Exception as e:
        logger.error(f"Error fetching journals: {e}")
        return jsonify({"error": str(e)}), 500


@app.route("/api/sdg-goals", methods=["GET"])
def get_sdg_goals():
    """Get all SDG goals with publication counts"""
    try:
        with get_db_connection(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT 
                        g.*,
                        COUNT(ps.publication_id) as publication_count
                    FROM sdg_goals g
                    LEFT JOIN publication_sdgs ps ON g.id = ps.sdg_id
                    GROUP BY g.id
                    ORDER BY g.id ASC;
                """)
                records = cur.fetchall()
                return jsonify([dict(row) for row in records])
    except Exception as e:
        logger.error(f"Error fetching SDG goals: {e}")
        return jsonify({"error": str(e)}), 500


# ============================================================================
# LEGACY ENDPOINTS (BACKWARDS COMPATIBILITY)
# ============================================================================

@app.route("/api/records", methods=["GET"])
def get_legacy_records():
    """Redirect/alias to publications for backwards compatibility"""
    return get_publications()


# ============================================================================
# INITIALIZATION & RUN
# ============================================================================

if __name__ == "__main__":
    try:
        logger.info("Starting KMUTNB Research Management System...")
        initialize_database()
        logger.info("✓ Database ready")
        search_engine.ensure_ready()
        logger.info("✓ Hybrid Instant Search Index warmed up")
        logger.info("✓ Starting Flask server on http://0.0.0.0:5000 (Real-Time SSE enabled)")
        app.run(debug=True, host="0.0.0.0", port=5000, threaded=True)
    except Exception as e:
        logger.error(f"Failed to start application: {e}")
        exit(1)
