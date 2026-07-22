# PharmacoRAG — AgentCon 2026

**PharmacoRAG** is a Pharmacovigilance Intelligence Assistant powered by a Multi-Agent RAG architecture. Built for AgentCon 2026, it aims to transform drug safety surveillance in India (Bharat) by turning scattered adverse event data into actionable, regulatory-grade intelligence.

This is an **agentic workflow system**, not a chatbot.

## 🏆 Key Innovations
- **Zero-Cost Local Stack**: Uses Groq (free tier API) for LLM reasoning and `Xenova/all-MiniLM-L6-v2` for localized vector embeddings, ensuring zero API costs for embeddings and data privacy.
- **Multi-Agent Architecture**: 6 specialized AI agents (Orchestrator, Query Understanding, Retrieval, Synthesis, Citation, Triage) collaborate to process complex PV queries.
- **Safety Critical Triage**: Automatically flags life-threatening adverse drug reactions (ADRs) and escalating pediatric/pregnancy signals in real-time.
- **Automated Evidence Grounding**: Every claim is cited directly against retrieved FDA FAERS, CDSCO, WHO, and Drug Label chunks.

## 🚀 Getting Started

### Prerequisites
- Docker (for ChromaDB)
- Node.js 18+
- Groq API Key (Get free key at [console.groq.com](https://console.groq.com))

### 1. Environment Setup
Add your Groq API key to the backend environment file:
```bash
echo 'GROQ_API_KEY="your_groq_api_key_here"' > backend/.env
```

### 2. Start the Database
Start the persistent ChromaDB container:
```bash
docker compose up -d
```
*(Wait 10 seconds for it to fully initialize)*

### 3. Install & Ingest Data
Install backend dependencies and build the vector database from our seed datasets:
```bash
cd backend
npm install
npm run ingest
```

### 4. Run the Servers
**Backend:**
```bash
# In the backend directory
npm run dev
```

**Frontend:**
```bash
# Open a new terminal
cd frontend
npm install
npm run dev
```
Navigate to `http://localhost:5173` to view the application.

## 1. 🧪 Your AgentCon 2026 Project — PharmacoRAG

- Built **PharmacoRAG**, a Pharmacovigilance (drug safety) Intelligence Assistant for AgentCon 2026
- Solves a real-world problem: drug adverse event reports in India (CDSCO/PvPI) are fragmented and hard to analyse at scale
- The system transforms scattered adverse event data into **regulatory-grade intelligence** — not just a chatbot, but a full agentic workflow
- Ingests data from **4 real-world sources**: FDA FAERS, CDSCO (India), WHO safety alerts, and Drug Label databases
- Key features:
  - Automatically **flags life-threatening ADRs** (e.g., anaphylaxis from Amoxicillin) in real-time
  - Detects India-specific signals (e.g., Nimesulide liver failure in children flagged by CDSCO)
  - Provides **side-by-side drug safety comparisons** (e.g., Metformin vs Atorvastatin)
  - Supports follow-up chat for deeper investigation after initial results

---

## 2. ⚙️ Technical Implementation & Architecture

- **Stack**: Node.js backend + React (Vite) frontend + ChromaDB (vector DB via Docker)
- **LLM**: Groq API (free tier) using a 70B model for synthesis reasoning — zero cost, high performance
- **Embeddings**: `Xenova/all-MiniLM-L6-v2` running **locally in Node.js** — no external embedding API calls, ensuring data privacy
- **Vector Database**: ChromaDB with 4 separate collections (FAERS, CDSCO, WHO, Drug Labels)
- **Multi-Agent Pipeline** — 6 specialized agents orchestrated sequentially:
  1. **Orchestrator Agent** — routes the query through the full pipeline, tracks timing & traces
  2. **Query Understanding Agent** — parses intent, extracts drug names, urgency level, and query type
  3. **Retrieval Agent** — performs hybrid retrieval: queries all 4 ChromaDB collections in parallel + hits live FDA OpenFDA API simultaneously
  4. **Synthesis Agent** — uses the 70B LLM to reason over evidence and produce a structured PV report
  5. **Citation Agent** — grounds every claim to specific source documents with full attribution
  6. **Triage Agent** — assesses safety criticality and triggers CDSCO/PvPI escalation alerts when needed
- **Retrieval logic**: Cosine similarity scoring, deduplication, cross-collection merging, sorted by relevance
- **Frontend components**: `AgentTrace` (live pipeline visualization), `EvidenceCard`, `SeverityChart`, `TrendChart`, `DrugCompare`, `AutoEscalationToast`

---

## 3. 🧠 Problem-Solving Approach

- Identified that pharmacovigilance data is siloed across multiple regulatory bodies (FDA, CDSCO, WHO) — no unified tool exists for Indian PV analysts
- Chose a **multi-agent architecture** over a monolithic RAG pipeline to allow each concern (retrieval, synthesis, citation, triage) to be independently optimized and debugged
- Solved the **zero-cost embedding problem** by running `all-MiniLM-L6-v2` locally via Xenova/Transformers.js instead of calling paid embedding APIs
- Handled **parallel retrieval** across 4 collections using `Promise.allSettled()` — ensures one failing source doesn't break the whole pipeline
- Built **graceful fallbacks** at every agent step — if an agent fails, the pipeline continues with safe defaults rather than crashing
- Used **skipCitation / skipTriage** flags in the orchestrator to optimize the drug comparison workflow (avoids redundant agent calls for batch queries)

---

## 4. 🤖 AI/ML Knowledge

- **RAG (Retrieval-Augmented Generation)**: Understand how to combine vector search with LLM generation to produce grounded, evidence-backed answers
- **Vector Embeddings**: Know how sentence transformers (like MiniLM) convert text to dense vectors, and how cosine similarity measures semantic closeness
- **ChromaDB**: Experience with a local vector store — creating collections, upserting chunks, querying with embeddings and metadata filters
- **LLM Prompting**: Wrote structured prompts for the 70B model to produce JSON-formatted PV reports with confidence scores, severity distributions, and recommended actions
- **Agentic Workflows**: Understand orchestration patterns — how to chain agents, pass context between steps, and handle errors at each stage
- **Multi-Agent Systems**: Each agent has a single responsibility (SRP), making the system modular, testable, and scalable
- **Data Chunking & Ingestion**: Built custom ingestors (FAERS, CDSCO, WHO, Drug Labels) that parse, chunk, and embed domain-specific documents into the vector store
- **Safety-critical AI**: Implemented a dedicated triage layer to ensure high-stakes medical alerts are never missed — a key concern in regulated domains

---

## 5. 🎯 Internship Expectations & Career Goals

- Looking to apply my experience building **production-grade AI/agentic systems** in a real engineering environment
- Excited to work on problems that combine **AI, software engineering, and real-world impact** — similar to what I built with PharmacoRAG
- Want to deepen my skills in **LLM application development**, multi-agent systems, and scalable backend architecture
- Hope to learn from senior engineers about best practices in reliability, testing, and shipping AI features responsibly
- Long-term goal: Build AI-powered products that solve meaningful problems in healthcare, safety, or knowledge-intensive domains
- Bring a builder's mindset — comfortable going from idea → architecture → working system independently


## 🧪 Demo Scenarios for Judges

1. **Core RAG**: Search *"Adverse events for Metformin"* in the main search bar.
2. **Safety Critical**: Search *"Amoxicillin causing anaphylaxis"* to trigger the Safety Triage Agent's critical alert and notification workflow.
3. **Drug Comparison**: Select a drug safety profile (e.g., click *Metformin* on the homepage), navigate to the **Compare** tab, enter a second drug (e.g., *Atorvastatin*), and run the optimized side-by-side comparison.
4. **India-specific Context**: Search *"Nimesulide liver failure in children"* to test retrieval of localized CDSCO safety alerts.
