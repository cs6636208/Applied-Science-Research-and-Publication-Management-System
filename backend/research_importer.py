"""Import every workbook in kmutnb_data cleanly without losing source provenance.

Preserves every source row in import_rows (JSONB) and extracts normalized domain
records for researchers, departments, publications (journals & proceedings),
research projects (internal & external grants), publishers, and research units.
"""
import argparse
import hashlib
import json
import os
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

import pandas as pd

from database import DATABASE_URL, get_db_connection, initialize_database

KNOWN_HEADERS = (
    "ชื่อโครงการ", "โครงการวิจัย", "ชื่อบทความ", "ชื่อวารสาร", "ชื่อหัวหน้า",
    "หัวหน้าโครงการ", "เลขที่สัญญา", "งบประมาณ", "รายชื่อผู้แต่ง", "publisher",
    "นักวิจัย", "บุคลากร", "หน่วยวิจัย", "quartile", "doi",
)

THAI_MONTHS = {
    "มกราคม": 1, "ม.ค.": 1, "ม.ค": 1,
    "กุมภาพันธ์": 2, "ก.พ.": 2, "ก.พ": 2,
    "มีนาคม": 3, "มี.ค.": 3, "มี.ค": 3,
    "เมษายน": 4, "เม.ย.": 4, "เม.ย": 4,
    "พฤษภาคม": 5, "พ.ค.": 5, "พ.ค": 5,
    "มิถุนายน": 6, "มิ.ย.": 6, "มิ.ย": 6,
    "กรกฎาคม": 7, "ก.ค.": 7, "ก.ค": 7,
    "สิงหาคม": 8, "ส.ค.": 8, "ส.ค": 8,
    "กันยายน": 9, "ก.ย.": 9, "ก.ย": 9,
    "ตุลาคม": 10, "ต.ค.": 10, "ต.ค": 10,
    "พฤศจิกายน": 11, "พ.ย.": 11, "พ.ย": 11,
    "ธันวาคม": 12, "ธ.ค.": 12, "ธ.ค": 12,
}

ACADEMIC_TITLE_RE = re.compile(
    r"^(ศาสตราจารย์|รองศาสตราจารย์|ผู้ช่วยศาสตราจารย์|อาจารย์|ผศ\.|รศ\.|ศ\.|อ\.|ดร\.|นาย|นาง|นางสาว|Prof\.|Assoc\.|Asst\.|Dr\.|Mr\.|Mrs\.|Ms\.)",
    re.IGNORECASE,
)

SKIP_TITLES = {
    "ชื่อโครงการ", "โครงการทุนวิจัย", "ชื่อโครงการวิจัย", "ชื่อโครงการภาษาไทย",
    "รวม", "รวมทั้งหมด", "รวมงบประมาณ", "งวดที่ 1", "ลำดับที่", "ลำดับ", "ที่",
}


def clean(value):
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip()
    return text if text and text.lower() not in {"nan", "nat", "none"} else None


def clean_id_str(value):
    text = clean(value)
    if not text:
        return None
    if re.fullmatch(r"\d+\.0", text):
        return text[:-2]
    return text


def json_value(value):
    if pd.isna(value):
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if hasattr(value, "item"):
        value = value.item()
    return value if isinstance(value, (str, int, float, bool)) or value is None else str(value)


def normalize_key(value):
    return re.sub(r"[^a-z0-9ก-๙]+", "", str(value).lower())


def find_column(row, *needles):
    normalized_needles = [normalize_key(needle) for needle in needles]
    for needle in normalized_needles:
        for key, value in row.items():
            if normalize_key(key) == needle:
                val = clean(value)
                if val is not None:
                    return val
    for needle in normalized_needles:
        for key, value in row.items():
            if needle in normalize_key(key):
                val = clean(value)
                if val is not None:
                    return val
    return None


def parse_thai_date(value):
    text = clean(value)
    if not text:
        return None
    # ISO or standard date formats
    iso_match = re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})", text)
    if iso_match:
        y, m, d = int(iso_match.group(1)), int(iso_match.group(2)), int(iso_match.group(3))
        if y >= 2400:
            y -= 543
        try:
            return date(y, m, d)
        except ValueError:
            return None
    # Thai text date e.g. "1 ตุลาคม 2568" or "30 กันยายน 2569"
    for month_name, month_num in THAI_MONTHS.items():
        if month_name in text:
            nums = re.findall(r"\d+", text)
            if len(nums) >= 2:
                day_val = int(nums[0])
                year_val = int(nums[-1])
                if year_val < 100:
                    year_val += 2500
                if year_val >= 2400:
                    year_val -= 543
                try:
                    return date(year_val, month_num, day_val)
                except ValueError:
                    return None
    # Fallback pandas parsing
    try:
        dt = pd.to_datetime(text, errors="coerce")
        if pd.notna(dt):
            y = dt.year - 543 if dt.year >= 2400 else dt.year
            if 1990 <= y <= 2100:
                return date(y, dt.month, dt.day)
    except (TypeError, ValueError):
        pass
    return None


