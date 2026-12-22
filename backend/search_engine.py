"""High-speed Hybrid Search Engine: Inverted Token Index + Thai/EN Trigram Index + Prefix Trie.

Provides sub-millisecond (< 2ms) instant search across publications, research projects,
researchers, and official departments, plus compact index export for zero-latency
client-side instant search.
"""
from collections import defaultdict
import logging
import re
import threading
import time
from urllib.parse import quote

from database import DATABASE_URL, get_db_connection

logger = logging.getLogger(__name__)

TOKEN_RE = re.compile(r"[a-z0-9ก-๛]+", re.IGNORECASE)


def _normalize_text(text):
    if not text:
        return ""
    return re.sub(r"\s+", " ", str(text)).strip().lower()


def _tokenize(text):
    norm = _normalize_text(text)
    if not norm:
        return []
    return TOKEN_RE.findall(norm)


def _trigrams(text):
    """Generate character 3-grams (handles unspaced Thai text & partial English substrings)."""
    compact = re.sub(r"\s+", "", _normalize_text(text))
    if len(compact) < 3:
        return {compact} if compact else set()
    return {compact[i : i + 3] for i in range(len(compact) - 2)}


class _TrieNode:
    __slots__ = ("children", "doc_ids")

    def __init__(self):
        self.children = {}
        self.doc_ids = []


class PrefixTrie:
    """Compact Prefix Trie for O(L) prefix autocomplete on tokens, codes, and names."""

    def __init__(self, max_per_node=40):
        self.root = _TrieNode()
        self.max_per_node = max_per_node

    def insert(self, term, doc_id):
        if not term:
            return
        node = self.root
        for ch in term[:24]:
            nxt = node.children.get(ch)
            if nxt is None:
                nxt = _TrieNode()
                node.children[ch] = nxt
            node = nxt
            if len(node.doc_ids) < self.max_per_node and (
                not node.doc_ids or node.doc_ids[-1] != doc_id
            ):
                node.doc_ids.append(doc_id)

    def lookup(self, prefix):
        node = self.root
        for ch in prefix[:24]:
            node = node.children.get(ch)
            if node is None:
                return []
        return node.doc_ids


