# PharmacoRAG

**Drug safety answers you can defend.**

> **Agent Stack 48 submission.** Main track: **Track 01: Specialized AI Agents** (pharmacovigilance). It also works as a **Track 02 toolkit** (an MCP server plus an A2A agent that other agents can call) and fits the **Human+Tech Week** challenge (*Healthspan & Human Well-Being*, *Human+AI Collaboration & Trust*). Sponsor technology used: **Wellknown** (A2A Agent Card, live agent directory, listing script), **Sandcovery** (isolated re-calculation of every statistic), **Google Gemini** (optional language model) and **MCP**.

PharmacoRAG is an investigation workspace for pharmacovigilance teams. A safety professional asks a question in plain words, for example *"Is there evidence of severe skin reactions with Tegretol in Indian patients, and what supports or contradicts it?"*. PharmacoRAG gathers reported cases, published studies, product labels and Indian regulatory actions. It weighs what supports the concern against what contradicts it, and drafts a brief in which **every statement links to the exact passage or calculation behind it**. People stay in charge: they confirm the plan, review the findings and sign them off.

It is not a case-processing system, and it does not make clinical or regulatory decisions.

---

## Why this matters

- **The problem is big.** Adverse drug reactions are a leading cause of hospital admissions. India's Pharmacovigilance Programme (PvPI) has received more than a million reports, and safety teams have to judge signals against FAERS, the literature, labels and regulatory notices.
- **Today this work is manual.** It takes days of searching across disconnected sources, by hand, for every question. Generic AI chat makes up figures and citations, and a regulator cannot accept that.
- **What PharmacoRAG changes.** A defensible first brief arrives in minutes instead of days. Every figure is calculated by tested code and then **re-calculated independently**. Every sentence is checked against its source. Evidence *against* the association is searched for on purpose. A person decides.

## How it maps to Agent Stack 48

| Pillar | In PharmacoRAG |
|---|---|
| **01 Reason: plan the work** | Interprets the question (Indian brand names, misspellings, plain-language reactions) and maps it to the reaction terms actually used in reports, with report counts. A person sees and confirms the plan **before anything runs**. |
| **02 Connect: use tools and systems** | openFDA (FAERS and labels), PubMed and Europe PMC, PubMed Central full text, NLM RxNorm, curated CDSCO/PvPI/WHO actions, your own case data, **Sandcovery** sandboxes and the **Wellknown** index. Exposed in turn as an **MCP server** and an **A2A agent**. |
| **03 Act: move the task forward** | A team of **ten specialist agents** run by a coordinator: case analyst, literature & label scout, counter-evidence agent, full-text reader, statistician, **reproducibility auditor**, evidence assessor, writer, fact-checker and safety reviewer. A follow-up agent answers questions afterwards. |
| **04 Prove: return a real outcome** | A signed-off brief (PDF or Word), the complete investigation record, a tamper-evident activity log, run fingerprints and an independent re-calculation of every ratio. |

## What's new for Agent Stack 48