def parse_year(value):
    text = clean(value)
    if not text:
        return None
    # 4-digit year (BE 25xx or CE 19xx/20xx)
    match = re.search(r"(19|20|25)\d{2}", text)
    if match:
        year = int(match.group(0))
        return year - 543 if year >= 2400 else year
    # 2-digit BE year in sheet/code e.g. FF-69, Basic-68, PHD-67, KMUTNB-FF-69-B-17
    match_short = re.search(r"(?:^|[-_\s])(5[5-9]|6[0-9]|7[0-5])(?=$|[-_\s])", text)
    if match_short:
        return (2500 + int(match_short.group(1))) - 543
    # 6-digit faculty contract number e.g. 671162 -> 2567
    match_contract = re.match(r"^(5[5-9]|6[0-9]|7[0-5])\d{4}$", text)
    if match_contract:
        return (2500 + int(match_contract.group(1))) - 543
    return None


def parse_money(value):
    text = clean(value)
    if not text:
        return None
    text = re.sub(r"[^0-9.-]", "", text)
    if not text or text in {"-", ".", "-."}:
        return None
    try:
        val = Decimal(text)
        return val if val >= 0 else None
    except InvalidOperation:
        return None


def normalize_quartile(q_val):
    text = clean(q_val)
    if not text:
        return None
    match = re.search(r"(?:QUARTILE|TIER|ควอไทล์|Q)?\s*([1-4])", text.upper())
    return f"Q{match.group(1)}" if match else None


def parse_sdg_tags(sdg_val):
    text = clean(sdg_val)
    if not text:
        return []
    numbers = re.findall(r"(?:SDG[-\s]*)?(\b[1-9]\b|\b1[0-7]\b)", text, re.IGNORECASE)
    codes = []
    for num in set(numbers):
        val = int(num)
        if 1 <= val <= 17:
            codes.append(f"SDG-{val}")
    return sorted(codes)


def fingerprint(values):
    payload = "|".join(clean(value).lower() if clean(value) else "" for value in values)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def split_names(value):
    text = clean(value)
    if not text:
        return []
    # Split on comma, semicolon, newline, slash (used in some KMUTNB sheets), และ, and
    parts = re.split(r"[,;\n/]+|\s+และ\s+|\s+and\s+", text)
    cleaned = []
    for part in parts:
        p = re.sub(r"\s+", " ", part).strip()
        if p and len(p) >= 2 and not re.fullmatch(r"[\d.,-]+", p):
            cleaned.append(p)
    return cleaned


def is_swapped_2568_row(row):
    """Detect 2568 internal grant sheets where 'ชื่อ-สกุล' and 'ชื่อโครงการ' headers were swapped."""
    col_name = find_column(row, "ชื่อสกุล")
    col_proj = find_column(row, "ชื่อโครงการ")
    if col_name and col_proj:
        if ACADEMIC_TITLE_RE.match(col_proj) and not ACADEMIC_TITLE_RE.match(col_name):
            return True
    return False


def find_grant_title(row):
    """Find a project title across all KMUTNB grant workbook layouts."""
    if is_swapped_2568_row(row):
        title = find_column(row, "ชื่อสกุล")
    else:
        title = find_column(
            row,
            "ชื่อโครงการภาษาไทย",
            "ชื่อโครงการวิจัย",
            "โครงการทุนวิจัย",
            "ชื่อโครงการ",
            "โครงการวิจัย",
            "โครงการทุน",
            "ชื่อเรื่อง",
        )
    if not title:
        return None
    title = re.sub(r"^เรื่อง\s*", "", title).strip()
    if title in SKIP_TITLES or re.fullmatch(r"[\d.,\-\s]+", title) or len(title) < 4:
        return None
    return title


def find_grant_title_en(row):
    title_en = find_column(row, "ชื่อโครงการภาษอังกฤษ", "ชื่อโครงการภาษาอังกฤษ", "ชื่อโครงการวิจัยen")
    if title_en and len(title_en) >= 4:
        return title_en
    return None