class HybridSearchEngine:
    """Thread-safe in-memory Inverted Index + Trigram Index + Prefix Trie."""

    def __init__(self):
        self._lock = threading.RLock()
        self._docs = []
        self._inverted = defaultdict(list)   # token -> list[(doc_idx, field_weight)]
        self._trigram_idx = defaultdict(set) # 3-gram -> set[doc_idx]
        self._trie = PrefixTrie()
        self._built_at = 0.0
        self._build_ms = 0.0
        self._version = 0
        self._dirty = True
        self._featured = []

    def invalidate(self):
        with self._lock:
            self._dirty = True

    def ensure_ready(self):
        with self._lock:
            if not self._dirty and self._docs:
                return
        self.rebuild()

    def rebuild(self):
        t0 = time.perf_counter()
        docs = []
        inverted = defaultdict(list)
        trigram_idx = defaultdict(set)
        trie = PrefixTrie()

        try:
            with get_db_connection(DATABASE_URL) as conn:
                with conn.cursor() as cur:
                    # 1. Official Departments (8)
                    cur.execute("""
                        SELECT
                            d.id,
                            d.name,
                            COUNT(DISTINCT r.id) AS researcher_count,
                            COUNT(DISTINCT pd.publication_id) AS pub_count
                        FROM departments d
                        LEFT JOIN researchers r ON r.department_id = d.id
                        LEFT JOIN publication_departments pd ON pd.department_id = d.id
                        GROUP BY d.id, d.name
                        ORDER BY pub_count DESC, d.name ASC;
                    """)
                    for row in cur.fetchall():
                        docs.append({
                            "type": "department",
                            "id": row["id"],
                            "title": row["name"],
                            "subtitle": f"บุคลากร {row['researcher_count']} ท่าน • ผลงานตีพิมพ์ {row['pub_count']} เรื่อง",
                            "badge": "ภาควิชา",
                            "meta": row["name"],
                            "year": None,
                            "href": f"/records?department={quote(str(row['name']), safe='')}",
                            "code": "",
                            "boost": 10,
                            "_primary": _normalize_text(row["name"]),
                            "_secondary": "",
                        })

                    # 2. Publications
                    cur.execute("""
                        SELECT
                            p.id,
                            p.title_en,
                            p.title_th,
                            p.publication_type,
                            p.quartile,
                            p.doi,
                            p.scopus_id,
                            EXTRACT(YEAR FROM p.published_date)::INT AS pub_year,
                            j.journal_name,
                            COALESCE(
                                (
                                    SELECT STRING_AGG(
                                        TRIM(COALESCE(r.full_name_th, r.full_name_en, '')),
                                        ', ' ORDER BY pa.author_order ASC
                                    )
                                    FROM publication_authors pa
                                    JOIN researchers r ON r.id = pa.researcher_id
                                    WHERE pa.publication_id = p.id
                                ),
                                ''
                            ) AS authors_text,
                            COALESCE(
                                (
                                    SELECT STRING_AGG(d.name, ', ')
                                    FROM publication_departments pd
                                    JOIN departments d ON d.id = pd.department_id
                                    WHERE pd.publication_id = p.id
                                ),
                                ''
                            ) AS dept_text
                        FROM publications p
                        LEFT JOIN journals j ON j.id = p.journal_id
                        ORDER BY p.published_date DESC NULLS LAST, p.id DESC;
                    """)
                    for row in cur.fetchall():
                        title = (row["title_en"] or row["title_th"] or "").strip()
                        if not title:
                            continue
                        pub_year = row["pub_year"]
                        year_be = (pub_year + 543) if pub_year else None
                        q = (row["quartile"] or "").strip().upper()
                        badge = q if q in {"Q1", "Q2", "Q3", "Q4"} else (
                            "Proceeding" if "proceeding" in (row["publication_type"] or "").lower() else "Journal"
                        )
                        subtitle_parts = []
                        if row["journal_name"]:
                            subtitle_parts.append(row["journal_name"])
                        if year_be:
                            subtitle_parts.append(f"พ.ศ. {year_be}")
                        if row["authors_text"]:
                            subtitle_parts.append(row["authors_text"][:90])

                        code_str = " ".join(filter(None, [row["doi"], row["scopus_id"]]))
                        boost = (6 if q == "Q1" else 3 if q == "Q2" else 0) + (
                            4 if (pub_year and pub_year >= 2025) else 2 if (pub_year and pub_year >= 2023) else 0
                        )
                        docs.append({
                            "type": "publication",
                            "id": row["id"],
                            "title": title,
                            "subtitle": " • ".join(subtitle_parts),
                            "badge": badge,
                            "meta": row["dept_text"] or row["journal_name"] or "",
                            "year": year_be,
                            "href": f"/records?q={quote(title[:60], safe='')}",
                            "code": code_str,
                            "boost": boost,
                            "_primary": _normalize_text(f"{title} {row['title_th'] or ''}"),
                            "_secondary": _normalize_text(
                                f"{row['authors_text']} {row['journal_name'] or ''} {row['dept_text']} {code_str}"
                            ),
                        })

                    # 3. Research Projects
                    cur.execute("""
                        SELECT
                            p.id,
                            p.project_code,
                            p.title_th,
                            p.title_en,
                            p.fiscal_year,
                            p.budget,
                            p.status,
                            fs.name AS funding_source,
                            COALESCE(
                                (
                                    SELECT STRING_AGG(
                                        TRIM(COALESCE(r.prefix_title, '') || ' ' || COALESCE(r.full_name_th, r.full_name_en, '')),
                                        ', '
                                    )
                                    FROM project_researchers pr
                                    JOIN researchers r ON r.id = pr.researcher_id
                                    WHERE pr.project_id = p.id
                                ),
                                ''
                            ) AS pi_text,
                            ir.raw_data->>'ภาควิชา' AS raw_dept
                        FROM research_projects p
                        LEFT JOIN funding_sources fs ON fs.id = p.funding_source_id
                        LEFT JOIN import_rows ir ON ir.id = p.source_row_id
                        ORDER BY p.fiscal_year DESC NULLS LAST, p.id DESC;
                    """)
                    for row in cur.fetchall():
                        title = (row["title_th"] or row["title_en"] or "").strip()
                        if not title:
                            continue
                        fy = row["fiscal_year"]
                        year_be = (fy + 543) if (fy and fy < 2500) else fy
                        subtitle_parts = []
                        if row["project_code"]:
                            subtitle_parts.append(f"รหัส {row['project_code']}")
                        if year_be:
                            subtitle_parts.append(f"ปีงบ {year_be}")
                        if row["pi_text"]:
                            subtitle_parts.append(row["pi_text"][:70])
                        if row["funding_source"]:
                            subtitle_parts.append(row["funding_source"][:55])

                        budget_val = float(row["budget"]) if row["budget"] else 0
                        badge = (
                            f"{budget_val / 1_000_000:.2f} ลบ."
                            if budget_val >= 1_000_000
                            else (f"{int(budget_val):,} บ." if budget_val > 0 else "โครงการวิจัย")
                        )
                        q_target = row["project_code"] or title[:45]
                        docs.append({
                            "type": "project",
                            "id": row["id"],
                            "title": title,
                            "subtitle": " • ".join(subtitle_parts),
                            "badge": badge,
                            "meta": row["funding_source"] or row["raw_dept"] or "",
                            "year": year_be,
                            "href": f"/projects?q={quote(str(q_target), safe='')}",
                            "code": row["project_code"] or "",
                            "boost": 4 if (year_be and year_be >= 2568) else 1,
                            "_primary": _normalize_text(f"{row['project_code'] or ''} {title} {row['title_en'] or ''}"),
                            "_secondary": _normalize_text(
                                f"{row['pi_text']} {row['funding_source'] or ''} {row['raw_dept'] or ''} {row['status'] or ''}"
                            ),
                        })

                    # 4. Researchers (internal + published researchers)
                    cur.execute("""
                        SELECT
                            r.id,
                            TRIM(COALESCE(r.prefix_title, '') || ' ' || COALESCE(r.full_name_th, r.full_name_en, '')) AS display_name,
                            r.full_name_th,
                            r.full_name_en,
                            r.academic_position,
                            r.is_internal,
                            COALESCE(d.name, '') AS dept_name,
                            COUNT(DISTINCT pa.publication_id) AS pub_count
                        FROM researchers r
                        LEFT JOIN departments d ON d.id = r.department_id
                        LEFT JOIN publication_authors pa ON pa.researcher_id = r.id
                        WHERE r.is_internal = TRUE
                        GROUP BY r.id, d.name
                        ORDER BY pub_count DESC, r.full_name_th ASC;
                    """)
                    for row in cur.fetchall():
                        name = (row["display_name"] or "").strip()
                        if not name:
                            continue
                        subtitle_parts = []
                        if row["dept_name"]:
                            subtitle_parts.append(row["dept_name"])
                        subtitle_parts.append(f"ผลงานตีพิมพ์ {row['pub_count']} เรื่อง")
                        docs.append({
                            "type": "researcher",
                            "id": row["id"],
                            "title": name,
                            "subtitle": " • ".join(subtitle_parts),
                            "badge": "นักวิจัย",
                            "meta": row["dept_name"] or "คณะวิทยาศาสตร์ประยุกต์",
                            "year": None,
                            "href": f"/researchers?q={quote(str(row['full_name_th'] or name), safe='')}",
                            "code": "",
                            "boost": min(10, (row["pub_count"] or 0) // 10),
                            "_primary": _normalize_text(f"{name} {row['full_name_en'] or ''}"),
                            "_secondary": _normalize_text(f"{row['dept_name']} {row['academic_position'] or ''}"),
                        })

            # Build Inverted Index, Trigram Index, and Prefix Trie
            for idx, doc in enumerate(docs):
                primary = doc["_primary"]
                secondary = doc["_secondary"]
                code_norm = _normalize_text(doc["code"])

                # Exact code tokens (highest weight)
                if code_norm:
                    for tok in _tokenize(code_norm):
                        inverted[tok].append((idx, 12))
                        trie.insert(tok, idx)

                # Primary field tokens & trigrams
                seen_primary = set()
                for tok in _tokenize(primary):
                    if tok not in seen_primary:
                        seen_primary.add(tok)
                        inverted[tok].append((idx, 6))
                        trie.insert(tok, idx)
                for tg in _trigrams(primary):
                    trigram_idx[tg].add(idx)

                # Secondary field tokens & trigrams
                seen_sec = set()
                for tok in _tokenize(secondary):
                    if tok not in seen_sec and tok not in seen_primary:
                        seen_sec.add(tok)
                        inverted[tok].append((idx, 3))
                        if len(tok) >= 3:
                            trie.insert(tok, idx)
                for tg in _trigrams(secondary):
                    trigram_idx[tg].add(idx)

            # Prepare instant featured suggestions (shown in 0ms on click before typing)
            featured = []
            for dtype, cap in [("department", 4), ("publication", 4), ("project", 4), ("researcher", 4)]:
                picked = [self._public_doc(d) for d in docs if d["type"] == dtype][:cap]
                featured.extend(picked)

            elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
            with self._lock:
                self._docs = docs
                self._inverted = inverted
                self._trigram_idx = trigram_idx
                self._trie = trie
                self._featured = featured
                self._built_at = time.time()
                self._build_ms = elapsed_ms
                self._version += 1
                self._dirty = False

            logger.info(
                f"HybridSearchEngine indexed {len(docs)} docs "
                f"({len(inverted)} tokens, {len(trigram_idx)} trigrams) in {elapsed_ms}ms"
            )
        except Exception as exc:
            logger.error(f"Error building search index: {exc}", exc_info=True)

    @staticmethod
    def _public_doc(doc):
        return {
            "type": doc["type"],
            "id": doc["id"],
            "title": doc["title"],
            "subtitle": doc["subtitle"],
            "badge": doc["badge"],
            "meta": doc["meta"],
            "year": doc["year"],
            "href": doc["href"],
            "code": doc["code"],
        }

    def search(self, query, doc_type="ALL", limit=12):
        self.ensure_ready()
        t0 = time.perf_counter()
        q_norm = _normalize_text(query)
        dtype = (doc_type or "ALL").strip().lower()

        with self._lock:
            docs = self._docs
            inverted = self._inverted
            trigram_idx = self._trigram_idx
            trie = self._trie
            featured = self._featured

            if not q_norm:
                items = [
                    d for d in featured
                    if dtype == "all" or d["type"] == dtype
                ][:limit]
                return {
                    "query": "",
                    "algorithm": "Hybrid Inverted Index + Character Trigram + Prefix Trie",
                    "elapsed_ms": round((time.perf_counter() - t0) * 1000, 3),
                    "total_indexed": len(docs),
                    "total_matches": len(items),
                    "results": items,
                }

            tokens = _tokenize(q_norm)
            scores = defaultdict(float)

            # 1. Exact Inverted Token Index lookup — O(1) per token
            for tok in tokens:
                for doc_idx, weight in inverted.get(tok, ()):
                    scores[doc_idx] += weight * 8.0

                # 2. Prefix Trie lookup — O(L)
                for doc_idx in trie.lookup(tok):
                    scores[doc_idx] += 22.0

            # 3. Character Trigram intersection — O(1) lookup for Thai & partial substrings
            q_trigrams = _trigrams(q_norm)
            if q_trigrams:
                tg_sets = [trigram_idx.get(tg) for tg in q_trigrams]
                tg_sets = [s for s in tg_sets if s]
                if tg_sets:
                    tg_sets.sort(key=len)
                    # Intersect top rarest trigrams for ultra-fast candidate pruning
                    candidates = set(tg_sets[0])
                    for s in tg_sets[1:6]:
                        inter = candidates & s
                        if inter:
                            candidates = inter
                        else:
                            break
                    for doc_idx in candidates:
                        scores[doc_idx] += 18.0

            # 4. Field-weighted relevance re-ranking (BM25-inspired exact/prefix boosts)
            ranked = []
            for doc_idx, base_score in scores.items():
                doc = docs[doc_idx]
                if dtype != "all" and doc["type"] != dtype:
                    continue

                score = base_score + doc["boost"]
                primary = doc["_primary"]
                secondary = doc["_secondary"]
                code_norm = _normalize_text(doc["code"])

                if code_norm and q_norm in code_norm:
                    score += 120.0 if q_norm == code_norm else 75.0
                if primary.startswith(q_norm):
                    score += 85.0
                elif q_norm in primary:
                    score += 48.0
                elif q_norm in secondary:
                    score += 24.0

                # Multi-token full-coverage bonus
                if len(tokens) > 1:
                    matched_toks = sum(
                        1 for tok in tokens if tok in primary or tok in secondary
                    )
                    if matched_toks == len(tokens):
                        score += 40.0
                    else:
                        score -= (len(tokens) - matched_toks) * 10.0

                if score > 0:
                    ranked.append((score, doc_idx))

            ranked.sort(key=lambda pair: pair[0], reverse=True)
            results = [self._public_doc(docs[idx]) for _, idx in ranked[:limit]]
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 3)

            return {
                "query": query,
                "algorithm": "Hybrid Inverted Index + Character Trigram + Prefix Trie",
                "elapsed_ms": elapsed_ms,
                "total_indexed": len(docs),
                "total_matches": len(ranked),
                "results": results,
            }

    def export_client_index(self):
        """Compact index payload for zero-latency (<1ms) client-side instant search."""
        self.ensure_ready()
        with self._lock:
            items = [
                {
                    "t": d["type"][0],  # p=publication, g=project, r=researcher, d=department
                    "type": d["type"],
                    "id": d["id"],
                    "title": d["title"],
                    "subtitle": d["subtitle"],
                    "badge": d["badge"],
                    "meta": d["meta"],
                    "year": d["year"],
                    "href": d["href"],
                    "code": d["code"],
                    "b": d["boost"],
                    "s": f"{d['_primary']} {d['_secondary']}".strip(),
                }
                for d in self._docs
            ]
            return {
                "version": self._version,
                "build_ms": self._build_ms,
                "total": len(items),
                "featured": self._featured,
                "items": items,
            }


search_engine = HybridSearchEngine()
