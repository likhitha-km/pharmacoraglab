#!/bin/bash
echo "1. Safety Critical (Amoxicillin)"
curl -s -X POST http://localhost:4000/api/query -H "Content-Type: application/json" -d '{"query": "Amoxicillin causing anaphylaxis"}' | grep -o '"recommended_action":"[^"]*"'

echo "2. Drug Comparison (Metformin vs Atorvastatin)"
curl -s -X POST http://localhost:4000/api/query/compare -H "Content-Type: application/json" -d '{"drugs": ["Metformin", "Atorvastatin"]}' | grep -o '"drug":"[^"]*"'

echo "3. India-specific (Nimesulide liver failure in children)"
curl -s -X POST http://localhost:4000/api/query -H "Content-Type: application/json" -d '{"query": "Nimesulide liver failure in children"}' | grep -o '"isSafetyCritical":true\|"recommended_action":"[^"]*"'