def find_grant_researchers(row):
    """Extract PI and co-researcher names accurately across all KMUTNB grant formats."""
    if is_swapped_2568_row(row):
        return find_column(row, "ชื่อโครงการ")

    # Case 1: FF-67 / FF-69 split prefix + name columns
    prefix = find_column(row, "คำนำหน้าชื่อหัวหน้าโครงการ")
    leader_name = find_column(row, "ชื่อหัวหน้าโครงการวิจัย", "ชื่อหัวหน้าโครงการ")
    if leader_name:
        if prefix and not leader_name.startswith(prefix):
            return f"{prefix}{leader_name}" if prefix.endswith(".") else f"{prefix} {leader_name}"
        return leader_name

    # Case 2: PHD-67 / Post-doc-67 (advisor + fellow/student)
    advisor = find_column(row, "ชื่ออาจารย์ที่ปรึกษาภาษาไทย", "ชื่ออาจารย์ที่ปรึกษา")
    fellow = find_column(row, "ชื่อนักศึกษาผู้รับทุน", "ชื่อนักวิจัยผู้รับทุน")
    if advisor or fellow:
        return ", ".join(p for p in (advisor, fellow) if p)

    # Case 3: Old 2555-2562 faculty sheets with merged columns: หัวหน้าโครงการ + column_3 + column_4
    keys = list(row.keys())
    for idx, key in enumerate(keys):
        nk = normalize_key(key)
        if nk in {"หัวหน้าโครงการ", "คณะผู้วิจัย", "หัวหน้าโครงการผู้จัดการโครงการ"}:
            val = clean(row.get(key))
            if not val:
                continue
            parts = [val]
            # Append immediately following unnamed split columns (column_3, column_4)
            for next_key in keys[idx + 1: idx + 3]:
                if str(next_key).startswith("column_"):
                    nv = clean(row.get(next_key))
                    if nv and not re.fullmatch(r"[\d.,-]+", nv):
                        parts.append(nv)
                else:
                    break
            return " ".join(parts)

    # Case 4: Generic fallback (excluding prefix-only columns)
    for key, value in row.items():
        nk = normalize_key(key)
        if "คำนำหน้า" in nk:
            continue
        if any(n in nk for n in ("คณะผู้วิจัย", "หัวหน้าโครงการ", "นักวิจัย")):
            val = clean(value)
            if val:
                return val
    return None


def find_grant_status(row):
    """Extract real project status without confusing contract end date for closure."""
    status = find_column(row, "สถานะ", "การดำเนินการ", "ทำสัญญา")
    if status:
        return status
    closed_date = find_column(row, "วันที่ปิดทุน")
    if closed_date:
        return "ปิดทุน"
    return None


def find_grant_budget(row):
    """Return only the total supported budget, never installment/refund values."""
    preferred = (
        "งบประมาณที่ได้รับจัดสรร",
        "งบประมาณที่ได้รับ",
        "งบประมาณสนับสนุน",
        "ยอดเงินที่ได้รวม",
        "งบประมาณที่เสนอขอ",
        "งบประมาณรวม",
        "ยอดงบประมาณ",
        "งบประมาณ",
    )
    items = list(row.items())
    for needle in preferred:
        nn = normalize_key(needle)
        for idx, (key, value) in enumerate(items):
            nk = normalize_key(key)
            if nn in nk and not any(ex in nk for ex in ("งวด", "คืนทุน", "คงเหลือ")):
                # Old 2555-2564 merged header case: rightmost numeric before สถานะ
                if nk == normalize_key("งบประมาณสนับสนุน") and idx + 1 < len(items) and str(items[idx + 1][0]).startswith("column_"):
                    end = next(
                        (i for i, (k, _) in enumerate(items[idx:], start=idx) if normalize_key(k) == normalize_key("สถานะ")),
                        len(items),
                    )
                    candidates = [parse_money(v) for _, v in items[idx:end]]
                    candidates = [c for c in candidates if c is not None and c > 0]
                    if candidates:
                        return candidates[-1]
                amount = parse_money(value)
                if amount is not None:
                    return amount
    return None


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
    value = clean(value)
    if not value:
        return None
    cleaned = re.sub(r"\s+", " ", value).strip()
    if not cleaned or cleaned in INVALID_DEPARTMENT_TOKENS:
        return None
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


def normalize_person_name(value):
    value = clean(value)
    if not value:
        return ""
    value = re.sub(r"[.,]", " ", value).lower()
    prefixes = r"(?:รองศาสตราจารย์|ผู้ช่วยศาสตราจารย์|ศาสตราจารย์|อาจารย์|ผศ|รศ|ศ|อ|ดร|นาย|นาง|นางสาว|mr|mrs|ms|dr|prof|assoc|asst)"
    while True:
        new_val = re.sub(rf"^\s*{prefixes}\s+", "", value)
        if new_val == value:
            break
        value = new_val
    return re.sub(r"\s+", "", value)


def split_prefix_and_name(raw_name):
    text = re.sub(r"\s+", " ", raw_name).strip()
    pattern = r"^(รองศาสตราจารย์\s*ดร\.|ผู้ช่วยศาสตราจารย์\s*ดร\.|ศาสตราจารย์\s*ดร\.|อาจารย์\s*ดร\.|รองศาสตราจารย์|ผู้ช่วยศาสตราจารย์|ศาสตราจารย์|อาจารย์|ผศ\.?\s*ดร\.?|รศ\.?\s*ดร\.?|ศ\.?\s*ดร\.?|อ\.?\s*ดร\.?|ดร\.?|ผศ\.?|รศ\.?|ศ\.?|Prof\.?\s*Dr\.?|Assoc\.?\s*Prof\.?\s*Dr\.?|Asst\.?\s*Prof\.?\s*Dr\.?|Dr\.?|Prof\.?|Mr\.?|Mrs\.?|Ms\.?)\s*"
    match = re.match(pattern, text, re.IGNORECASE)
    if match:
        prefix = match.group(1).strip()
        name = text[match.end():].strip()
        if name:
            return prefix, name
    return None, text


