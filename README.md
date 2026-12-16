# Applied Science Research and Publication Management System

ระบบบริหารจัดการงานวิจัยและผลงานตีพิมพ์ คณะวิทยาศาสตร์ประยุกต์ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ (มจพ.)

## Project Structure

```text
.
├── frontend/                   # Next.js 16 (TypeScript + Tailwind CSS 4) Web Application
│   ├── app/
│   │   ├── components/         # Shared UI components (Navbar, Footer)
│   │   ├── dashboard/          # Executive analytics dashboard (/dashboard)
│   │   ├── projects/           # Research grants & tracking (/projects)
│   │   ├── records/            # Publications CRUD, filters & export (/records)
│   │   ├── researchers/        # Faculty researchers directory (/researchers)
│   │   ├── upload/             # Excel batch upload UI (/upload)
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx            # Portal homepage & Plan KPI targets (/)
│   ├── lib/
│   │   └── api.ts              # Centralized API client config
│   └── public/                 # Faculty crest, campus banner, Excel template
│
├── backend/                    # Python REST API, PostgreSQL schema & Excel importer
│   ├── main.py                 # API server (port 5000)
│   ├── database.py             # PostgreSQL schema & initialization
│   ├── research_importer.py    # Idempotent workbook importer for kmutnb_data/
│   ├── docker-compose.yml      # PostgreSQL 16 + pgAdmin 4
│   ├── requirements.txt        # Python dependencies
│   ├── .env.example            # Environment variable template
│   ├── scripts/                # Maintenance scripts (reset_db.py, create_template.py)
│   └── tests/                  # API integration test script
│
└── kmutnb_data/                # Official reference datasets & project specifications
    ├── docs/                   # DATA.txt, Flow.png, ขอบเขตงานรายละเอียดงาน.pdf, เล่มปริญญานิพนธ์ (.pdf)
    ├── ข้อมูลหลัก/              # Faculty staff, publishers, Plan KPI workbook
    ├── ทุนวิจัยภายใน/           # KMUTNB internal grants (2567–2569) & faculty grants (2555–2569)
    ├── ทุนวิจัยภายนอก/          # External grants (2567–2569)
    ├── บทความวารสาร/            # Journal publications (2565–2569)
    └── บทความประชุมวิชาการ/      # Conference proceedings (2565–2569)
```

## Quick Start

### 1. Start PostgreSQL
```powershell
cd backend
docker compose up -d
```

### 2. Import All Reference Datasets (`kmutnb_data/`)
```powershell
pip install -r backend/requirements.txt
python backend/research_importer.py --reset
```

### 3. Start Backend API (`http://localhost:5000`)
```powershell
python backend/main.py
```

### 4. Start Frontend (`http://localhost:3000`)
```powershell
cd frontend
npm install
npm run dev
```
