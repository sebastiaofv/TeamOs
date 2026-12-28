# Backlog Prioritization Frameworks

Default to a recommendation in chat. First agree the target outcome, time horizon, item/capacity limit, and any mandatory obligations. Count each Planning Unit once and preserve unestimated work as unknown.

## Select One Method with the User

- **Value vs. Effort (default)**: state who benefits, supporting evidence, cost band, and risk. Prefer a small reversible test for uncertain high-value work.
- **MoSCoW (fixed deadline / release)**: **Must** only if the release fails without it, then **Should**, **Could**, and **Won't** this time. Record the explicit consequence of deferral.
- **RICE (comparable initiatives)**: `(reach in shared period × impact on agreed scale × confidence fraction) ÷ positive effort in common unit`.
- **WSJF (delay-sensitive work)**: `(business value + time criticality + risk reduction / opportunity enablement) ÷ positive job size` on agreed relative scales.

## Evidence Discipline

- Never fabricate missing inputs, convert Story Points to hours, or mix unrelated scales. Show raw inputs and formula; mark missing values **unscored**.
- Test sensitivity: flag whether a plausible shift in an uncertain input changes the top order.
- Treat prerequisites (`blockedBy`), pending Decisions, regulatory obligations, and specialist capacity as explicit constraints — explain any override (e.g., scheduling a small prerequisite before a mandatory deliverable).

## Output Format

Return a ranked table with: `displayId`, reason, confidence, prerequisite, cost/effort, **Included / Deferred**, and the exact cutoff line. When evaluating a new urgent request, name the next item it displaces.