def upsert_department(cursor, value):
    name = normalize_department(value)
    if not name:
        return None
    cursor.execute(
        "INSERT INTO departments (name) VALUES (%s) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id",
        (name,),
    )
    return cursor.fetchone()["id"]


def find_or_create_researcher(cursor, raw_name, is_internal=True, department_id=None, cache=None):
    prefix, core_name = split_prefix_and_name(raw_name)
    if not core_name or len(core_name) < 2:
        return None
    norm = normalize_person_name(core_name)
    if not norm:
        return None

    if cache is not None and norm in cache:
        res_id = cache[norm]
        if department_id:
            cursor.execute(
                "UPDATE researchers SET department_id = COALESCE(department_id, %s) WHERE id = %s",
                (department_id, res_id),
            )
        if prefix:
            cursor.execute(
                "UPDATE researchers SET prefix_title = COALESCE(NULLIF(prefix_title, ''), %s) WHERE id = %s",
                (prefix, res_id),
            )
        return res_id

    has_thai = bool(re.search(r"[ก-๙]", core_name))
    full_th = core_name if has_thai else core_name
    full_en = core_name if not has_thai else None
    cursor.execute(
        """
        INSERT INTO researchers (prefix_title, full_name_th, full_name_en, department_id, is_internal)
        VALUES (%s, %s, %s, %s, %s)
        RETURNING id
        """,
        (prefix, full_th, full_en, department_id, is_internal),
    )
    res_id = cursor.fetchone()["id"]
    if cache is not None:
        cache[norm] = res_id
    return res_id


def load_researcher_cache(cursor):
    cursor.execute("SELECT id, full_name_th, full_name_en FROM researchers")
    cache = {}
    for row in cursor.fetchall():
        for name in (row["full_name_th"], row["full_name_en"]):
            norm = normalize_person_name(name)
            if norm:
                cache[norm] = row["id"]
    return cache


def assign_publication_departments(cursor, publication_id):
    cursor.execute(
        """
        SELECT r.department_id, COUNT(*) AS author_count
        FROM publication_authors pa
        JOIN researchers r ON r.id = pa.researcher_id
        WHERE pa.publication_id = %s AND r.department_id IS NOT NULL
        GROUP BY r.department_id
        """,
        (publication_id,),
    )
    counts = cursor.fetchall()
    if not counts:
        return
    highest = max(row["author_count"] for row in counts)
    primary_count = sum(row["author_count"] == highest for row in counts)
    for row in counts:
        cursor.execute(
            """
            INSERT INTO publication_departments (publication_id, department_id, author_count, is_primary)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (publication_id, department_id) DO UPDATE
            SET author_count = EXCLUDED.author_count, is_primary = EXCLUDED.is_primary
            """,
            (publication_id, row["department_id"], row["author_count"], primary_count == 1 and row["author_count"] == highest),
        )


def rebuild_publication_departments(cursor):
    cursor.execute("DELETE FROM publication_departments")
    cursor.execute("SELECT DISTINCT publication_id FROM publication_authors")
    for row in cursor.fetchall():
        assign_publication_departments(cursor, row["publication_id"])


def normalize_publication_type(value):
    value = clean(value)
    if not value:
        return "Journal Article"
    normalized = value.lower().replace("_", " ").replace("-", " ")
    if "conference" in normalized or "proceeding" in normalized or "ประชุม" in normalized:
        return "Conference Proceeding"
    if normalized in {"article", "journal article", "บทความวารสาร", "บทความวิชาการ"}:
        return "Journal Article"
    return value


