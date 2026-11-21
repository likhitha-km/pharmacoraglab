# Build decisions

What was taken from the planning documents (two strategy/technical blueprints and the feature roadmap & access document), what was verified, what was corrected, and what was deliberately left out. Checked on 21 Nov 2026.

## Verified and built

- **Nebius Token Factory** is OpenAI-compatible at `https://api.tokenfactory.nebius.com/v1/`; `meta-llama/Llama-3.3-70B-Instruct` and the Llama 3.1 8B / Qwen3 2507 families are the routing tiers. Model lists are configurable and the server falls back to the next available model, because Nebius retires models on a published schedule.
- **openFDA** works without a key (240 requests/min, 1,000/day). Grouped counts are limited to 100 groups without a key — the code adapts. Reaction terms are MedDRA preferred terms in upper case with British spelling (`DIARRHOEA`, `HAEMORRHAGIC STROKE`); every planned term is validated against what is actually reported for the medicine.
- **DailyMed labels** are read through openFDA's label endpoint (same SPL data, JSON sections).
- **Europe PMC** works without a key but responded in 20–30 s per query during testing and throttled bursts; **PubMed E-utilities** responded in about 1 s. PubMed is therefore primary, Europe PMC the fallback.
- **India actions**: CDSCO/PvPI have no machine-readable feed. A curated list of actions confirmed in public records is included (e.g. the December 2025 prohibition of immediate-release oral nimesulide above 100 mg; the 2011 paediatric nimesulide prohibition; the 2013 pioglitazone suspension and conditional reinstatement), each linked to the official site. Organisations can upload further notices.
- Roadmap Phase 1 (multi-organisation isolation, roles, team and investigation permissions, workspace, evidence traceability, supporting vs contradicting evidence, progress timeline, structured reports, human review, audit log) and most of Phase 2 (case pattern visuals, literature screening, evidence quality indicators, contradiction detection, comparison, templates, collaboration, version history, notifications, saved views) are built, plus custom roles from Phase 3.

## Corrected

- **WHO VigiAccess "retired 31 Dec 2023"** (blueprint) — not confirmed; VigiAccess is still described as live. It has no open interface for software, and VigiBase is restricted, so it is not used either way. The prototype's WHO numbers and FAERS sample records were fabricated sample data and were removed; all figures now come from live sources.
- The prototype let the language model invent severity percentages, MedDRA codes and trends, and filled failures with fixed numbers (60/25/12/3). All figures are now calculated deterministically from source data.
- openFDA's `duplicate` field means "earlier versions of this report exist", not "duplicate case". Duplicate detection instead looks for the same published case reported by several companies and for matching patient details.
- Automatic "escalation to CDSCO/PvPI" (prototype) was replaced by a *suggested priority with reasons* — the blueprints rule out autonomous regulatory flags.

## Left out, and why

- **ChromaDB / Groq** — Groq is a free-tier SaaS (excluded by the brief); ChromaDB is replaced by PostgreSQL + pgvector (or the built-in PGlite), which also holds cases, audit and full-text search in one place.
- **Presidio, ClamAV, OpenSearch, Redis, separate worker pools** — would add services without changing outcomes at this scale. Personal-information masking is a deterministic pattern library tuned for Indian identifiers; uploads are restricted to CSV/XLSX/PDF/text and parsed in-process.
- **MedDRA / WHODrug coding** — licence required. Reaction terms are matched to the preferred terms already present in FAERS, with a swap-in point for a licensed dictionary.
- **Nebius embeddings and reranker** — the open-source local model keeps searching free and keeps text on the server; the reranker price is unpublished.
- **E2B(R3) submission, consumer ADR intake, SSO/SAML, dedicated tenant infrastructure, billing** — out of scope per the blueprints or Phase 3 enterprise items that need a customer's identity provider.
- **Email delivery** — no free-tier mail service; invitations and password resets are one-time links shown to the administrator.

## Known limits

- Reports are matched whether the medicine was suspected or only taken alongside; the case table shows the role for each report.
- Pregnancy cannot be filtered in FAERS; pregnancy-related terms and studies are used instead.
- The built-in database is for single-server use; use PostgreSQL for teams and production.
