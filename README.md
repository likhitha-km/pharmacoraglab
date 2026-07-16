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

## 🧪 Demo Scenarios for Judges

1. **Core RAG**: Search *"Adverse events for Metformin"* in the main search bar.
2. **Safety Critical**: Search *"Amoxicillin causing anaphylaxis"* to trigger the Safety Triage Agent's critical alert and notification workflow.
3. **Drug Comparison**: Select a drug safety profile (e.g., click *Metformin* on the homepage), navigate to the **Compare** tab, enter a second drug (e.g., *Atorvastatin*), and run the optimized side-by-side comparison.
4. **India-specific Context**: Search *"Nimesulide liver failure in children"* to test retrieval of localized CDSCO safety alerts.