def ingest_publication(cursor, values, dataset_type, source_row_id, filename, researcher_cache, sdg_map):
    title_th = find_column(values, "ชื่อบทความประชุมวิชาการภาษาไทย", "ชื่อบทความภาษาไทย", "ชื่อบทความไทย", "ชื่อเรื่องไทย")
    title_en = find_column(values, "ชื่อบทความประชุมวิชาการenglish", "ชื่อบทความenglish", "ชื่อบทความอังกฤษ", "ชื่อเรื่องenglish")
    title = title_en or title_th or find_column(values, "ชื่อบทความ", "article title", "title")
    if not title:
        return False

    doi = clean(find_column(values, "รหัสdoi", "doi"))
    accepted_date = parse_thai_date(find_column(values, "accepteddata", "accepteddate"))
    online_first_date = parse_thai_date(find_column(values, "onlinefirstdate"))
    published_date = (
        parse_thai_date(find_column(values, "publisheddate", "วันเดือนปีที่ตีพิมพ์", "วันที่ตีพิมพ์"))
        or parse_thai_date(find_column(values, "วันที่เริ่มการประชุมพศ", "วันที่เริ่มการประชุม"))
        or online_first_date
        or accepted_date
    )
    year = (
        (published_date.year if published_date else None)
        or parse_year(find_column(values, "ปีที่ตีพิมพ์", "ปีพศ", "ปีคศ", "ปี"))
        or parse_year(filename)
    )
    if not published_date and year:
        published_date = date(year, 1, 1)

    pub_type = (
        "Conference Proceeding"
        if dataset_type == "conference_publication"
        else normalize_publication_type(find_column(values, "ประเภทบทความวารสาร", "ประเภทบทความ", "ประเภทผลงาน"))
    )

    cursor.execute(
        """
        SELECT id FROM publications
        WHERE (%s IS NOT NULL AND NULLIF(TRIM(doi), '') IS NOT NULL AND LOWER(TRIM(doi)) = LOWER(TRIM(%s)))
           OR (LOWER(TRIM(COALESCE(title_en, title_th, ''))) = LOWER(TRIM(%s))
               AND (%s IS NULL OR EXTRACT(YEAR FROM published_date) = %s))
        LIMIT 1
        """,
        (doi, doi, title, year, year),
    )
    existing = cursor.fetchone()
    if existing:
        cursor.execute(
            "INSERT INTO publication_source_rows (publication_id, source_row_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
            (existing["id"], source_row_id),
        )
        assign_publication_departments(cursor, existing["id"])
        return False

    journal_name = find_column(
        values,
        "วารสารหนังสือที่ตีพิมพ์",
        "ชื่อวารสาร",
        "ชื่อการประชุม",
        "เอกสารการประชุม",
        "วารสาร",
    )
    issn = find_column(values, "issn")
    journal_id = None
    if journal_name:
        cursor.execute("SELECT id FROM journals WHERE LOWER(journal_name) = LOWER(%s) LIMIT 1", (journal_name,))
        journal = cursor.fetchone()
        if journal:
            journal_id = journal["id"]
        else:
            cursor.execute("INSERT INTO journals (journal_name, issn) VALUES (%s, %s) RETURNING id", (journal_name, issn))
            journal_id = cursor.fetchone()["id"]

    quartile = normalize_quartile(find_column(values, "quartile"))
    percentile = parse_money(find_column(values, "percentile"))
    scopus_id = clean_id_str(find_column(values, "scopusid"))
    db_source = find_column(values, "ฐานข้อมูลบทความ", "แหล่งที่มาของข้อมูล")
    related_project = find_column(values, "โครงการวิจัยบริการวิชาการที่เกี่ยวข้อง")
    grad_flag = (find_column(values, "ใช้จบการศึกษาเอง") or "N")[:1].upper()

    cursor.execute(
        """
        INSERT INTO publications
        (title_th, title_en, publication_type, related_project, is_student_graduation,
         journal_id, volume, issue_number, page_range, doi, scopus_id, external_url,
         database_source, quartile, percentile, accepted_date, online_first_date,
         published_date, status, source_row_id)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING id
        """,
        (
            title_th,
            title_en or title,
            pub_type,
            related_project,
            grad_flag,
            journal_id,
            clean_id_str(find_column(values, "ปีที่volume", "volume")),
            clean_id_str(find_column(values, "ฉบับที่number", "issue")),
            find_column(values, "หน้าที่ตีพิมพ์", "หน้า", "pages"),
            doi,
            scopus_id,
            find_column(values, "externalurl", "url"),
            db_source,
            quartile,
            percentile,
            accepted_date,
            online_first_date,
            published_date,
            find_column(values, "status") or "Active",
            source_row_id,
        ),
    )
    publication_id = cursor.fetchone()["id"]
    cursor.execute(
        "INSERT INTO publication_source_rows (publication_id, source_row_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
        (publication_id, source_row_id),
    )

    # Link authors: prefer explicit internal vs external columns for accurate KPI 3.2
    internal_names = split_names(find_column(values, "นักวิจัยภายใน"))
    external_names = split_names(find_column(values, "นักวิจัยภายนอก"))
    author_pairs = []
    if internal_names or external_names:
        for n in internal_names:
            author_pairs.append((n, True))
        for n in external_names:
            author_pairs.append((n, False))
    else:
        for n in split_names(find_column(values, "ทีมนักวิจัย", "รายชื่อผู้แต่ง", "authors")):
            author_pairs.append((n, bool(re.search(r"[ก-๙]", n))))

    lead_id = None
    seen_res_ids = set()
    for order, (name, is_int) in enumerate(author_pairs, start=1):
        res_id = find_or_create_researcher(cursor, name, is_internal=is_int, cache=researcher_cache)
        if not res_id or res_id in seen_res_ids:
            continue
        seen_res_ids.add(res_id)
        if lead_id is None:
            lead_id = res_id
        role = "First Author" if order == 1 else "Co-Author"
        cursor.execute(
            """
            INSERT INTO publication_authors (publication_id, researcher_id, author_role, author_order)
            VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING
            """,
            (publication_id, res_id, role, order),
        )

    if lead_id:
        cursor.execute("UPDATE publications SET lead_researcher_id = %s WHERE id = %s", (lead_id, publication_id))

    # Link SDGs
    for sdg_code in parse_sdg_tags(find_column(values, "sdg", "sdggoals")):
        sdg_id = sdg_map.get(sdg_code)
        if sdg_id:
            cursor.execute(
                "INSERT INTO publication_sdgs (publication_id, sdg_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (publication_id, sdg_id),
            )

    assign_publication_departments(cursor, publication_id)
    return True