| | |
|---|---|
| **MCP server** (`POST /mcp`, Streamable HTTP) | Ten tools. Seven are public: `screen_signal`, `map_reaction_terms`, `resolve_medicine`, `search_literature` (with a **counter-evidence** focus), `label_warnings`, `india_regulatory_actions` and `compute_disproportionality`. Three need an agent token: `list_investigations`, `get_brief` and `propose_investigation`. There is also a `signal_review` prompt. Any MCP client can use it: Claude Desktop, Claude Code, IDEs and agent frameworks. |
| **A2A agent** (`POST /a2a`) and **Agent Card** (`/.well-known/agent-card.json`) | Other agents can discover PharmacoRAG and call it with `message/send`, for example `screen: carbamazepine \| Stevens-Johnson syndrome`. The card is shaped for crawling by agent directories such as **Wellknown**. `npm run wellknown:submit` lists PharmacoRAG there, and `/.well-known/wellknown-verify.txt` supports claiming the listing. |
| **Reproducibility auditor** (10th agent, uses **Sandcovery**) | A second, independent implementation (Python, standard library only) re-calculates every reporting odds ratio, proportional reporting ratio, 95% range and chi-squared value inside an isolated, short-lived Sandcovery sandbox. It then compares its results with the statistician's figures. A mismatch is shown to the reviewer as a data-quality warning, and figures are never silently changed. Without a key, the server's own Python is used and labelled "not isolated". |
| **Agent access tokens** (human in the loop) | A person creates a scoped token (`read`, `propose`) under *Account → Agent access*. An outside agent can then read briefs and **propose** a draft investigation. Only a person can confirm the plan, run it, edit, review or approve. Tokens never exceed the creator's role, stay inside their organisation, expire, can be revoked, and are recorded in the audit log ("proposed by agent …"). |
| **Agent directory** (uses **Wellknown**) | The Sources page shows related agents and MCP servers from the live Wellknown index, so a safety team can see what else could extend their work. |
| **Google Gemini** | Optional language model through Gemini's OpenAI-compatible endpoint, using a free key from Google AI Studio. Nebius stays the default when its key is set. The model never calculates figures. |
| **Customisable reports and charts** (Reports page) | Sixteen charts, figures and tables people combine into their own reports: a forest plot of signal strength across investigations, evidence for and against, checking and re-calculation, review turnaround, workload, recorded activity, agent runs and cost. Each role starts from its own layout (safety lead, investigator, medical reviewer, auditor, admin, viewer). Reports can be saved and shared with the organisation. **Customisable downloads:** choose PDF (forest plot, bars and headline tiles), Excel (a sheet per section, numbers kept as numbers), CSV or JSON; pick the sections, whether to include descriptions, method notes, charts and tables, the page orientation and the file name. Figures are always calculated within the viewer's own permissions, so a shared report never shows anyone more than their role allows. |
| **Customisable brief downloads** | PDF or Word briefs with the optional parts a reader needs (key figures, data-quality notes, sources searched, evidence with or without quoted passages, sources set aside, removed statements, review history). The assessment, every finding with its citations, the checking summary and the run fingerprint are always kept. Evidence is all or nothing, so contradicting evidence can never be dropped on its own, and anything left out is named on the first page. Every download is logged with the SHA-256 of the file's exact bytes, so `shasum -a 256` on a file proves which download it was. |

### Connect an agent in one line

```bash
# Claude Code: public tools, no account needed
claude mcp add --transport http pharmacorag https://YOUR-HOST/mcp

# with an agent token (Account → Agent access) for workspace tools
claude mcp add --transport http pharmacorag https://YOUR-HOST/mcp --header "Authorization: Bearer prag_…"

# any A2A client
curl -s https://YOUR-HOST/a2a -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":"1","method":"message/send",
  "params":{"message":{"role":"user","messageId":"m1","parts":[{"kind":"text","text":"screen: nimesulide | liver injury"}]}}}'

# browse and try the tools interactively
npx -y @modelcontextprotocol/inspector   # transport "Streamable HTTP", URL https://YOUR-HOST/mcp
```

The result below is a real one from the live sources (10 Dec 2026). `screen_signal` for **Tegretol + "severe skin reactions"** resolves the brand to carbamazepine and maps the reaction to its reported terms. It finds **3,227** FAERS reports, a reporting odds ratio of **13.35 (95% range 12.88–13.84)** and a proportional reporting ratio of **12.78 (12.34–13.22)**, which meets the Evans screening criteria. Both ratios were reproduced exactly by the independent implementation, and the result carries data-quality notes and caveats.

## Architecture

```mermaid
flowchart LR
  subgraph People
    U[Safety professional]:::p
    R[Medical reviewer]:::p
  end
  subgraph Agents_outside[Other AI agents]
    C[Claude / IDE / agent frameworks]
    W[Wellknown index]
  end
  U -- question --> PLAN[Plan: brands, reaction terms, period, sources]
  C -- MCP /mcp --> TOOLS[Public signal tools]
  C -- token: propose --> PLAN
  W -. crawls .-> CARD[/.well-known/agent-card.json/]
  C -- A2A /a2a --> TOOLS
  PLAN -- person confirms --> CO[Coordinator]
  subgraph Team[Ten-agent team]
    A1[Case analyst] --> A2[Literature & label scout] --> A3[Counter-evidence] --> A4[Full-text reader] --> A5[Statistician]
    A5 --> A6[Reproducibility auditor]
    A6 --> A7[Evidence assessor] --> A8[Writer] --> A9[Fact-checker] --> A10[Safety reviewer]
  end
  CO --> A1
  A1 & A5 --- FDA[(openFDA FAERS + labels)]
  A2 & A3 & A4 --- LIT[(PubMed / Europe PMC / PMC)]
  A2 --- IN[(CDSCO / PvPI / WHO actions)]
  A6 --- SB[[Sandcovery sandbox: independent Python]]
  A8 & A9 --- LLM[[Nebius or Gemini: words only, never numbers]]
  A10 --> BRIEF[Brief: every sentence cited]
  BRIEF --> R
  R -- approve / request changes --> SIGN[Signed-off brief, PDF/Word, audit log]
  TOOLS --- FDA & LIT & IN & SB
  classDef p fill:#FFE228,stroke:#130E30,color:#130E30
```

