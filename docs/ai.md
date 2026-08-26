# AI Architecture

Status: provider abstraction and deterministic engine are planned for Phases
10–11; this document records the committed design.

## Principles

1. **Grounded or silent.** The copilot never invents business facts. Answers
   are produced from tool calls against the tenant's own data, with the data
   range shown ("Based on the last 90 days…").
2. **Deterministic-first.** Insight detection and the Business Health Score
   are pure SQL/statistics. The product is fully useful without any LLM.
3. **Swappable models.** `LlmProvider` interface; adapters for Ollama (local
   dev) and OpenAI-compatible endpoints (cloud). Chosen via env:
   `AI_PROVIDER=ollama | openai-compatible`, `AI_BASE_URL`, `AI_MODEL`,
   `AI_API_KEY`. No vendor lock-in in application code.
4. **Human-confirmed actions.** The copilot can *propose* actions (create task,
   lead, deal, purchase order, …). Each proposal is stored as a
   `PendingAiAction`, rendered as a preview, executed only after explicit user
   confirmation, through the same service layer as manual UI actions, and
   audit-logged with `source=AI`.

## Tool surface (initial)

`getRevenueData · getExpenseData · getProfitData · getCustomerData ·
getCustomerRisk · getSalesPipeline · getInventoryRisk · getSupplierPerformance ·
getSupportMetrics · getEmployeeMetrics`

Each tool declares a Zod input schema and a minimum role; authorization is
checked before execution, independent of whatever the model requests.
