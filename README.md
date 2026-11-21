# PharmacoRAG

**Drug safety answers you can defend.**

PharmacoRAG is an investigation workspace for pharmacovigilance teams. A safety professional asks a question in plain words — *"Is there evidence of severe skin reactions with Tegretol in Indian patients, and what supports or contradicts it?"* — and PharmacoRAG gathers reported cases, published studies, product labels and Indian regulatory actions, weighs what supports and what contradicts the concern, and drafts a brief in which **every statement links to the exact passage or calculation behind it**. People stay in charge: they confirm the plan, review the findings and sign them off.

It is not a case-processing system and it does not make clinical or regulatory decisions.

## What it does

| | |
|---|---|
| **Understands the question** | Recognises Indian brand names (Dolo, Glycomet, Tegretol…), misspellings and generic names; maps plain-language reactions ("severe skin reactions") to the terms actually used in reports, and shows how many reports exist for each, **before anything runs**. |
| **Gathers evidence** | FDA adverse event reports (openFDA), current US product labels (DailyMed), PubMed (Europe PMC as fallback), a curated record of CDSCO/PvPI actions and WHO alerts with links to the official notices, and your organisation's own case data and documents. |
| **Finds disagreement on purpose** | Runs separate searches for studies reporting *no* or weaker association, and always shows supporting, contradicting and inconclusive evidence side by side. Anything set aside is listed with a reason. |
| **Calculates honestly** | Report counts, trends adjusted for reporting volume, seriousness, demographics, reporting odds ratio and proportional reporting ratio with 95% ranges, small-number suppression, duplicate and publicity-effect warnings, and whether the reaction is in the label. Every figure shows its method and inputs and is calculated by tested code, never by the writing assistant. |
| **Checks every statement** | Figures must appear in the cited source; cited sources must exist; overstatement ("causes", "proves", "safe") is reworded; each statement is checked for whether its sources really say it. Unsupported statements are removed and listed; uncertain ones are flagged for the reviewer. |
| **Human review and sign-off** | Review queue, reviewer assignment, comments on statements, figures and sources, mentions, approve / request changes / return / reject with reasons. The owner of an investigation can never approve it. AI-drafted and human-written text stay distinguishable across versions. |
| **Reproducible and auditable** | Every run stores its plan, sources, passages with fingerprints, figures and method versions. Re-running shows exactly what changed. A tamper-evident activity log records every action. Downloads: PDF, editable Word, and the complete investigation record. |
| **Watchlist** | Re-check a question automatically every day/week/month and get notified when new reports, studies or regulatory actions change the picture. |
| **Organisations and access** | Separate, isolated organisation workspaces; roles (organisation admin, safety lead, investigator, medical reviewer, auditor, viewer) plus custom roles; teams; investigation-level sharing; invitations; two-step sign-in; session management. |
| **Your data** | Upload CSV/Excel case exports with automatic column matching, validation, duplicate and missing-field reports and versioning. Personal details are hidden automatically, case numbers are replaced by private codes and descriptions are encrypted. Upload PDFs or text documents to your private library. |

## Running it

Requirements: **Node.js 20 or newer**. Nothing else is needed for a trial — the server includes its own database.

```bash
# 1. Server
cd server
npm install
cp .env.example .env          # optional: add NEBIUS_API_KEY
npm run seed                  # optional: demo organisation with one account per role
npm start                     # http://localhost:4000

# 2. Web app (second terminal)
cd web
npm install
npm run dev                   # http://localhost:5173
```

Demo accounts created by `npm run seed` (password `Demo-Safety-2026`): `admin@`, `lead@`, `investigator@`, `reviewer@`, `auditor@`, `viewer@example.com`. Or create your own workspace from the sign-up page.

A fictional case export to try uploads is in `server/sample-data/example-case-export.csv`.

> Run `npm run seed` while the server is stopped — the built-in database allows one process at a time (a lock prevents accidents).

### Single service / production

`npm run build` in `web/` and the server serves the built app itself on port 4000. For production use PostgreSQL 16 with pgvector:

```bash
# .env next to docker-compose.yml: POSTGRES_PASSWORD, SESSION_SECRET, DATA_ENCRYPTION_KEY, PSEUDONYM_KEY, NEBIUS_API_KEY
docker compose up -d          # http://localhost:4000
```

### Tests

```bash
cd server && npm test         # statistics, statement checking, permissions, privacy, organisation isolation, audit tamper detection
```

## Services and cost

| Service | Use | Cost |
|---|---|---|
| Nebius AI Studio / Token Factory | Question interpretation, evidence weighing, brief drafting, statement checking (fast and strong model tiers with automatic fallback) | Paid per use — the only paid component. Estimated cost is shown per organisation under *Usage*. |
| openFDA (FAERS, drug labels) | Case counts, patterns, labels | Free, no account. Optional free key raises daily limits. |
| PubMed, Europe PMC | Literature | Free, no account |
| NLM RxNorm | Drug name recognition | Free, no account |
| Local search model (BAAI bge-small, open source) | Meaning-based search, runs on the server | Free |
| PostgreSQL + pgvector / built-in PGlite | Storage and search | Free, open source |

Without a Nebius key PharmacoRAG still works: briefs are built from the figures and source passages and checked by fixed rules, and the interface says so.

## Project layout

```
server/    API, investigation steps, analytics, sources, permissions, exports, tests
web/       React web app
docs/      DECISIONS.md — what was verified, corrected or left out from the planning documents
```

The original prototype is preserved in git history on the `main` branch.