def classify_file(path, columns):
    name = os.path.basename(path).lower()
    folder = os.path.basename(os.path.dirname(path)).lower()
    text = " ".join(str(column) for column in columns).lower()
    if "publisher" in name:
        return "publisher"
    if "หน่วยวิจัย" in name:
        return "research_unit"
    if "บุคลากร" in name:
        return "researcher"
    if "ประชุม" in folder or "proceeding" in name:
        return "conference_publication"
    if "วารสาร" in folder or "publication" in name:
        return "journal_publication"
    if "ภาครัฐ/เอกชน" in text and "หน่วยงานที่ผ่านเรื่อง" in text:
        return "external_grant"
    if "ประเภททุน" in text or "งบประมาณสนับสนุน" in text:
        return "internal_grant"
    if "ทุนวิจัย" in folder or "ทุนวิจัย" in name or "เลขที่สัญญา" in text:
        return "internal_grant" if "ภายนอก" not in folder else "external_grant"
    if any(keyword in text for keyword in KNOWN_HEADERS):
        return "research_dataset"
    return "unclassified"


def is_summary_sheet(sheet_name):
    normalized = normalize_key(sheet_name)
    return normalized in {"data", "summary", "สรุป"} or "รายงานสรุป" in normalized


def find_header_index(raw):
    best_index = 0
    best_score = -1
    required_groups = (
        ("ชื่อโครงการ", "โครงการวิจัย", "โครงการทุนวิจัย", "ชื่อโครงการภาษาไทย"),
        ("คณะผู้วิจัย", "หัวหน้าโครงการ", "นักวิจัย", "ชื่ออาจารย์ที่ปรึกษา"),
        ("แหล่งทุน", "หน่วยงานผู้ให้ทุน"),
        ("งบประมาณ", "เงิน"),
        ("ปีงบประมาณ", "ปี"),
    )
    header_markers = (
        "ลำดับที่", "ลำดับ", "เลขที่สัญญา", "เลขที่สัญญารับทุน", "เลขที่คำรับรอง",
        "ประเภททุน", "งบประมาณสนับสนุน", "สถานะ", "หมายเหตุ", "ชื่อ", "สกุล", "ภาควิชา",
    )
    for index, values in raw.head(30).iterrows():
        cells = [normalize_key(value) for value in values if clean(value)]
        score = sum(
            any(normalize_key(needle) in cell for needle in group)
            for group in required_groups
            for cell in cells
        )
        score = min(score, len(required_groups))
        score += sum(normalize_key(marker) in cells for marker in header_markers) * 2
        if score > best_score:
            best_score = score
            best_index = index
    return best_index


def read_workbook(path):
    workbook = pd.ExcelFile(path)
    for sheet in workbook.sheet_names:
        if is_summary_sheet(sheet):
            continue
        raw = pd.read_excel(path, sheet_name=sheet, header=None)
        raw = raw.dropna(how="all")
        if raw.empty:
            continue
        header_index = find_header_index(raw)
        header = [clean(value) or f"column_{index}" for index, value in enumerate(raw.loc[header_index])]
        data = raw.loc[raw.index > header_index].copy()
        data.columns = header
        data = data.dropna(how="all")
        for row_number, (_, row) in enumerate(data.iterrows(), start=int(header_index) + 2):
            yield sheet, row_number, row.to_dict(), header


def iter_workbooks(root):
    for directory, _, files in os.walk(root):
        for filename in files:
            if filename.lower().endswith((".xlsx", ".xls")):
                yield os.path.join(directory, filename)


def dataset_priority(dataset_type):
    order = {
        "researcher": 0,
        "publisher": 1,
        "journal_publication": 2,
        "conference_publication": 3,
        "internal_grant": 4,
        "external_grant": 5,
        "research_unit": 6,
    }
    return order.get(dataset_type, 9)


def profile(root):
    result = []
    for path in sorted(iter_workbooks(root)):
        sheets = {}
        rows = list(read_workbook(path))
        for sheet, _, _, columns in rows:
            sheets.setdefault(sheet, {"columns": columns, "rows": 0})
            sheets[sheet]["rows"] += 1
        result.append({
            "file": os.path.relpath(path, root),
            "dataset_type": classify_file(path, [c for value in sheets.values() for c in value["columns"]]),
            "sheets": sheets,
        })
    return result