## What it does

| | |
|---|---|
| **Understands the question** | Recognises Indian brand names (Dolo, Glycomet, Tegretol…), misspellings and generic names. Maps plain-language reactions ("severe skin reactions") to the terms actually used in reports, and shows how many reports exist for each, **before anything runs**. |
| **Gathers evidence** | FDA adverse event reports (openFDA), current US product labels (DailyMed), PubMed (Europe PMC as fallback), a curated record of CDSCO/PvPI actions and WHO alerts with links to the official notices, and your organisation's own case data and documents. |
| **Finds disagreement on purpose** | Runs separate searches for studies reporting *no* or weaker association, and always shows supporting, contradicting and inconclusive evidence side by side. Anything set aside is listed with a reason. |
| **Calculates honestly** | Report counts, trends adjusted for reporting volume, seriousness, demographics, and the reporting odds ratio and proportional reporting ratio with 95% ranges. Small numbers are suppressed, there are duplicate and publicity-effect warnings, and it shows whether the reaction is in the label. Every figure shows its method and inputs and is calculated by tested code, never by the writing assistant. **Every ratio is then re-calculated by an independent implementation in an isolated sandbox.** |
| **Checks every statement** | Figures must appear in the cited source, and cited sources must exist. Overstatement ("causes", "proves", "safe") is reworded. Each statement is checked for whether its sources really say it. Unsupported statements are removed and listed; uncertain ones are flagged for the reviewer. |
| **Human review and sign-off** | Review queue, reviewer assignment, comments on statements, figures and sources, and mentions. Reviewers can approve, request changes, return or reject, with reasons. The owner of an investigation can never approve it. AI-drafted and human-written text stay distinguishable across versions. |
| **Reproducible and auditable** | Every run stores its plan, sources, passages with fingerprints, figures and method versions. Re-running shows exactly what changed. A tamper-evident activity log records every action, including actions taken by agents through tokens. The log is role-based: admins, safety leads and auditors see the whole organisation (with addresses); everyone else sees their own activity and activity on what they can open, searchable across the whole history. Downloads: PDF, editable Word, and the complete investigation record. |
| **Watchlist** | Re-checks a question automatically every day, week or month, and notifies you when new reports, studies or regulatory actions change the picture. |
| **Reports and charts** | A Reports page with role-based starting layouts, a single filter row (period, mine or all, priority, medicine), a table view behind every chart, saved and shared reports, and customisable downloads as PDF, Excel, CSV or JSON (logged with a file fingerprint, subject to the organisation's download policy). Chart colours are checked for colour-blind separation and contrast in both light and dark themes. |
| **Usage** | Everyone sees their own usage. Organisation admins and safety leads also see it by month, person, investigation, language model and agent token (runs, automatic re-checks, follow-up questions, review decisions, model requests and tokens, estimated cost, downloads), for 3, 6 or 12 months, downloadable as Excel (a sheet per table) or CSV. |
| **Organisations and access** | Separate, isolated organisation workspaces. Roles (organisation admin, safety lead, investigator, medical reviewer, auditor, viewer) plus custom roles, teams, investigation-level sharing, invitations, two-step sign-in and session management. **Scoped agent tokens for outside AI agents.** |
| **Your data** | Upload CSV or Excel case exports, with automatic column matching, validation, duplicate and missing-field reports and versioning. Personal details are hidden automatically, case numbers are replaced by private codes and descriptions are encrypted. Upload PDFs or text documents to your private library. |
| **Works with other agents** | MCP server, A2A agent and Agent Card. Agents can screen signals, look for counter-evidence, read labels and India regulatory actions, read briefs and propose investigations. People confirm and sign off. |

## Running it (judges: about 3 minutes)

Requirements: **Node.js 20 or newer**. Python 3 is optional and is used by the reproducibility auditor when there is no Sandcovery key. Nothing else is needed for a trial: the server includes its own database.

```bash
# 1. Server
cd server
npm install
cp .env.example .env          # optional: NEBIUS_API_KEY or GEMINI_API_KEY, SANDCOVERY_API_KEY
npm run seed                  # optional: demo organisation with one account per role
npm start                     # http://localhost:4000  (MCP at /mcp, A2A at /a2a)

# 2. Web app (second terminal)
cd web
npm install
npm run dev                   # http://localhost:5173
```

`npm run seed` (or `DEMO_MODE=on`, see below) creates demo accounts with the password `Demo-Safety-2026`: `admin@`, `lead@`, `investigator@`, `reviewer@`, `auditor@` and `viewer@example.com`. You can also create your own workspace from the sign-up page. The sign-in page has one-click demo buttons.

A fictional case export for trying uploads is in `server/sample-data/example-case-export.csv`.

**Demo examples:** with the server running, `npm run demo:examples` (in `server/`) sends two existing investigations, on different medicines, to the medical reviewer (one urgent and overdue) and puts three questions on the watchlist, all through the normal API so the review history, notifications and activity log are real. Add `-- --new` to create and run new investigations first when the workspace is empty. With `DEMO_MODE=on` this runs automatically at startup.

> Run `npm run seed` while the server is stopped. The built-in database allows one process at a time, and a lock prevents accidents.

**Suggested demo path:** sign in as *investigator* and ask about Tegretol and severe skin reactions in Indian patients. Check and confirm the plan, then watch the ten agents work. Read the brief: click any citation, open *Cases → Independent re-calculation*, and open *History → What each agent did*. Submit the brief for review, then sign in as *reviewer* and approve it. Under *Account → Agent access*, create a token and connect Claude to `/mcp`. Then call `propose_investigation` and see the draft wait for a person.

### Single service / production

Run `npm run build` in `web/`, and the server serves the built app itself on port 4000. For production, use PostgreSQL 16 with pgvector:

```bash
# .env next to docker-compose.yml: POSTGRES_PASSWORD, SESSION_SECRET, DATA_ENCRYPTION_KEY, PSEUDONYM_KEY, NEBIUS_API_KEY
docker compose up -d          # http://localhost:4000
```

One-click demo hosting: `render.yaml` deploys the Docker image to Render with a persistent disk and `DEMO_MODE=on`. In demo mode the server creates the demo workspace itself at startup (no separate seed step, which a running host cannot do with the built-in database), restores the shared demo accounts every 30 minutes, and does not let visitors change their passwords, turn on two-step sign-in or lock them with wrong passwords. Set `PUBLIC_URL` and `APP_URL` to the service address, then run `PUBLIC_URL=https://… npm run wellknown:submit` to list it on Wellknown. Leave `DEMO_MODE` off for real use.

### Tests

```bash
cd server && npm test         # 89 tests: statistics, statement checking, permissions, privacy, organisation isolation,
                              # audit tamper detection, MCP and A2A, agent token scoping, independent re-calculation,
                              # report and brief downloads (PDF/Excel/JSON contents, fingerprints, policy), demo mode,
                              # role-based activity log and usage, demo examples
```

## Services and cost

| Service | Use | Cost |
|---|---|---|
| Nebius AI Studio / Token Factory **or Google Gemini** | Question interpretation, evidence weighing, brief drafting and statement checking (fast and strong model tiers with automatic fallback) | Pay per use (Gemini has a free tier). Estimated cost is shown per organisation under *Usage*. |
| **Sandcovery** | Isolated sandboxes for the independent re-calculation of every ratio | Free plan: 250 vCPU-hours a month. A run takes seconds. |
| **Wellknown** | Agent directory on the Sources page, and listing PharmacoRAG's Agent Card | Free to read and submit |
| openFDA (FAERS, drug labels) | Case counts, patterns, labels | Free, no account. An optional free key raises daily limits. |
| PubMed, Europe PMC | Literature | Free, no account |
| NLM RxNorm | Drug name recognition | Free, no account |
| Local search model (BAAI bge-small, open source) | Meaning-based search, runs on the server | Free |
| PostgreSQL + pgvector / built-in PGlite | Storage and search | Free, open source |

PharmacoRAG still works without a language model key. Briefs are built from the figures and source passages and checked by fixed rules, and the interface says so.

## Safety, privacy and limits

- **Not medical advice.** PharmacoRAG supports decisions; it does not make them. Spontaneous reports cannot show causation, and every agent-facing result carries that caveat.
- **Agents propose, people decide.** No outside agent can confirm a plan, start a run, edit a brief or approve one.
- **Personal data.** Questions and uploads are masked for Indian identifiers, case numbers are pseudonymised and descriptions are encrypted. The independent re-calculation sees only four numbers per table.
- **Known limits.** FAERS counts include medicines that were only co-reported. Pregnancy cannot be filtered in FAERS. The built-in database is for one server; use PostgreSQL for teams.

## Project layout

```
server/        API, investigation steps, agents, analytics, sources, permissions, exports, tests
  src/mcp/     MCP server and the public signal tools
  src/a2a/     A2A endpoint and Agent Card
  src/agents/  counter-evidence, full-text reader, follow-up, reproducibility auditor
web/           React web app
render.yaml    Demo deployment
```

The original prototype is preserved in git history on the `main` branch.
