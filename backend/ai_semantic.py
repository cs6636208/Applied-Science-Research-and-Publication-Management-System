"""Cross-language (Thai <-> English) semantic & vector retrieval module for KMUTNB BI.

Provides:
  - Safe `pgvector` probing (never crashes on PostgreSQL images without `pgvector`, e.g. `postgres:16-alpine`).
  - Idempotent `ai_embeddings` table (native `vector` column when `pgvector` is usable, `JSONB` fallback otherwise)
    ready for Gemini embeddings (`gemini-embedding-001` / `text-embedding-004`) whenever `GEMINI_API_KEY` is set.
  - Rich bilingual Thai <-> English academic synonym/concept expansion dictionary (`CONCEPT_EXPANSIONS`)
    covering 39 Applied Science, Engineering, Health, Agro/Food, Environment, Math, Stats, Chemistry, CS & SDG clusters.
  - Hybrid `semantic_search()` combining Gemini vector cosine similarity (when key + embeddings exist) with
    word-boundary-safe bilingual concept-expanded PostgreSQL ranking.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import threading
from typing import Any

import psycopg2
import requests

from database import DATABASE_URL, get_db_connection

logger = logging.getLogger(__name__)

DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001"
FALLBACK_EMBEDDING_MODEL = "text-embedding-004"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
VECTOR_MIN_SIMILARITY = 0.45

_STATE_LOCK = threading.RLock()
_TABLE_CHECKED = False
_PGVECTOR_AVAILABLE = False
_EMBEDDING_IS_VECTOR = False

# ============================================================================
# BILINGUAL ACADEMIC CONCEPT EXPANSION DICTIONARY (39 CLUSTERS)
# ============================================================================
# Notes:
# - Short ASCII terms (<= 3 chars, e.g. "ai", "ml", "iot", "ev") are ALWAYS
#   matched with word boundaries both in Python and PostgreSQL POSIX regex
#   (`\m...\M`) so they never falsely match substrings like "rain", "detail",
#   "chain", "unicorn", or "teleportation".
# - Thai entries avoid overly ambiguous single-syllable fragments (e.g. "น้ำ", "ยา")
#   to keep precision high across KMUTNB publication and project titles.

CONCEPT_EXPANSIONS: dict[str, list[str]] = {
    "ai_ml": [
        "ปัญญาประดิษฐ์",
        "เอไอ",
        "เรียนรู้ของเครื่อง",
        "การเรียนรู้เชิงลึก",
        "โครงข่ายประสาทเทียม",
        "artificial intelligence",
        "machine learning",
        "deep learning",
        "neural network",
        "reinforcement learning",
        "generative ai",
        "large language model",
        "transformer",
        "llm",
        "ai",
        "ml",
        "dl",
    ],
    "computer_vision": [
        "คอมพิวเตอร์วิทัศน์",
        "การประมวลผลภาพ",
        "ประมวลผลภาพ",
        "ตรวจจับวัตถุ",
        "รู้จำภาพ",
        "จำแนกภาพ",
        "computer vision",
        "image processing",
        "object detection",
        "image segmentation",
        "image classification",
        "medical imaging",
        "convolutional neural network",
        "yolo",
        "cnn",
        "ocr",
    ],
    "nlp_text": [
        "ประมวลผลภาษาธรรมชาติ",
        "แชทบอท",
        "วิเคราะห์ความรู้สึก",
        "เหมืองข้อความ",
        "รู้จำเสียงพูด",
        "แปลภาษาอัตโนมัติ",
        "natural language processing",
        "text mining",
        "sentiment analysis",
        "speech recognition",
        "chatbot",
        "retrieval augmented generation",
        "nlp",
        "rag",
    ],
    "robotics_automation": [
        "หุ่นยนต์",
        "ระบบอัตโนมัติ",
        "โดรน",
        "อากาศยานไร้คนขับ",
        "ระบบควบคุมอัตโนมัติ",
        "เมคคาทรอนิกส์",
        "robotics",
        "robot",
        "autonomous",
        "drone",
        "uav",
        "automation",
        "control system",
        "mechatronics",
    ],
    "energy_solar": [
        "พลังงาน",
        "พลังงานแสงอาทิตย์",
        "โซลาร์เซลล์",
        "เซลล์แสงอาทิตย์",
        "พลังงานทดแทน",
        "พลังงานหมุนเวียน",
        "พลังงานสะอาด",
        "แบตเตอรี่",
        "เซลล์เชื้อเพลิง",
        "ไฮโดรเจน",
        "กักเก็บพลังงาน",
        "energy",
        "solar",
        "photovoltaic",
        "renewable energy",
        "clean energy",
        "battery",
        "lithium",
        "supercapacitor",
        "fuel cell",
        "hydrogen",
        "energy storage",
    ],
    "biofuel_biomass": [
        "เชื้อเพลิงชีวภาพ",
        "ไบโอดีเซล",
        "ไบโอเอทานอล",
        "ก๊าซชีวภาพ",
        "ชีวมวล",
        "ไพโรไลซิส",
        "แก๊สซิฟิเคชัน",
        "biofuel",
        "biodiesel",
        "bioethanol",
        "biogas",
        "biomass",
        "pyrolysis",
        "gasification",
    ],
    "food_agro": [
        "อาหาร",
        "วิทยาศาสตร์อาหาร",
        "อุตสาหกรรมเกษตร",
        "เกษตร",
        "เกษตรอัจฉริยะ",
        "โภชนาการ",
        "อาหารฟังก์ชัน",
        "การหมัก",
        "อายุการเก็บ",
        "โพรไบโอติก",
        "พรีไบโอติก",
        "แป้ง",
        "ข้าว",
        "ผลไม้",
        "food",
        "agro",
        "agriculture",
        "agricultural",
        "nutrition",
        "functional food",
        "probiotic",
        "prebiotic",
        "fermentation",
        "shelf life",
        "food packaging",
        "food safety",
        "starch",
        "rice",
        "smart farming",
        "crop",
    ],
    "polymer_material": [
        "พอลิเมอร์",
        "โพลิเมอร์",
        "วัสดุ",
        "วัสดุศาสตร์",
        "วัสดุคอมโพสิต",
        "วัสดุชีวภาพ",
        "ยางธรรมชาติ",
        "ยางพารา",
        "พลาสติก",
        "พลาสติกชีวภาพ",
        "ย่อยสลายได้",
        "เมมเบรน",
        "เรซิน",
        "เซรามิก",
        "อัลลอยด์",
        "สารเคลือบ",
        "polymer",
        "biopolymer",
        "material",
        "composite",
        "elastomer",
        "natural rubber",
        "rubber",
        "bioplastic",
        "biodegradable",
        "biofilm",
        "membrane",
        "hydrogel",
        "resin",
        "ceramic",
        "alloy",
        "coating",
    ],
    "nanotechnology": [
        "นาโน",
        "นาโนเทคโนโลยี",
        "อนุภาคนาโน",
        "คอมโพสิตนาโน",
        "ท่อนาโนคาร์บอน",
        "กราฟีน",
        "เส้นใยนาโน",
        "ควอนตัมดอท",
        "nanotechnology",
        "nanoparticle",
        "nanocomposite",
        "nanotube",
        "nanofiber",
        "nanomaterial",
        "graphene",
        "quantum dot",
        "electrospinning",
        "nano",
    ],
    "environment_water": [
        "สิ่งแวดล้อม",
        "น้ำเสีย",
        "บำบัดน้ำเสีย",
        "บำบัดน้ำ",
        "คุณภาพน้ำ",
        "น้ำสะอาด",
        "คุณภาพอากาศ",
        "ฝุ่นละออง",
        "มลพิษ",
        "โลหะหนัก",
        "ก๊าซเรือนกระจก",
        "คาร์บอน",
        "environment",
        "environmental",
        "wastewater",
        "water treatment",
        "water quality",
        "air quality",
        "pollution",
        "pm2.5",
        "particulate matter",
        "heavy metal",
        "greenhouse gas",
        "emission",
        "decarbonization",
        "remediation",
        "adsorption",
    ],
    "waste_upcycling": [
        "ขยะ",
        "ของเสีย",
        "ขยะอาหาร",
        "ขยะอิเล็กทรอนิกส์",
        "เศษวัสดุเกษตร",
        "วัสดุเหลือทิ้ง",
        "รีไซเคิล",
        "อัพไซคลิง",
        "ปุ๋ยหมัก",
        "solid waste",
        "food waste",
        "e-waste",
        "agricultural waste",
        "waste management",
        "recycling",
        "recycle",
        "upcycling",
        "compost",
        "valorization",
    ],
    "medical_health": [
        "การแพทย์",
        "สุขภาพ",
        "ชีวการแพทย์",
        "วินิจฉัยโรค",
        "มะเร็ง",
        "เนื้องอก",
        "เภสัช",
        "ตัวยา",
        "การนำส่งยา",
        "โรงพยาบาล",
        "ผู้ป่วย",
        "เครื่องมือแพทย์",
        "การรักษา",
        "medical",
        "health",
        "healthcare",
        "clinical",
        "biomedical",
        "diagnosis",
        "diagnostic",
        "cancer",
        "tumor",
        "drug delivery",
        "pharmaceutical",
        "therapy",
        "hospital",
        "patient",
    ],
    "disease_epidemic": [
        "โควิด",
        "ไวรัส",
        "วัคซีน",
        "โรคระบาด",
        "โรคติดเชื้อ",
        "ไข้เลือดออก",
        "เบาหวาน",
        "โรคหัวใจ",
        "อัลไซเมอร์",
        "covid",
        "covid-19",
        "coronavirus",
        "sars-cov-2",
        "virus",
        "vaccine",
        "epidemic",
        "pandemic",
        "infectious disease",
        "dengue",
        "diabetes",
        "alzheimer",
        "disease",
    ],
    "biotech_microbio": [
        "เทคโนโลยีชีวภาพ",
        "ชีวภาพ",
        "จุลชีววิทยา",
        "จุลินทรีย์",
        "แบคทีเรีย",
        "เชื้อรา",
        "ยีสต์",
        "พันธุกรรม",
        "ต้านอนุมูลอิสระ",
        "ต้านจุลชีพ",
        "ต้านเชื้อแบคทีเรีย",
        "สารออกฤทธิ์ทางชีวภาพ",
        "สาหร่าย",
        "biotechnology",
        "biotech",
        "microbiology",
        "microbial",
        "bacteria",
        "antibacterial",
        "antimicrobial",
        "antioxidant",
        "bioactive",
        "fungi",
        "yeast",
        "genetic",
        "dna",
        "rna",
        "pcr",
        "microalgae",
        "algae",
    ],
    "enzyme_protein": [
        "เอนไซม์",
        "โปรตีน",
        "เปปไทด์",
        "การตรึงเอนไซม์",
        "กรดอะมิโน",
        "enzyme",
        "protein",
        "peptide",
        "protease",
        "lipase",
        "amylase",
        "cellulase",
        "immobilization",
        "amino acid",
    ],
    "statistics_data": [
        "สถิติ",
        "สถิติประยุกต์",
        "วิทยาการข้อมูล",
        "ข้อมูลขนาดใหญ่",
        "เหมืองข้อมูล",
        "การพยากรณ์",
        "การถดถอย",
        "อนุกรมเวลา",
        "เบย์เซียน",
        "การวิเคราะห์ข้อมูล",
        "การจำแนก",
        "การแบ่งกลุ่ม",
        "statistics",
        "statistical",
        "data science",
        "big data",
        "data mining",
        "forecasting",
        "regression",
        "bayesian",
        "time series",
        "predictive analytics",
        "clustering",
        "multivariate",
        "markov",
    ],
    "mathematics_optimization": [
        "คณิตศาสตร์",
        "การหาค่าเหมาะสมที่สุด",
        "สมการเชิงอนุพันธ์",
        "ฟัซซี",
        "ทฤษฎีกราฟ",
        "พีชคณิต",
        "ทอพอโลยี",
        "การวิเคราะห์เชิงตัวเลข",
        "แบบจำลองทางคณิตศาสตร์",
        "ไฟไนต์เอลิเมนต์",
        "อัลกอริทึม",
        "mathematics",
        "mathematical",
        "optimization",
        "differential equation",
        "fractional",
        "fuzzy",
        "graph theory",
        "algebra",
        "topology",
        "numerical analysis",
        "finite element",
        "metaheuristic",
        "genetic algorithm",
        "stochastic",
        "fixed point",
    ],
    "chemistry_catalyst": [
        "เคมี",
        "เคมีอุตสาหกรรม",
        "ตัวเร่งปฏิกิริยา",
        "โฟโตแคตาลิสต์",
        "การสังเคราะห์",
        "การสกัด",
        "ออกซิเดชัน",
        "โครมาโทกราฟี",
        "สเปกโทรสโกปี",
        "ตัวดูดซับ",
        "chemistry",
        "chemical",
        "catalyst",
        "catalysis",
        "photocatalyst",
        "photocatalytic",
        "synthesis",
        "extraction",
        "oxidation",
        "chromatography",
        "spectroscopy",
        "green chemistry",
        "sol-gel",
        "tio2",
        "zno",
    ],
    "corrosion_electrochem": [
        "การกัดกร่อน",
        "สารยับยั้งการกัดกร่อน",
        "เคมีไฟฟ้า",
        "การชุบไฟฟ้า",
        "อิเล็กโทรด",
        "อิเล็กโทรไลต์",
        "corrosion",
        "corrosion inhibitor",
        "electrochemistry",
        "electrochemical",
        "electroplating",
        "electrode",
        "electrolyte",
        "anodized",
    ],
    "sensor_iot": [
        "เซนเซอร์",
        "เซ็นเซอร์",
        "ไบโอเซนเซอร์",
        "เซนเซอร์ก๊าซ",
        "เครื่องมือวัด",
        "อิเล็กทรอนิกส์",
        "ไอโอที",
        "อินเทอร์เน็ตของสรรพสิ่ง",
        "ระบบสมองกลฝังตัว",
        "ไมโครคอนโทรลเลอร์",
        "สายอากาศ",
        "เรดาร์",
        "sensor",
        "biosensor",
        "gas sensor",
        "instrumentation",
        "electronics",
        "internet of things",
        "embedded system",
        "microcontroller",
        "wireless sensor",
        "antenna",
        "radar",
        "mqtt",
        "iot",
    ],
    "cybersecurity": [
        "ความมั่นคงปลอดภัยไซเบอร์",
        "ความปลอดภัยไซเบอร์",
        "ไซเบอร์",
        "การเข้ารหัส",
        "มัลแวร์",
        "ตรวจจับการบุกรุก",
        "การพิสูจน์ตัวตน",
        "ความเป็นส่วนตัว",
        "ช่องโหว่",
        "cybersecurity",
        "cyber security",
        "information security",
        "network security",
        "encryption",
        "cryptography",
        "malware",
        "intrusion detection",
        "authentication",
        "privacy",
        "ransomware",
        "phishing",
        "vulnerability",
    ],
    "blockchain_fintech": [
        "บล็อกเชน",
        "สัญญาอัจฉริยะ",
        "ฟินเทค",
        "คริปโต",
        "บัญชีแยกประเภทกระจายศูนย์",
        "การตรวจสอบย้อนกลับ",
        "blockchain",
        "smart contract",
        "distributed ledger",
        "cryptocurrency",
        "fintech",
        "traceability",
        "web3",
    ],
    "sdg_sustainability": [
        "ความยั่งยืน",
        "ยั่งยืน",
        "พัฒนาอย่างยั่งยืน",
        "เศรษฐกิจหมุนเวียน",
        "เศรษฐกิจสีเขียว",
        "คาร์บอนสุทธิเป็นศูนย์",
        "ความเป็นกลางทางคาร์บอน",
        "รักษ์โลก",
        "เอสดีจี",
        "sustainable",
        "sustainability",
        "circular economy",
        "green economy",
        "net zero",
        "carbon neutral",
        "carbon footprint",
        "life cycle assessment",
        "eco-friendly",
        "esg",
        "sdg",
        "lca",
    ],
    "physics_optics": [
        "ฟิสิกส์",
        "ฟิสิกส์อุตสาหกรรม",
        "เลเซอร์",
        "ทัศนศาสตร์",
        "พลาสมา",
        "สารกึ่งตัวนำ",
        "ฟิล์มบาง",
        "แม่เหล็ก",
        "อัลตราซาวนด์",
        "รังสี",
        "physics",
        "optics",
        "optical",
        "laser",
        "photonics",
        "plasma",
        "semiconductor",
        "thin film",
        "magnetic",
        "ultrasound",
        "radiation",
        "x-ray",
    ],
    "cosmetic_herbal": [
        "เครื่องสำอาง",
        "เวชสำอาง",
        "สกินแคร์",
        "สมุนไพร",
        "พืชสมุนไพร",
        "น้ำมันหอมระเหย",
        "สารสกัดจากพืช",
        "สารสกัดธรรมชาติ",
        "cosmetic",
        "cosmeceutical",
        "skincare",
        "herbal",
        "essential oil",
        "plant extract",
        "medicinal plant",
        "phytochemical",
        "polyphenol",
        "flavonoid",
    ],
    "textile_fiber": [
        "สิ่งทอ",
        "เส้นใย",
        "เส้นใยธรรมชาติ",
        "เซลลูโลส",
        "นาโนเซลลูโลส",
        "ผ้า",
        "สีย้อม",
        "textile",
        "fabric",
        "natural fiber",
        "cellulose",
        "nanocellulose",
        "chitosan",
        "dye",
    ],
    "packaging_film": [
        "บรรจุภัณฑ์",
        "บรรจุภัณฑ์อัจฉริยะ",
        "บรรจุภัณฑ์อาหาร",
        "ฟิล์มบริโภคได้",
        "ฟิล์มชีวภาพ",
        "active packaging",
        "smart packaging",
        "packaging",
        "edible film",
        "biodegradable film",
        "barrier property",
    ],
    "construction_material": [
        "คอนกรีต",
        "ซีเมนต์",
        "ปูนซีเมนต์",
        "ยางมะตอย",
        "จีโอพอลิเมอร์",
        "วัสดุก่อสร้าง",
        "โครงสร้าง",
        "เถ้าลอย",
        "concrete",
        "cement",
        "asphalt",
        "geopolymer",
        "fly ash",
        "construction material",
        "mortar",
        "brick",
    ],
    "soil_fertilizer": [
        "คุณภาพดิน",
        "ดินเกษตร",
        "ปุ๋ย",
        "ปุ๋ยชีวภาพ",
        "ไบโอชาร์",
        "เมล็ดพันธุ์",
        "ไฮโดรโปนิกส์",
        "ปุ๋ยอินทรีย์",
        "soil",
        "biofertilizer",
        "fertilizer",
        "biochar",
        "hydroponic",
        "germination",
        "seed",
        "plant growth",
    ],
    "climate_weather": [
        "การเปลี่ยนแปลงสภาพภูมิอากาศ",
        "สภาพภูมิอากาศ",
        "ภูมิอากาศ",
        "ปริมาณฝน",
        "น้ำท่วม",
        "ภัยแล้ง",
        "อุตุนิยมวิทยา",
        "เอลนีโญ",
        "climate change",
        "climate",
        "rainfall",
        "precipitation",
        "flood",
        "drought",
        "meteorology",
        "el nino",
        "remote sensing",
        "gis",
    ],
    "education_edtech": [
        "การศึกษา",
        "การจัดการเรียนรู้",
        "อีเลิร์นนิง",
        "การเรียนออนไลน์",
        "นักศึกษา",
        "หลักสูตร",
        "สะเต็มศึกษา",
        "เกมมิฟิเคชัน",
        "higher education",
        "e-learning",
        "online learning",
        "educational technology",
        "curriculum",
        "stem education",
        "gamification",
        "pedagogy",
    ],
    "software_cloud": [
        "ซอฟต์แวร์",
        "เว็บแอปพลิเคชัน",
        "แอปพลิเคชันมือถือ",
        "โมบายแอป",
        "คลาวด์",
        "ไมโครเซอร์วิส",
        "ฐานข้อมูล",
        "software engineering",
        "web application",
        "mobile application",
        "cloud computing",
        "microservice",
        "database",
        "devops",
        "software",
    ],
    "network_telecom": [
        "เครือข่าย",
        "โทรคมนาคม",
        "สื่อสารไร้สาย",
        "เครือข่ายเซ็นเซอร์",
        "การประมวลผลแบบเอดจ์",
        "computer network",
        "telecommunications",
        "wireless communication",
        "edge computing",
        "fog computing",
        "routing protocol",
        "sdn",
        "5g",
        "6g",
    ],
    "ar_vr_twin": [
        "ความจริงเสริม",
        "ความจริงเสมือน",
        "ความจริงผสม",
        "เมตาเวิร์ส",
        "ดิจิทัลทวิน",
        "สามมิติ",
        "augmented reality",
        "virtual reality",
        "mixed reality",
        "metaverse",
        "digital twin",
        "3d modeling",
        "3d printing",
        "additive manufacturing",
    ],
    "manufacturing_industry4": [
        "การผลิต",
        "อุตสาหกรรม 4.0",
        "โรงงานอัจฉริยะ",
        "ควบคุมคุณภาพ",
        "ตรวจจับความผิดปกติ",
        "ซ่อมบำรุงเชิงพยากรณ์",
        "โลจิสติกส์",
        "ห่วงโซ่อุปทาน",
        "smart manufacturing",
        "industry 4.0",
        "quality control",
        "fault detection",
        "anomaly detection",
        "predictive maintenance",
        "supply chain",
        "logistics",
        "scheduling",
    ],
    "actuarial_finance": [
        "คณิตศาสตร์ประกันภัย",
        "ประกันภัย",
        "บริหารความเสี่ยง",
        "ความเสี่ยง",
        "อัตรามรณะ",
        "การเงิน",
        "ตลาดหุ้น",
        "สินเชื่อ",
        "พอร์ตการลงทุน",
        "actuarial",
        "insurance",
        "risk management",
        "mortality",
        "financial",
        "portfolio",
        "credit risk",
        "option pricing",
        "volatility",
    ],
    "signal_biomedical": [
        "ประมวลผลสัญญาณ",
        "สัญญาณชีวภาพ",
        "คลื่นสมอง",
        "คลื่นไฟฟ้าหัวใจ",
        "คลื่นไฟฟ้ากล้ามเนื้อ",
        "อุปกรณ์สวมใส่",
        "signal processing",
        "biomedical signal",
        "wearable",
        "electroencephalogram",
        "electrocardiogram",
        "eeg",
        "ecg",
        "emg",
    ],
    "quantum_computing": [
        "ควอนตัม",
        "คอมพิวเตอร์ควอนตัม",
        "เคมีควอนตัม",
        "quantum computing",
        "quantum chemistry",
        "quantum machine learning",
        "quantum",
        "qubit",
    ],
    "decision_mcdm": [
        "ระบบสนับสนุนการตัดสินใจ",
        "ระบบแนะนำ",
        "การตัดสินใจหลายเกณฑ์",
        "decision support",
        "recommendation system",
        "recommender system",
        "multi-criteria",
        "mcdm",
        "ahp",
        "topsis",
    ],
    "transport_ev": [
        "ยานยนต์ไฟฟ้า",
        "รถยนต์ไฟฟ้า",
        "รถไฟฟ้า",
        "การจราจร",
        "การขนส่ง",
        "จัดเส้นทาง",
        "electric vehicle",
        "traffic",
        "transportation",
        "vehicle routing",
        "ev",
    ],
}

_THAI_QUERY_WRAPPERS = [
    "มีบทความเกี่ยวกับ",
    "มีงานวิจัยเกี่ยวกับ",
    "มีโครงการเกี่ยวกับ",
    "มีข้อมูลเกี่ยวกับ",
    "บทความเกี่ยวกับ",
    "งานวิจัยเกี่ยวกับ",
    "โครงการเกี่ยวกับ",
    "ผลงานเกี่ยวกับ",
    "มีผลงานอะไรบ้าง",
    "มีบทความอะไรบ้าง",
    "มีอะไรบ้าง",
    "บ้างไหมครับ",
    "บ้างไหมคะ",
    "บ้างไหม",
    "บ้างมั้ย",
    "ได้ไหมครับ",
    "ได้ไหมคะ",
    "ได้ไหม",
    "เกี่ยวกับ",
    "งานวิจัย",
    "บทความ",
    "ผลงาน",
    "ตีพิมพ์",
    "โครงการ",
    "ทุนวิจัย",
    "ค้นหา",
    "ขอดู",
    "แสดง",
    "ช่วย",
    "หน่อย",
    "ครับ",
    "ค่ะ",
    "นะคะ",
    "เรื่อง",
    "ด้าน",
    "ไหม",
    "มั้ย",
]

_STOPWORDS = {
    "ขอ", "ช่วย", "หน่อย", "ครับ", "ค่ะ", "นะคะ", "นะ", "ไหม", "มั้ย", "บ้าง",
    "มี", "กี่", "อะไร", "ไหน", "ใคร", "ของ", "ใน", "กับ", "และ", "หรือ", "ให้",
    "เป็น", "คือ", "จาก", "ที่", "แล้ว", "ก็", "ด้วย", "ล่ะ", "เรื่อง", "เกี่ยวกับ",
    "ด้าน", "บทความ", "งานวิจัย", "ผลงาน", "ตีพิมพ์", "โครงการ", "ทุน", "ค้นหา", "หา",
    "please", "show", "me", "the", "a", "an", "of", "in", "for", "about", "what",
    "which", "who", "how", "many", "list", "find", "search", "papers", "paper",
    "publications", "publication", "projects", "project", "grants", "grant",
    "research", "with", "from", "on", "is", "are", "was", "were", "by", "to",
    "any", "some", "related", "and", "or",
}

_THAI_CHAR_RE = re.compile(r"[ก-๛]")
_ASCII_ONLY_RE = re.compile(r"^[a-z0-9.\-+ /]+$", re.IGNORECASE)
_MULTI_SPACE_RE = re.compile(r"\s+")
_PUNCT_RE = re.compile(r"[?？!！\"'“”‘’()\[\]{},;:]+")
_PG_META_RE = re.compile(r"([\\.^$*+?{}\[\]|()\-])")


# ============================================================================
# INTERNAL HELPERS
# ============================================================================

def _gemini_api_key() -> str:
    return (os.getenv("GEMINI_API_KEY") or "").strip()


def _embedding_model_name() -> str:
    return (os.getenv("GEMINI_EMBEDDING_MODEL") or DEFAULT_EMBEDDING_MODEL).strip() or DEFAULT_EMBEDDING_MODEL


def _normalize_term(text: str) -> str:
    cleaned = _MULTI_SPACE_RE.sub(" ", (text or "").strip().lower())
    return cleaned


def _needs_word_boundary(term: str) -> bool:
    """Short ASCII tokens must match on word boundaries to prevent false positives."""
    return bool(_ASCII_ONLY_RE.match(term)) and len(term.replace(" ", "")) <= 3


def _pg_escape_regex(term: str) -> str:
    return _PG_META_RE.sub(r"\\\1", term)


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _term_matches_text(term: str, text_lower: str) -> bool:
    """Check whether `term` matches `text_lower` safely (boundary-aware for short ASCII)."""
    if not term or not text_lower:
        return False
    if _needs_word_boundary(term):
        pattern = r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])"
        return bool(re.search(pattern, text_lower))
    return term in text_lower


def _extract_core_terms(query: str) -> tuple[str, list[str]]:
    """Strip conversational wrappers and return (core_phrase, core_tokens)."""
    s = _PUNCT_RE.sub(" ", (query or "").strip())
    s = re.sub(r"\b25[5-7]\d\b|\b20[1-2]\d\b", " ", s)
    for phrase in _THAI_QUERY_WRAPPERS:
        if phrase in s:
            s = s.replace(phrase, " ")
    s = _MULTI_SPACE_RE.sub(" ", s).strip().lower()

    raw_tokens = re.findall(r"[a-z0-9ก-๛][a-z0-9ก-๛.\-+]*", s, flags=re.IGNORECASE)
    tokens: list[str] = []
    seen: set[str] = set()
    for tok in raw_tokens:
        clean = tok.lower().strip(".-+")
        if not clean or len(clean) < 2 or clean in _STOPWORDS:
            continue
        if clean not in seen:
            seen.add(clean)
            tokens.append(clean)

    core_phrase = " ".join(tokens[:6]).strip()
    return core_phrase, tokens[:6]


def _parse_year_ce(year_be: str | int | None) -> int | None:
    """Convert Thai Buddhist Era year (e.g. '2568') or CE year ('2025') to CE int."""
    if year_be is None:
        return None
    text = str(year_be).strip().upper()
    if not text or text == "ALL":
        return None
    try:
        y = int(text)
    except ValueError:
        return None
    if 2400 <= y <= 2700:
        return y - 543
    if 1900 <= y <= 2150:
        return y
    return None


def _clean_dept_filter(dept_name: str | None) -> str | None:
    if not dept_name:
        return None
    d = dept_name.strip()
    if not d or d.upper() in {"ALL", "COMPARE"}:
        return None
    return d


def _text_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", errors="ignore")).hexdigest()


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for x, y in zip(a, b):
        dot += x * y
        norm_a += x * x
        norm_b += y * y
    denom = math.sqrt(norm_a) * math.sqrt(norm_b)
    if denom <= 0.0:
        return 0.0
    return dot / denom


def _vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{float(v):.8f}" for v in vec) + "]"


def _build_pub_embedding_text(row: dict[str, Any]) -> str:
    parts = [
        str(row.get("title_en") or "").strip(),
        str(row.get("title_th") or "").strip(),
        str(row.get("journal_name") or "").strip(),
        str(row.get("publication_type") or "").strip(),
    ]
    return " | ".join(p for p in parts if p)[:4000]


def _embed_text_gemini(text: str, task_type: str = "RETRIEVAL_DOCUMENT") -> tuple[list[float], str] | None:
    """Call Gemini REST embeddings API without leaking the key in logs/URLs."""
    api_key = _gemini_api_key()
    if not api_key or not text.strip():
        return None

    preferred = _embedding_model_name()
    models_to_try = [preferred]
    for candidate in (DEFAULT_EMBEDDING_MODEL, FALLBACK_EMBEDDING_MODEL):
        if candidate not in models_to_try:
            models_to_try.append(candidate)

    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    for model in models_to_try:
        url = f"{GEMINI_API_BASE}/{model}:embedContent"
        payload = {
            "model": f"models/{model}",
            "content": {"parts": [{"text": text[:4000]}]},
            "taskType": task_type,
        }
        try:
            resp = requests.post(url, headers=headers, json=payload, timeout=12)
            if resp.status_code == 200:
                data = resp.json() or {}
                values = (data.get("embedding") or {}).get("values")
                if isinstance(values, list) and values:
                    return [float(v) for v in values], model
            elif resp.status_code in (401, 403):
                logger.warning("Gemini embedding auth error (HTTP %s) for model %s", resp.status_code, model)
                return None
            else:
                logger.info("Gemini embedding model %s returned HTTP %s", model, resp.status_code)
        except requests.RequestException as exc:
            logger.warning("Gemini embedding request failed for model %s: %s", model, type(exc).__name__)
            return None
    return None


def _count_embeddings(cur) -> int:
    try:
        cur.execute("SELECT COUNT(*) AS c FROM ai_embeddings;")
        row = cur.fetchone()
        return int(row["c"]) if row else 0
    except psycopg2.Error:
        return 0


def _detect_embedding_column_is_vector(cur) -> bool:
    cur.execute(
        """
        SELECT udt_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'ai_embeddings'
          AND column_name = 'embedding';
        """
    )
    row = cur.fetchone()
    return bool(row and str(row["udt_name"]).lower() == "vector")


# ============================================================================
# PUBLIC API
# ============================================================================

def ensure_semantic_tables() -> dict[str, Any]:
    """Safely probe pgvector and idempotently create the `ai_embeddings` table.

    Never fails on standard PostgreSQL images (e.g. `postgres:16-alpine`) without `pgvector`.
    """
    global _TABLE_CHECKED, _PGVECTOR_AVAILABLE, _EMBEDDING_IS_VECTOR

    with _STATE_LOCK:
        pgvector_ok = False
        embeddings_is_vector = False
        embeddings_count = 0

        try:
            with get_db_connection(DATABASE_URL) as conn:
                with conn.cursor() as cur:
                    # 1. Safely probe whether pgvector exists in pg_available_extensions.
                    cur.execute(
                        "SELECT 1 FROM pg_available_extensions WHERE name = 'vector';"
                    )
                    if cur.fetchone():
                        try:
                            cur.execute("SAVEPOINT sp_pgvector;")
                            cur.execute("CREATE EXTENSION IF NOT EXISTS vector;")
                            cur.execute("RELEASE SAVEPOINT sp_pgvector;")
                            pgvector_ok = True
                        except psycopg2.Error as exc:
                            cur.execute("ROLLBACK TO SAVEPOINT sp_pgvector;")
                            logger.info("pgvector available but could not enable extension: %s", exc)
                            pgvector_ok = False

                    # 2. Create ai_embeddings table idempotently.
                    col_type = "vector" if pgvector_ok else "JSONB"
                    cur.execute(
                        f"""
                        CREATE TABLE IF NOT EXISTS ai_embeddings (
                            doc_type VARCHAR(32) NOT NULL,
                            doc_id INT NOT NULL,
                            text_hash VARCHAR(64) NOT NULL,
                            content_preview TEXT,
                            embedding {col_type},
                            model VARCHAR(64),
                            updated_at TIMESTAMPTZ DEFAULT NOW(),
                            PRIMARY KEY (doc_type, doc_id)
                        );
                        """
                    )
                    cur.execute(
                        "CREATE INDEX IF NOT EXISTS idx_ai_embeddings_doc_type ON ai_embeddings(doc_type);"
                    )

                    embeddings_is_vector = _detect_embedding_column_is_vector(cur)
                    embeddings_count = _count_embeddings(cur)
                    conn.commit()
        except Exception as exc:
            logger.warning("Failed to ensure semantic tables: %s", exc)
            return {
                "pgvector_available": False,
                "embeddings_table_ready": False,
                "embeddings_count": 0,
            }

        _PGVECTOR_AVAILABLE = pgvector_ok
        _EMBEDDING_IS_VECTOR = embeddings_is_vector
        _TABLE_CHECKED = True

        return {
            "pgvector_available": pgvector_ok,
            "embeddings_table_ready": True,
            "embeddings_count": embeddings_count,
        }


def get_semantic_status() -> dict[str, Any]:
    """Return non-sensitive status information about semantic & vector retrieval."""
    info = ensure_semantic_tables()
    return {
        "pgvector_available": bool(info.get("pgvector_available")),
        "embeddings_count": int(info.get("embeddings_count") or 0),
        "gemini_embedding_configured": bool(_gemini_api_key()),
        "concept_clusters": len(CONCEPT_EXPANSIONS),
    }


def expand_query_concepts(query: str) -> list[str]:
    """Expand a Thai or English query into unique bilingual academic search terms."""
    norm_full = _normalize_term(query)
    if not norm_full:
        return []

    core_phrase, core_tokens = _extract_core_terms(query)
    expanded: list[str] = []
    seen: set[str] = set()

    def _add(term: str) -> None:
        t = _normalize_term(term)
        if not t or t in seen:
            return
        seen.add(t)
        expanded.append(t)

    # Seed with meaningful user phrase/tokens first (never bloated Thai question wrappers).
    if core_phrase and len(core_phrase) <= 80:
        _add(core_phrase)
    for tok in core_tokens:
        _add(tok)

    # Match relevant clusters against both raw query and cleaned core phrase.
    match_target = f"{norm_full} {core_phrase}".strip()
    matched_clusters: list[str] = []
    for cluster_name, terms in CONCEPT_EXPANSIONS.items():
        if any(_term_matches_text(_normalize_term(term), match_target) for term in terms):
            matched_clusters.append(cluster_name)

    for cluster_name in matched_clusters:
        for term in CONCEPT_EXPANSIONS[cluster_name]:
            _add(term)

    # Fallback if query contained only short punctuation/edge tokens.
    if not expanded and norm_full not in _STOPWORDS:
        _add(norm_full)

    return expanded


def _build_term_sql_condition(column_exprs: list[str], term: str) -> tuple[str, list[str]]:
    """Build a parameterized SQL OR clause for one search term."""
    clauses: list[str] = []
    params: list[str] = []
    if _needs_word_boundary(term):
        pg_pat = r"\m" + _pg_escape_regex(term) + r"\M"
        for col in column_exprs:
            clauses.append(f"COALESCE({col}, '') ~* %s")
            params.append(pg_pat)
    else:
        like_pat = f"%{_escape_like(term)}%"
        for col in column_exprs:
            clauses.append(f"COALESCE({col}, '') ILIKE %s ESCAPE '\\'")
            params.append(like_pat)
    return "(" + " OR ".join(clauses) + ")", params


def _score_record(
    primary_text: str,
    secondary_text: str,
    core_phrase: str,
    core_tokens: list[str],
    expanded_terms: list[str],
) -> tuple[float, str]:
    """Compute interpretable relevance score and best matched term for a DB record."""
    p_low = _normalize_term(primary_text)
    s_low = _normalize_term(secondary_text)
    core_set = set(core_tokens)

    score = 0.0
    best_term = ""
    best_contrib = 0.0

    # 1. Exact full core phrase match (strongest signal)
    if core_phrase and len(core_phrase) >= 2:
        if _term_matches_text(core_phrase, p_low):
            score += 100.0
            best_term = core_phrase
            best_contrib = 100.0
        elif _term_matches_text(core_phrase, s_low):
            score += 60.0
            best_term = core_phrase
            best_contrib = 60.0

    # 2. Individual user core token matches
    for tok in core_tokens:
        if tok == core_phrase:
            continue
        if _term_matches_text(tok, p_low):
            contrib = 40.0
            score += contrib
            if contrib > best_contrib:
                best_contrib = contrib
                best_term = tok
        elif _term_matches_text(tok, s_low):
            contrib = 18.0
            score += contrib
            if contrib > best_contrib:
                best_contrib = contrib
                best_term = tok

    # 3. Concept-expanded bilingual terms (capped so long clusters don't drown exact matches)
    concept_hits = 0
    for term in expanded_terms:
        if term == core_phrase or term in core_set:
            continue
        if concept_hits >= 5:
            break
        phrase_bonus = 10.0 if " " in term else 0.0
        if _term_matches_text(term, p_low):
            contrib = 22.0 + phrase_bonus
            score += contrib
            concept_hits += 1
            if contrib > best_contrib:
                best_contrib = contrib
                best_term = term
        elif _term_matches_text(term, s_low):
            contrib = 10.0 + (phrase_bonus * 0.5)
            score += contrib
            concept_hits += 1
            if contrib > best_contrib:
                best_contrib = contrib
                best_term = term

    return round(score, 2), best_term


def _quartile_rank(q: str | None) -> int:
    mapping = {"Q1": 4, "Q2": 3, "Q3": 2, "Q4": 1}
    return mapping.get((q or "").strip().upper(), 0)


def _fetch_vector_pub_scores(
    cur,
    query_vec: list[float],
    year_ce: int | None,
    dept_name: str | None,
    top_k: int = 40,
) -> dict[int, float]:
    """Return {publication_id: cosine_similarity} above VECTOR_MIN_SIMILARITY."""
    filters: list[str] = ["e.doc_type = 'publication'"]
    params: list[Any] = []
    if year_ce is not None:
        filters.append("EXTRACT(YEAR FROM p.published_date) = %s")
        params.append(year_ce)
    if dept_name:
        filters.append(
            """EXISTS (
                SELECT 1
                FROM publication_departments pd
                JOIN departments d ON d.id = pd.department_id
                WHERE pd.publication_id = p.id AND d.name = %s
            )"""
        )
        params.append(dept_name)

    where_sql = " AND ".join(filters)
    results: dict[int, float] = {}

    if _EMBEDDING_IS_VECTOR:
        vec_lit = _vector_literal(query_vec)
        sql = f"""
            SELECT p.id, (1 - (e.embedding <=> %s::vector)) AS sim
            FROM ai_embeddings e
            JOIN publications p ON p.id = e.doc_id
            WHERE {where_sql} AND e.embedding IS NOT NULL
            ORDER BY e.embedding <=> %s::vector ASC
            LIMIT %s;
        """
        cur.execute(sql, [vec_lit, *params, vec_lit, top_k])
        for row in cur.fetchall():
            sim = float(row["sim"] or 0.0)
            if sim >= VECTOR_MIN_SIMILARITY:
                results[int(row["id"])] = sim
    else:
        sql = f"""
            SELECT p.id, e.embedding
            FROM ai_embeddings e
            JOIN publications p ON p.id = e.doc_id
            WHERE {where_sql} AND e.embedding IS NOT NULL;
        """
        cur.execute(sql, params)
        scored: list[tuple[int, float]] = []
        for row in cur.fetchall():
            raw_vec = row["embedding"]
            if isinstance(raw_vec, str):
                try:
                    raw_vec = json.loads(raw_vec)
                except ValueError:
                    continue
            if not isinstance(raw_vec, list):
                continue
            sim = _cosine_similarity(query_vec, [float(v) for v in raw_vec])
            if sim >= VECTOR_MIN_SIMILARITY:
                scored.append((int(row["id"]), sim))
        scored.sort(key=lambda item: item[1], reverse=True)
        for doc_id, sim in scored[:top_k]:
            results[doc_id] = sim

    return results


def semantic_search(
    query: str,
    year_be: str = "ALL",
    dept_name: str | None = None,
    limit: int = 8,
) -> dict[str, Any]:
    """Search publications and research projects using bilingual concept expansion + optional Gemini vectors."""
    q_raw = (query or "").strip()
    safe_limit = max(1, min(int(limit or 8), 50))
    if not q_raw:
        return {
            "query": q_raw,
            "expanded_terms": [],
            "method": "concept_expanded",
            "publications": [],
            "projects": [],
            "total_pubs": 0,
            "total_projects": 0,
        }

    core_phrase, core_tokens = _extract_core_terms(q_raw)
    expanded_terms = expand_query_concepts(q_raw)
    year_ce = _parse_year_ce(year_be)
    clean_dept = _clean_dept_filter(dept_name)
    method = "concept_expanded"

    if not expanded_terms:
        return {
            "query": q_raw,
            "expanded_terms": [],
            "method": method,
            "publications": [],
            "projects": [],
            "total_pubs": 0,
            "total_projects": 0,
        }

    # Build concept SQL predicates (cap OR clauses cleanly while preserving core & bilingual terms).
    search_terms = expanded_terms[:35]

    pub_or_parts: list[str] = []
    pub_or_params: list[str] = []
    for term in search_terms:
        part_sql, part_params = _build_term_sql_condition(
            ["p.title_en", "p.title_th", "j.journal_name", "p.doi"],
            term,
        )
        pub_or_parts.append(part_sql)
        pub_or_params.extend(part_params)

    proj_or_parts: list[str] = []
    proj_or_params: list[str] = []
    for term in search_terms:
        part_sql, part_params = _build_term_sql_condition(
            ["rp.title_th", "rp.title_en", "rp.project_code"],
            term,
        )
        proj_or_parts.append(part_sql)
        proj_or_params.extend(part_params)

    pub_base_filters: list[str] = []
    pub_base_params: list[Any] = []
    if year_ce is not None:
        pub_base_filters.append("EXTRACT(YEAR FROM p.published_date) = %s")
        pub_base_params.append(year_ce)
    if clean_dept:
        pub_base_filters.append(
            """EXISTS (
                SELECT 1
                FROM publication_departments pd
                JOIN departments d ON d.id = pd.department_id
                WHERE pd.publication_id = p.id AND d.name = %s
            )"""
        )
        pub_base_params.append(clean_dept)

    proj_base_filters: list[str] = []
    proj_base_params: list[Any] = []
    if year_ce is not None:
        proj_base_filters.append("rp.fiscal_year = %s")
        proj_base_params.append(year_ce)
    if clean_dept:
        proj_base_filters.append(
            """EXISTS (
                SELECT 1
                FROM project_researchers pr
                JOIN researchers r ON r.id = pr.researcher_id
                JOIN departments d ON d.id = r.department_id
                WHERE pr.project_id = rp.id AND d.name = %s
            )"""
        )
        proj_base_params.append(clean_dept)

    # Optional Gemini vector cosine similarity when API key + stored embeddings exist.
    vector_scores: dict[int, float] = {}
    if _gemini_api_key():
        info = ensure_semantic_tables()
        if info.get("embeddings_table_ready") and int(info.get("embeddings_count") or 0) > 0:
            embed_res = _embed_text_gemini(q_raw, task_type="RETRIEVAL_QUERY")
            if embed_res is not None:
                query_vec, _ = embed_res
                try:
                    with get_db_connection(DATABASE_URL) as conn:
                        with conn.cursor() as cur:
                            vector_scores = _fetch_vector_pub_scores(
                                cur,
                                query_vec,
                                year_ce,
                                clean_dept,
                                top_k=max(40, safe_limit * 4),
                            )
                    if vector_scores:
                        method = "vector+concept"
                except Exception as exc:
                    logger.warning("Vector similarity lookup failed, using concept fallback: %s", exc)
                    vector_scores = {}

    pub_candidates: dict[int, dict[str, Any]] = {}
    proj_candidates: dict[int, dict[str, Any]] = {}

    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            # --- Publications ---
            pub_where = [*pub_base_filters, "(" + " OR ".join(pub_or_parts) + ")"]
            cur.execute(
                f"""
                SELECT
                    p.id,
                    p.title_en,
                    p.title_th,
                    p.quartile,
                    EXTRACT(YEAR FROM p.published_date)::INT AS year_ce,
                    p.published_date,
                    COALESCE(j.journal_name, '-') AS journal_name,
                    COALESCE(p.doi, '') AS doi
                FROM publications p
                LEFT JOIN journals j ON j.id = p.journal_id
                WHERE {' AND '.join(pub_where)};
                """,
                [*pub_base_params, *pub_or_params],
            )
            for row in cur.fetchall():
                pub_candidates[int(row["id"])] = dict(row)

            # Merge any vector-only publication hits missing from concept ILIKE results.
            missing_vec_ids = [pid for pid in vector_scores if pid not in pub_candidates]
            if missing_vec_ids:
                cur.execute(
                    """
                    SELECT
                        p.id,
                        p.title_en,
                        p.title_th,
                        p.quartile,
                        EXTRACT(YEAR FROM p.published_date)::INT AS year_ce,
                        p.published_date,
                        COALESCE(j.journal_name, '-') AS journal_name,
                        COALESCE(p.doi, '') AS doi
                    FROM publications p
                    LEFT JOIN journals j ON j.id = p.journal_id
                    WHERE p.id = ANY(%s);
                    """,
                    (missing_vec_ids,),
                )
                for row in cur.fetchall():
                    pub_candidates[int(row["id"])] = dict(row)

            # --- Research Projects ---
            proj_where = [*proj_base_filters, "(" + " OR ".join(proj_or_parts) + ")"]
            cur.execute(
                f"""
                SELECT
                    rp.id,
                    rp.project_code,
                    rp.title_th,
                    rp.title_en,
                    rp.fiscal_year,
                    rp.budget,
                    rp.status
                FROM research_projects rp
                WHERE {' AND '.join(proj_where)};
                """,
                [*proj_base_params, *proj_or_params],
            )
            for row in cur.fetchall():
                proj_candidates[int(row["id"])] = dict(row)

    # Score & rank publications
    scored_pubs: list[tuple[tuple[float, int, int, int], dict[str, Any]]] = []
    for pid, row in pub_candidates.items():
        primary = f"{row.get('title_en') or ''} {row.get('title_th') or ''}".strip()
        secondary = f"{row.get('journal_name') or ''} {row.get('doi') or ''}".strip()
        c_score, matched_term = _score_record(
            primary,
            secondary,
            core_phrase,
            core_tokens,
            search_terms,
        )
        vec_sim = vector_scores.get(pid, 0.0)
        total_score = round(c_score + (vec_sim * 100.0 if vec_sim > 0 else 0.0), 2)
        if total_score <= 0.0:
            continue
        if not matched_term and vec_sim > 0:
            matched_term = f"semantic:{vec_sim:.2f}"

        display_title = (row.get("title_en") or row.get("title_th") or "-").strip()
        sort_key = (
            total_score,
            int(row.get("year_ce") or 0),
            _quartile_rank(row.get("quartile")),
            pid,
        )
        scored_pubs.append(
            (
                sort_key,
                {
                    "id": pid,
                    "title": display_title,
                    "quartile": row.get("quartile"),
                    "year_ce": int(row["year_ce"]) if row.get("year_ce") is not None else None,
                    "journal_name": row.get("journal_name") or "-",
                    "matched_term": matched_term,
                    "score": total_score,
                },
            )
        )
    scored_pubs.sort(key=lambda item: item[0], reverse=True)

    # Score & rank projects
    scored_projects: list[tuple[tuple[float, int, int], dict[str, Any]]] = []
    for rid, row in proj_candidates.items():
        primary = f"{row.get('title_th') or ''} {row.get('title_en') or ''}".strip()
        secondary = str(row.get("project_code") or "")
        total_score, matched_term = _score_record(
            primary,
            secondary,
            core_phrase,
            core_tokens,
            search_terms,
        )
        if total_score <= 0.0:
            continue
        budget_val = row.get("budget")
        sort_key = (total_score, int(row.get("fiscal_year") or 0), rid)
        scored_projects.append(
            (
                sort_key,
                {
                    "id": rid,
                    "project_code": row.get("project_code"),
                    "title_th": row.get("title_th") or row.get("title_en") or "-",
                    "fiscal_year": int(row["fiscal_year"]) if row.get("fiscal_year") is not None else None,
                    "budget": round(float(budget_val), 2) if budget_val is not None else None,
                    "status": row.get("status"),
                    "matched_term": matched_term,
                    "score": total_score,
                },
            )
        )
    scored_projects.sort(key=lambda item: item[0], reverse=True)

    return {
        "query": q_raw,
        "expanded_terms": expanded_terms,
        "method": method,
        "publications": [item[1] for item in scored_pubs[:safe_limit]],
        "projects": [item[1] for item in scored_projects[:safe_limit]],
        "total_pubs": len(scored_pubs),
        "total_projects": len(scored_projects),
    }


def sync_embeddings_batch(limit: int = 100) -> dict[str, Any]:
    """Embed up to `limit` unembedded publications via Gemini when GEMINI_API_KEY is set."""
    if not _gemini_api_key():
        return {"synced": 0, "reason": "GEMINI_API_KEY not configured"}

    safe_limit = max(1, min(int(limit or 100), 500))
    table_info = ensure_semantic_tables()
    if not table_info.get("embeddings_table_ready"):
        return {"synced": 0, "reason": "ai_embeddings table unavailable"}

    synced = 0
    skipped = 0
    failed = 0
    active_model = _embedding_model_name()

    with get_db_connection(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    p.id,
                    p.title_en,
                    p.title_th,
                    p.publication_type,
                    COALESCE(j.journal_name, '') AS journal_name,
                    e.text_hash AS existing_hash
                FROM publications p
                LEFT JOIN journals j ON j.id = p.journal_id
                LEFT JOIN ai_embeddings e
                  ON e.doc_type = 'publication' AND e.doc_id = p.id
                WHERE e.doc_id IS NULL
                ORDER BY p.published_date DESC NULLS LAST, p.id DESC
                LIMIT %s;
                """,
                (safe_limit,),
            )
            candidates = [dict(r) for r in cur.fetchall()]

            for row in candidates:
                text = _build_pub_embedding_text(row)
                if not text:
                    skipped += 1
                    continue
                t_hash = _text_hash(text)
                if row.get("existing_hash") == t_hash:
                    skipped += 1
                    continue

                embed_res = _embed_text_gemini(text, task_type="RETRIEVAL_DOCUMENT")
                if embed_res is None:
                    failed += 1
                    # Stop early if API key/network failed on the first call to avoid hanging.
                    if synced == 0 and failed >= 2:
                        break
                    continue

                vec, used_model = embed_res
                active_model = used_model
                preview = text[:300]

                if _EMBEDDING_IS_VECTOR:
                    cur.execute(
                        """
                        INSERT INTO ai_embeddings (doc_type, doc_id, text_hash, content_preview, embedding, model, updated_at)
                        VALUES ('publication', %s, %s, %s, %s::vector, %s, NOW())
                        ON CONFLICT (doc_type, doc_id) DO UPDATE SET
                            text_hash = EXCLUDED.text_hash,
                            content_preview = EXCLUDED.content_preview,
                            embedding = EXCLUDED.embedding,
                            model = EXCLUDED.model,
                            updated_at = NOW();
                        """,
                        (int(row["id"]), t_hash, preview, _vector_literal(vec), used_model),
                    )
                else:
                    cur.execute(
                        """
                        INSERT INTO ai_embeddings (doc_type, doc_id, text_hash, content_preview, embedding, model, updated_at)
                        VALUES ('publication', %s, %s, %s, %s::jsonb, %s, NOW())
                        ON CONFLICT (doc_type, doc_id) DO UPDATE SET
                            text_hash = EXCLUDED.text_hash,
                            content_preview = EXCLUDED.content_preview,
                            embedding = EXCLUDED.embedding,
                            model = EXCLUDED.model,
                            updated_at = NOW();
                        """,
                        (int(row["id"]), t_hash, preview, json.dumps(vec), used_model),
                    )
                synced += 1

            conn.commit()
            total_count = _count_embeddings(cur)

    return {
        "synced": synced,
        "skipped": skipped,
        "failed": failed,
        "model": active_model,
        "pgvector_available": bool(table_info.get("pgvector_available")),
        "embeddings_count": total_count,
    }
