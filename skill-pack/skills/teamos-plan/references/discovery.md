# Opportunity Discovery Protocol (Read-only)

Keep this entire workflow strictly read-only (`--read-only` if inspecting an existing project; work from the user's brief alone when no project exists yet). Never create folders, Phases, or Workitems here.

1. **Reframe solution as problem.** Restate the proposal as the affected user and underlying problem. Ask one high-impact question per round and explain how the answer changes the decision; skip already-known facts. If the user asks for speed, state a provisional hypothesis and name the single riskiest unknown.
2. **Ground in evidence.** Ask for the last concrete occurrence, current workaround, frequency, cost, and observable evidence. Separate observed behavior from hearsay and guesses. If an existing Project is open, check for existing Workitems or Decisions via `workitem list --search` and `control list --kind decisions`. Avoid collecting sensitive personal data.
3. **Compare alternatives.** Offer at least two plausible alternatives — including improving the current process or doing nothing. Compare expected user outcome, implementation cost, risk, feasibility, and reversibility. Challenge the requested feature directly if evidence points elsewhere.
4. **Define MVP and experiment.** Identify the smallest end-to-end outcome a real user can validate, explicit exclusions, constraints, dependencies, and the single assumption most likely to invalidate the idea. Propose a low-cost experiment with target audience, baseline, success measure, timebox, decision threshold, and stop/pivot guardrail. Mark unknown numbers for agreement.
5. **Deliver a one-page Discovery Brief:**
   - Problem & affected user
   - Evidence vs. assumptions
   - Options considered & recommendation
   - MVP boundary & explicit exclusions
   - Low-cost experiment & stop/pivot rule
   - Open decisions & recommendation: **Proceed**, **Investigate further**, or **Stop**

Move to Mode B (Project Kickoff) only after the user explicitly asks to turn an agreed brief into a TeamOS plan.