def import_workbooks(root, dry_run=False, paths=None, reset=False):
    if not dry_run:
        initialize_database()
        if reset:
            with get_db_connection(DATABASE_URL) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        TRUNCATE TABLE
                            publication_source_rows,
                            publication_departments,
                            publication_authors,
                            publication_sdgs,
                            publications,
                            project_researchers,
                            research_projects,
                            funding_sources,
                            research_units,
                            publishers,
                            import_rows,
                            import_batches,
                            researchers,
                            departments,
                            journals
                        RESTART IDENTITY CASCADE;
                        """
                    )
                    conn.commit()

    totals = {"files": 0, "rows": 0, "accepted": 0, "projects": 0, "publications": 0, "researchers": 0, "publishers": 0, "errors": 0}
    raw_paths = list(paths) if paths is not None else sorted(iter_workbooks(root))

    # Pre-scan & deduplicate by SHA-256 and prioritize master staff list first
    prepared = []
    seen_hashes = set()
    for path in raw_paths:
        file_hash = hashlib.sha256(open(path, "rb").read()).hexdigest()
        if file_hash in seen_hashes:
            continue
        seen_hashes.add(file_hash)
        rows = list(read_workbook(path))
        dataset_type = classify_file(path, [col for _, _, _, cols in rows for col in cols])
        prepared.append((dataset_priority(dataset_type), path, file_hash, dataset_type, rows))

    prepared.sort(key=lambda item: (item[0], item[1]))

    for _, path, file_hash, dataset_type, rows in prepared:
        relative = os.path.relpath(path, root)
        filename = os.path.basename(path)
        totals["files"] += 1
        if dry_run:
            totals["rows"] += len(rows)
            print(json.dumps({"file": relative, "dataset_type": dataset_type, "rows": len(rows)}, ensure_ascii=False))
            continue

        with get_db_connection(DATABASE_URL) as connection:
            with connection.cursor() as cursor:
                researcher_cache = load_researcher_cache(cursor)
                cursor.execute("SELECT id, sdg_code FROM sdg_goals")
                sdg_map = {r["sdg_code"]: r["id"] for r in cursor.fetchall()}

                cursor.execute(
                    """
                    INSERT INTO import_batches (source_file, dataset_type, file_hash, row_count)
                    VALUES (%s, %s, %s, %s)
                    ON CONFLICT (source_file, file_hash) DO UPDATE SET imported_at = NOW()
                    RETURNING id
                    """,
                    (relative, dataset_type, file_hash, len(rows)),
                )
                batch_id = cursor.fetchone()["id"]

                for sheet, source_row, values, _ in rows:
                    raw = {str(key): json_value(value) for key, value in values.items()}
                    row_hash = fingerprint([json.dumps(raw, ensure_ascii=False, sort_keys=True)])
                    cursor.execute(
                        """
                        INSERT INTO import_rows (batch_id, sheet_name, source_row, row_hash, dataset_type, raw_data)
                        VALUES (%s, %s, %s, %s, %s, %s::jsonb)
                        ON CONFLICT (batch_id, sheet_name, source_row, row_hash) DO NOTHING
                        RETURNING id
                        """,
                        (batch_id, sheet, source_row, row_hash, dataset_type, json.dumps(raw, ensure_ascii=False)),
                    )
                    inserted = cursor.fetchone()
                    if inserted:
                        row_id = inserted["id"]
                        totals["accepted"] += 1
                    else:
                        cursor.execute(
                            "SELECT id FROM import_rows WHERE batch_id = %s AND sheet_name = %s AND source_row = %s AND row_hash = %s",
                            (batch_id, sheet, source_row, row_hash),
                        )
                        existing_row = cursor.fetchone()
                        if not existing_row:
                            continue
                        row_id = existing_row["id"]

                    if dataset_type == "researcher":
                        first_name = find_column(values, "ชื่อ")
                        last_name = find_column(values, "สกุล", "นามสกุล")
                        display_name = " ".join(part for part in (first_name, last_name) if part)
                        if display_name:
                            department = find_column(values, "ภาควิชา", "หน่วยงาน")
                            dept_id = upsert_department(cursor, department)
                            res_id = find_or_create_researcher(
                                cursor, display_name, is_internal=True, department_id=dept_id, cache=researcher_cache
                            )
                            if res_id:
                                totals["researchers"] += 1

                    elif dataset_type in {"journal_publication", "conference_publication"}:
                        totals["publications"] += int(
                            ingest_publication(cursor, values, dataset_type, row_id, filename, researcher_cache, sdg_map)
                        )

                    elif dataset_type.endswith("grant"):
                        project_title = find_grant_title(values)
                        if not project_title:
                            continue
                        title_en = find_grant_title_en(values)
                        project_code = clean_id_str(
                            find_column(values, "เลขที่สัญญารับทุน", "เลขที่สัญญา", "เลขที่คำรับรอง", "รหัสโครงการ", "proposalid")
                        )
                        year = (
                            parse_year(find_column(values, "ปีงบประมาณ"))
                            or parse_year(sheet)
                            or parse_year(project_code)
                            or parse_year(filename)
                        )
                        amount = find_grant_budget(values)
                        start_date = parse_thai_date(find_column(values, "เริ่มสัญญา"))
                        end_date = parse_thai_date(find_column(values, "สิ่นสุดสัญญา", "สิ้นสุดสัญญา"))
                        status = find_grant_status(values)

                        funding_name = find_column(values, "แหล่งทุน", "หน่วยงานผู้ให้ทุน", "ประเภททุน")
                        if not funding_name or funding_name == "-":
                            if "คณะวิทยาศาสตร์ประยุกต์" in filename:
                                funding_name = "ทุนวิจัยคณะวิทยาศาสตร์ประยุกต์"
                            elif dataset_type == "internal_grant":
                                funding_name = "ทุนวิจัยภายใน มจพ."
                            else:
                                funding_name = "ทุนวิจัยภายนอก"

                        cursor.execute(
                            """
                            INSERT INTO funding_sources (name, source_type)
                            VALUES (%s, %s)
                            ON CONFLICT (name, source_type) DO UPDATE SET name = EXCLUDED.name
                            RETURNING id
                            """,
                            (funding_name, "EXTERNAL" if dataset_type == "external_grant" else "INTERNAL"),
                        )
                        funding_id = cursor.fetchone()["id"]

                        project_hash = fingerprint([project_code or project_title, year, dataset_type])
                        cursor.execute(
                            """
                            INSERT INTO research_projects
                            (project_code, title_th, title_en, project_type, fiscal_year,
                             start_date, end_date, budget, status, funding_source_id,
                             source_row_id, fingerprint)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            ON CONFLICT (fingerprint) DO NOTHING
                            RETURNING id
                            """,
                            (
                                project_code,
                                project_title,
                                title_en,
                                dataset_type,
                                year,
                                start_date,
                                end_date,
                                amount,
                                status,
                                funding_id,
                                row_id,
                                project_hash,
                            ),
                        )
                        project_row = cursor.fetchone()
                        if project_row:
                            project_id = project_row["id"]
                            totals["projects"] += 1
                            dept_id = upsert_department(cursor, find_column(values, "ภาควิชา"))
                            pi_names = split_names(find_grant_researchers(values))
                            for order, name in enumerate(pi_names, start=1):
                                res_id = find_or_create_researcher(
                                    cursor, name, is_internal=True, department_id=dept_id, cache=researcher_cache
                                )
                                if not res_id:
                                    continue
                                cursor.execute(
                                    """
                                    INSERT INTO project_researchers (project_id, researcher_id, role)
                                    VALUES (%s, %s, %s) ON CONFLICT DO NOTHING
                                    """,
                                    (project_id, res_id, "PI" if order == 1 else "Co-Researcher"),
                                )

                    elif dataset_type == "research_unit":
                        unit_name = find_column(values, "หน่วยวิจัย", "ชื่อหน่วย", "ชื่อกลุ่ม")
                        if not unit_name:
                            non_empty = [clean(value) for value in values.values() if clean(value)]
                            unit_name = non_empty[0] if non_empty else None
                        if unit_name and len(unit_name) < 500:
                            cursor.execute(
                                """
                                INSERT INTO research_units (name, description, source_row_id)
                                VALUES (%s, %s, %s) ON CONFLICT (name) DO NOTHING
                                """,
                                (unit_name, json.dumps(raw, ensure_ascii=False), row_id),
                            )

                    elif dataset_type == "publisher":
                        publisher = find_column(values, "ส่วนงานที่จัดพิมพ์", "publisher")
                        if publisher:
                            cursor.execute(
                                """
                                INSERT INTO publishers (name, country, source_row_id)
                                VALUES (%s, %s, %s) ON CONFLICT (name) DO NOTHING
                                """,
                                (publisher, "ในประเทศ" if "ในประเทศ" in sheet else "นอกประเทศ", row_id),
                            )
                            totals["publishers"] += cursor.rowcount

                rebuild_publication_departments(cursor)
                connection.commit()

        totals["rows"] += len(rows)
        print(json.dumps({"file": relative, "dataset_type": dataset_type, "rows": len(rows)}, ensure_ascii=False))

    print(json.dumps({"summary": totals}, ensure_ascii=False))
    return totals


def classify_workbook(path):
    rows = list(read_workbook(path))
    columns = [column for _, _, _, headers in rows for column in headers]
    return classify_file(path, columns), len(rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Profile or import all KMUTNB research workbooks")
    parser.add_argument("--root", default=os.path.join(os.path.dirname(__file__), "..", "kmutnb_data"))
    parser.add_argument("--profile", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--reset", action="store_true", help="Truncate and cleanly re-import all datasets")
    args = parser.parse_args()
    if args.profile:
        print(json.dumps(profile(args.root), ensure_ascii=False, indent=2))
    else:
        import_workbooks(args.root, dry_run=args.dry_run, reset=args.reset)
