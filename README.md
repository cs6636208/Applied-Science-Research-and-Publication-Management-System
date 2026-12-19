# Applied Science Research and Publication Management System

**ระบบบริหารจัดการงานวิจัยและผลงานตีพิมพ์ คณะวิทยาศาสตร์ประยุกต์**  
มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ (มจพ. / KMUTNB)

![Next.js](https://img.shields.io/badge/Next.js-16.3-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-3.0-000000?logo=flask&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

> เว็บแอปพลิเคชันส่วนกลางสำหรับรวบรวม ตรวจสอบ สืบค้น และวิเคราะห์ข้อมูล **โครงการทุนวิจัย ผลงานตีพิมพ์ (`Paper_Scopus`) ทำเนียบนักวิจัย และตัวชี้วัดตามแผนปฏิบัติราชการ (KPI 3.1–3.3)** ของคณะวิทยาศาสตร์ประยุกต์ มจพ. เพื่อลดปัญหาข้อมูลกระจัดกระจายและซ้ำซ้อนจากไฟล์ Excel หลายแหล่ง

---

## สารบัญ

- [ปัญหาและแนวทางการแก้ไข](#ปัญหาและแนวทางการแก้ไข)
- [ภาพรวมข้อมูลจริงในระบบ](#ภาพรวมข้อมูลจริงในระบบ)
- [จุดเด่นทางวิศวกรรม (Engineering Highlights)](#จุดเด่นทางวิศวกรรม-engineering-highlights)
- [สถาปัตยกรรมระบบ (System Architecture)](#สถาปัตยกรรมระบบ-system-architecture)
- [สถานะการพัฒนาตามขอบเขตงาน](#สถานะการพัฒนาตามขอบเขตงาน)
- [Tech Stack](#tech-stack)
- [โครงสร้างโปรเจ็กต์](#โครงสร้างโปรเจ็กต์)
- [เริ่มต้นใช้งาน (Quick Start)](#เริ่มต้นใช้งาน-quick-start)
- [API Endpoints หลัก](#api-endpoints-หลัก)
- [ตัวอย่างหน้าจอระบบ](#ตัวอย่างหน้าจอระบบ)
- [คณะผู้จัดทำ](#คณะผู้จัดทำ)

---

## ปัญหาและแนวทางการแก้ไข

| ปัญหาเดิม (As-Is) | แนวทางของระบบนี้ (To-Be) |
| :--- | :--- |
| ข้อมูลทุนวิจัยและผลงานตีพิมพ์แยกเก็บในไฟล์ Excel หลายไฟล์/หลายชีต | รวบรวมเข้าสู่ฐานข้อมูลกลาง **PostgreSQL 16** พร้อมระบบนำเข้าอัตโนมัติและป้องกันข้อมูลซ้ำ |
| ชื่อภาควิชาและชื่อนักวิจัยสะกดไม่ตรงกัน เกิดข้อมูลซ้ำและรวมยอดผิดพลาด | กำหนดมาตรฐาน **8 หน่วยงานทางการ** พร้อมระบบ **Thai Fuzzy Matching, Alias และ Merge** |
| ติดตามโครงการใกล้ครบกำหนดหรือขอขยายเวลาทำได้ยาก | คำนวณรอบปีงบประมาณ (`1 ต.ค. – 30 ก.ย.`) และแจ้งเตือนรายการเลยกำหนด/ขยายเวลาอัตโนมัติ |
| การสรุปยอดและจัดทำไฟล์ส่งฝ่ายแผนงาน (KPI 3.1–3.3) ใช้เวลานาน | แดชบอร์ดสถิติเชิงโต้ตอบพร้อม **ส่งออก Excel/CSV** ตามรูปแบบนำส่งงานแผนได้ทันที |

---

## ภาพรวมข้อมูลจริงในระบบ

ตัวเลขจากการนำเข้าชุดข้อมูลอ้างอิงใน `kmutnb_data/` (ตรวจสอบแล้วไม่พบ Error ระหว่างนำเข้า):

| รายการข้อมูล | จำนวน | รายละเอียด |
| :--- | ---: | :--- |
| **ผลงานตีพิมพ์ (`publications`)** | **1,672** | บทความวารสาร (`Publication`) และประชุมวิชาการ (`Proceeding` / `Book Chapter`) |
| **โครงการทุนวิจัย (`research_projects`)** | **671** | ทุนภายใน 7 ประเภท (`FF`, `New`, `Know`, `Basic`, `PHD`, `PostDoc`, ทุนคณะฯ) และทุนภายนอก |
| **งบประมาณวิจัยสะสม** | **161.31 ล้านบาท** | คำนวณรวมจากโครงการทุนวิจัยที่ผ่านการตรวจสอบ |
| **หน่วยงาน / ภาควิชา (`departments`)** | **8** | `MA`, `IC`, `BT`, `IMI`, `CS`, `AS`, `AFET` และ `DO` ตามไฟล์บุคลากรคณะฯ |
| **บุคลากรปัจจุบัน (`is_current_staff`)** | **265** | จากฐานรายชื่อนักวิจัยรวมทั้งภายในและภายนอก **2,429** รายชื่อ |
| **วารสาร / แหล่งตีพิมพ์ (`journals`)** | **589** | พร้อมข้อมูลระดับ Quartile และ Percentile |
| **สำนักพิมพ์ (`publishers`)** | **167** | รองรับการจำแนกในประเทศ/ต่างประเทศ *(รอไฟล์ส่วนในประเทศเพิ่มเติม)* |
| **หน่วยวิจัย (`research_units`)** | **83** | จัดเก็บในฐานข้อมูลกลางพร้อมสำหรับขยายหน้าแสดงผล |

---

## จุดเด่นทางวิศวกรรม (Engineering Highlights)

1. **Unified Smart Excel Importer** (`backend/research_importer.py`)
   - จำแนกประเภทไฟล์อัตโนมัติจาก Header, ชื่อชีต และชื่อไฟล์ (ทุนภายใน/ภายนอก, บทความวารสาร/ประชุมวิชาการ, บุคลากร, สำนักพิมพ์, หน่วยวิจัย)
   - ป้องกันข้อมูลซ้ำด้วย **SHA-256 file & row fingerprinting** พร้อมคัดกรองแถวตารางสรุปปลอมออกจากฐานข้อมูล
   - จับคู่ชื่อนักวิจัยไทยอัจฉริยะ (`thai_fuzzy_key`, `split_prefix_and_name`) และเก็บชื่อเดิม/ตัวสะกดต่างในตาราง `researcher_aliases`
   - เก็บข้อมูลคอลัมน์ต้นฉบับจาก Excel (`import_rows.raw_data` JSONB) เพื่อให้ผู้ใช้คลิกตรวจย้อนกลับได้ทุกโครงการและบทความ

2. **Hybrid Instant Search Engine (< 1 ms)** (`backend/search_engine.py`, `frontend/lib/dataCache.ts`)
   - ผสาน **Inverted Token Index + Character Trigram (3-gram) + Prefix Trie** ร่วมกับ **PostgreSQL `pg_trgm` GIN Indexes**
   - รองรับทั้งคำภาษาไทยที่ไม่เว้นวรรค รหัสสัญญา รหัส DOI ชื่อนักวิจัย และจัดอันดับตามความเกี่ยวข้อง (Field-Weighted Relevance Scoring)
   - ใช้ Client-Side Pre-Warmed Index ร่วมกับ **SWR In-Memory Cache & Hover Prefetching** ทำให้การค้นหาและสลับเมนูตอบสนองทันที

3. **Live Synchronization Layer** (`backend/realtime.py`, `RealtimeProvider.tsx`)
   - กระจายเหตุการณ์เมื่อมีการเพิ่ม/แก้ไข/ลบ/นำเข้าข้อมูลผ่าน **Server-Sent Events (SSE)** พร้อม `Last-Event-ID` replay และ **DB Change Watcher**
   - ซิงก์ข้ามแท็บด้วย `BroadcastChannel` และรีเฟรชข้อมูลเฉพาะส่วนแบบไม่กระพริบหน้าจอ พร้อมระบบ Auto-Recovery เมื่อเชื่อมต่อใหม่

4. **Grant Classification & Extension Deadline Engine** (`backend/main.py`)
   - จำแนกทุนวิจัยครบ 7 ประเภททุนภายใน และ 3 กลุ่มทุนภายนอก พร้อมหน้าข้อมูลแหล่งทุนและลิงก์ไปยังเว็บไซต์หน่วยงานผู้ให้ทุน
   - คำนวณวันครบกำหนดตามรอบสัญญาปีงบประมาณไทย (`1 ต.ค. – 30 ก.ย.`) รองรับการบันทึกขอขยายระยะเวลาโครงการ (`project_extensions`) และแจ้งเตือนเลยกำหนดชัดเจน

---

## สถาปัตยกรรมระบบ (System Architecture)

```mermaid
flowchart LR
    XL["Excel Workbooks<br/>(kmutnb_data / Upload)"] --> IMP["Smart Importer<br/>(research_importer.py)"]
    IMP --> DB[("PostgreSQL 16<br/>+ pg_trgm GIN Index")]

    DB <--> API["Flask REST API<br/>(main.py)"]
    API --- SRCH["Hybrid Search Engine<br/>(Inverted + Trigram + Trie)"]
    API --- SSE["SSE Broker & DB Watcher<br/>(realtime.py)"]

    API <--> FE["Next.js 16 Frontend<br/>(React 19 + TypeScript)"]
    SSE -. "Auto-Sync Events" .-> FE
    FE --- CACHE["SWR Cache &<br/>Client Search Index"]
```

---

## สถานะการพัฒนาตามขอบเขตงาน

อ้างอิงตามเล่มปริญญานิพนธ์ (`UC-01` – `UC-23`) และเอกสารขอบเขตงาน:

### ✅ พัฒนาแล้ว / พร้อมสาธิต
- [x] **ฐานข้อมูลกลางและนำเข้า Excel อัจฉริยะ** (`1,672` ผลงาน, `671` โครงการ, `8` หน่วยงานทางการ) + ดูคอลัมน์ต้นฉบับ Excel
- [x] **หน้าแดชบอร์ดสถิติ (`UC-02`, `UC-06`)** — กราฟแนวโน้มวารสาร/ประชุมซ้อนเส้น Q1, กราฟโครงการ/งบประมาณ, Quartile Donut, สถานะสัญญา, ตารางเปรียบเทียบ 8 ภาควิชา, Top Researchers / Top Journals / Top SDGs และตัวกรองรายปี/รายภาควิชา
- [x] **ทะเบียนผลงานตีพิมพ์ (`UC-05`, `UC-16`)** — CRUD ครบ, กรองตาม Quartile / SDG / ภาควิชา / `สังกัดคณะอื่น` / `ไม่มีข้อมูลผู้วิจัยภายใน`, ส่งออก Excel & CSV
- [x] **ทะเบียนทุนและโครงการวิจัย (`UC-15` บางส่วน, `UC-19`)** — จำแนก 7 ทุนภายใน + ทุนภายนอก, หน้าข้อมูลแหล่งทุนพร้อมลิงก์ต้นทาง, บันทึกขอขยายเวลาและแจ้งเตือนเลยกำหนด
- [x] **ทำเนียบคณาจารย์และนักวิจัย (`UC-23` บางส่วน)** — CRUD นักวิจัย, จัดการชื่อเดิม/ตัวสะกดต่าง (`researcher_aliases`), และยุบรวมรายชื่อซ้ำ (`Merge`)
- [x] **KPI 3.1–3.3 & ส่งออกไฟล์งานแผน (`UC-07`, `UC-21`)** — กำหนดเป้าหมาย KPI รายปี และส่งออกไฟล์ Excel ตามรูปแบบฝ่ายแผนงาน
- [x] **ระบบสืบค้นความเร็วสูง & อัปเดตข้อมูลอัตโนมัติ** — Hybrid Search + SWR Cache + SSE

### 🚧 อยู่ระหว่างพัฒนาตามแผนงาน (Roadmap)
- [ ] **ระบบเข้าสู่ระบบและสิทธิ์ 5 บทบาท (`UC-01`, `UC-22`)** — `Super Admin`, `Admin`, `นักวิจัย`, `ผู้บริหารคณะ`, `เจ้าหน้าที่ (DO)` พร้อมหน้า `/login` และ `/admin/users`
- [ ] **Workflow ติดตามทุนวิจัย 4 ขั้นตอนเต็ม (`UC-08`–`UC-18`)** — CRUD โครงการ, บันทึกเบิกงบประมาณ, รายงานความก้าวหน้า, แนบไฟล์ PDF และอนุมัติ/ประเมินให้คะแนนโครงการ
- [ ] **ระบบแจ้งเตือนและปฏิทินกิจกรรม (`UC-20`)** — กระดิ่งแจ้งเตือนในเว็บ, Email (SMTP ล่วงหน้า 3 เดือน / ซ้ำ 6 เดือน), LINE Messaging API และปฏิทินบน `/dashboard`
- [ ] **AI Assistant in Business Intelligence (`UC-04`)** — ถาม-ตอบข้อมูลจริงจากฐานข้อมูลแบบ RAG (Google Gemini API) รองรับข้อความ/เสียง สำหรับ `Super Admin` และ `ผู้บริหารคณะ`
- [ ] **ส่วนต่อขยายเพิ่มเติม** — หน้าแสดงหน่วยวิจัย (`research_units` 83 แห่ง), Template Export งานประกันคุณภาพ (QA), Semantic Search/NLP, การจำกัด `CORS`/Production WSGI และชุด Automated Tests

---

## Tech Stack

| ชั้นระบบ (Layer) | เทคโนโลยี |
| :--- | :--- |
| **Frontend** | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5, Tailwind CSS 4, Lucide React, Custom Interactive SVG Charts |
| **Backend** | Python 3.13, Flask 3, Flask-CORS, Werkzeug, python-dotenv |
| **Data Pipeline** | pandas, openpyxl, SHA-256 Deduplication, Thai Fuzzy Name Matching |
| **Search & Sync** | Custom Hybrid Search (Inverted Index + Character Trigram + Prefix Trie), PostgreSQL `pg_trgm`, Server-Sent Events (SSE) |
| **Database & Infra** | PostgreSQL 16 (Docker Compose), pgAdmin 4 |

---

## โครงสร้างโปรเจ็กต์

```text
.
├── frontend/                           # Next.js 16 Web Application (Port 3000)
│   ├── app/
│   │   ├── components/                 # Navbar, Footer, RealtimeProvider, InstantSearchModal
│   │   ├── dashboard/                  # แดชบอร์ดสถิติ & KPI 3.1–3.3 (+ components/BiCharts.tsx)
│   │   ├── projects/                   # ทะเบียนทุนวิจัย ข้อมูลแหล่งทุน & ขอขยายเวลา
│   │   ├── records/                    # ทะเบียนผลงานตีพิมพ์ CRUD ตัวกรอง & Export
│   │   ├── researchers/                # ทำเนียบนักวิจัย CRUD Alias & Merge
│   │   ├── upload/                     # Unified Smart Excel Uploader
│   │   ├── globals.css                 # Theme & Institutional Elevation Tokens
│   │   ├── layout.tsx
│   │   └── page.tsx                    # หน้าแรก Hero Banner, KPI Targets & ทางลัด
│   ├── lib/
│   │   ├── api.ts                      # Centralized API URL helper
│   │   └── dataCache.ts                # SWR Cache, Prefetching & Client Search Engine
│   └── public/                         # ตราคณะ ภาพแบนเนอร์ มจพ. และไฟล์ Template
│
├── backend/                            # Flask REST API & Data Pipeline (Port 5000)
│   ├── main.py                         # REST API Endpoints & Business Logic
│   ├── database.py                     # PostgreSQL Schema, Migrations & pg_trgm Indexes
│   ├── research_importer.py            # Unified Idempotent Excel Importer
│   ├── search_engine.py                # Hybrid Instant Search Engine
│   ├── realtime.py                     # SSE Broker & DB Change Watcher
│   ├── docker-compose.yml              # PostgreSQL 16 + pgAdmin 4
│   ├── requirements.txt
│   ├── .env.example
│   ├── scripts/                        # create_template.py, reset_db.py
│   └── tests/                          # test_crud_export.py
│
└── kmutnb_data/                        # ชุดข้อมูลอ้างอิงและเอกสารโครงงาน
    ├── docs/                           # เล่มปริญญานิพนธ์, ขอบเขตงาน, DATA.txt, Flow.png
    ├── ข้อมูลหลัก/                      # รายชื่อบุคลากร, สำนักพิมพ์, หน่วยวิจัย
    ├── ทุนวิจัยภายใน/                   # ทุน มจพ. (2567–2569) และทุนคณะฯ (2555–2569)
    ├── ทุนวิจัยภายนอก/                  # ทุนภายนอก (2567–2569)
    ├── บทความวารสาร/                    # Journal Publications (2565–2569)
    └── บทความประชุมวิชาการ/              # Conference Proceedings (2565–2569)
```

---

## เริ่มต้นใช้งาน (Quick Start)

### 1. ตั้งค่า Environment Variables
คัดลอกไฟล์ตัวอย่างแล้วปรับค่าให้ตรงกับเครื่องของคุณ (`backend/.env` จะไม่ถูก Commit ขึ้น Git):
```powershell
Copy-Item backend\.env.example backend\.env
```

### 2. เปิดฐานข้อมูล PostgreSQL ด้วย Docker Compose
```powershell
cd backend
docker compose up -d
cd ..
```

### 3. ติดตั้ง Dependencies และนำเข้าชุดข้อมูลทั้งหมด
```powershell
pip install -r backend/requirements.txt
python backend/research_importer.py --reset
```
> **หมายเหตุ:** คำสั่ง `--reset` จะล้างและสร้างข้อมูลตารางจากโฟลเดอร์ `kmutnb_data/` ใหม่ทั้งหมด เหมาะสำหรับการตั้งต้นระบบครั้งแรก

### 4. รัน Backend API (`http://localhost:5000`)
```powershell
python backend/main.py
```
ตรวจสอบสถานะได้ที่ `http://localhost:5000/api/health`

### 5. รัน Frontend Web Application (`http://localhost:3000`)
เปิด Terminal ใหม่แล้วรัน:
```powershell
cd frontend
npm install
npm run dev
```

---

## API Endpoints หลัก

| หมวด | Method | Endpoint | คำอธิบาย |
| :--- | :--- | :--- | :--- |
| **System** | `GET` | `/api/health`, `/api/realtime/status` | ตรวจสถานะเซิร์ฟเวอร์และ SSE |
| **Search & Sync** | `GET` | `/api/search/instant`, `/api/search/index`, `/api/events/stream` | สืบค้นความเร็วสูงและช่องทาง SSE อัปเดตข้อมูลอัตโนมัติ |
| **Publications** | `GET/POST/PUT/DELETE` | `/api/publications`, `/api/publications/<id>`, `/api/publications/export` | จัดการผลงานตีพิมพ์ กรอง (`UNASSIGNED`, `OTHER_FACULTY`, `NO_INTERNAL`) และส่งออก XLSX/CSV |
| **Projects** | `GET/POST` | `/api/projects`, `/api/projects/<id>`, `/api/projects/<id>/extensions`, `/api/funding-sources` | สืบค้นโครงการ ข้อมูลแหล่งทุน และบันทึกขอขยายเวลา |
| **Researchers** | `GET/POST/PUT/DELETE` | `/api/researchers`, `/api/researchers/merge`, `/api/researchers/<id>/aliases` | จัดการนักวิจัย ยุบรวมรายชื่อซ้ำ และจัดการ Alias |
| **Dashboard & KPI** | `GET/POST` | `/api/stats`, `/api/dashboard/analytics`, `/api/kpi/stats`, `/api/kpi/targets`, `/api/kpi/report`, `/api/kpi/export` | สถิติภาพรวม เป้าหมาย KPI 3.1–3.3 และส่งออกไฟล์ส่งงานแผน |
| **Upload & Master** | `POST/GET` | `/api/upload`, `/api/departments`, `/api/journals`, `/api/sdg-goals` | อัปโหลดไฟล์ Excel แบบตรวจจับอัตโนมัติ และข้อมูลอ้างอิง |

---

## ตัวอย่างหน้าจอระบบ

> *สามารถเพิ่มภาพหน้าจอลงใน `docs/screenshots/` แล้วนำลิงก์มาแสดงในส่วนนี้เพื่อใช้ประกอบการนำเสนอและ Portfolio*

| หน้าแรก (Portal & KPI) | แดชบอร์ดวิเคราะห์สถิติ (`/dashboard`) |
| :---: | :---: |
| *วางภาพ `docs/screenshots/home.png`* | *วางภาพ `docs/screenshots/dashboard.png`* |

| ทะเบียนผลงานตีพิมพ์ (`/records`) | ทะเบียนทุนและโครงการวิจัย (`/projects`) |
| :---: | :---: |
| *วางภาพ `docs/screenshots/records.png`* | *วางภาพ `docs/screenshots/projects.png`* |

---

## คณะผู้จัดทำ

โครงงานพิเศษ **คณะวิทยาศาสตร์ประยุกต์ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ (KMUTNB)**

- **ผู้พัฒนา:** *(เติมชื่อ–สกุล และรหัสนักศึกษาสมาชิกในทีม)*
- **อาจารย์ที่ปรึกษา:** *(เติมชื่ออาจารย์ที่ปรึกษา)*
- **หน่วยงานผู้ใช้งาน:** ส่วนงานวิจัย สำนักงานคณบดี คณะวิทยาศาสตร์ประยุกต์ มจพ.
