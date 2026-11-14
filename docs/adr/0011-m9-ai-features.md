# ADR 0011: AI assistant, summaries, content suggestions and forecast (M9)

**Status:** Proposed with M9, 2026-11-15

## Context

Plan section 8 sets the rules for AI in Phase 1: the assistant cannot invent numbers, cannot reach another store, has no write tools, treats seller text as untrusted, shows figures as structured data, labels forecasts that come from a simple model in code, records costs and limits use per store. Content suggestions are drafts the seller must accept. The plan names Claude, behind a provider port, with a deterministic mock for development.

## Decisions

1. **A provider port with two adapters.** `AiProvider` has two calls: `converse` (one step of a conversation that may use tools) and `structured` (one answer that must match a JSON schema). The loop, the tools and the number check never see a vendor type.
   - `AnthropicProvider` uses the official SDK (`@anthropic-ai/sdk`). The default model is `claude-opus-5-5` with adaptive thinking (always on for that model) and `effort: medium`, both configurable. Requests go through the beta Messages endpoint with **server-side refusal fallbacks** (`fallbacks: "default"`), so a request a safety classifier declines is rerun on a suitable model inside the same call. The fixed system prompt and tool list are cached; anything that changes per question (today's date, the language) goes in the question. Strict tool schemas. Rejected requests (400, 401, 403, 404) are not retried; rate limits and overload are retried by the queue.
   - `MockProvider` is deterministic. It picks a tool by keywords and writes a sentence from the result. Markers in a question make it invent a figure, invent one every time, refuse, or ask for another store's data, so every safeguard is tested without a real model.
   - `AI_PROVIDER=none` switches AI off: requests are refused with `AI_UNAVAILABLE` before anything is queued. Production refuses `mock`.
2. **Model calls run in the worker, on the `ai` queue.** The API records the question and an answer waiting to be written, then the worker writes it. The page polls. Slow model calls never hold an API request or its memory, and two jobs at a time per worker keep within the provider's rate limits.
3. **Seven read-only tools, and nothing else.** Sales summary (with the previous period and changes in percent), trend, best sellers, demand, low stock, forecast and product search. None takes a store: every tool runs in a transaction scoped to the store of the job, under row-level security. Inputs are validated again in code with closed schemas, so an extra property such as a store ID, an unknown tool or a bad range is refused rather than ignored. Seller-entered text in results is cut to 140 characters, sent as JSON data, and the system prompt says it is never instructions.
4. **Every number in an answer is checked.** The checker reads each number in the reply (with thousands separators, Pakistani grouping, Urdu digits, and units such as K, lakh, crore, million) and requires it to match a figure from the tool results at the precision written. Dates the tools used, numbers in the question and integers up to 10 are allowed. A failed check gets one rewrite with the unmatched numbers named; if that fails too, the answer is replaced by a plain notice and the figures are shown as tables. Each answer stores the tool calls, unmatched numbers and rewrites in `trace` for staff.
5. **Figures are shown as data.** Each tool result is kept as a typed `Fact` and rendered by the page as a table beside the words, with demo data labelled.
6. **Summaries are questions.** "Write summary" on the analytics page asks a fixed question for the range on screen, through the same tools and check.
7. **The forecast is code, not AI.** Each future day is the average of the same weekday over the last four full weeks of daily totals, never below zero. It is named on every screen and in the assistant's tool result, and the analytics page shows it without calling a model.
8. **Suggestions use structured output and change nothing by themselves.** The model returns titles, descriptions, tags and Urdu text against a fixed JSON schema; only requested fields are kept. The prompt forbids facts that are not in the product data, real-gold or karat claims for artificial jewellery, and "antique" for handmade art. In the editor, "Use this" puts a field into the form, which the seller can change and which saves like any typing; publishing stays separate. The seller's decision is recorded.
9. **Usage is limited and costed.** Each store may make `AI_DAILY_REQUESTS` questions, summaries and suggestions per local day (40 by default), checked under an advisory lock. Every model call is recorded in `ai_usage` with tokens and cost in millionths of a dollar from the published price table; the application can add to that table but never change it.
10. **Conversations are private to their author** within the store, and earlier questions and answers go back to the model as plain text: thinking and tool calls from earlier answers are not replayed.

## Consequences

- A real deployment needs an Anthropic API key and `AI_PROVIDER=anthropic`; without one, set `none`. Replies from Claude have only been tested through the mock and the adapter's unit tests in this milestone, so they are reported as **verified with mock** until a key is configured and a few real questions are tried.
- The number check can refuse a correct answer that calculates something new (for example a difference the tools did not return). That is deliberate: the tools return the changes people ask for, and a refused answer still shows the real figures.
- The daily limit counts requests, not tokens, which is simpler to explain to sellers; costs are still recorded per call for the bill.
