# Sprint Planning Forecast & Scenario Rules

1. **Gather human inputs before sizing.** Ask for the target outcome, dates, holidays, absences, part-time commitments, specialist bottlenecks, and expected interruptions.
2. **Ground capacity in history.** Compare the last 3–5 comparable closed Sprints from `sprint analytics`, naming any excluded outlier Sprints. Use observed range and median as context; adjust for relative team availability only when comparable working days are known. Without history, ask for team capacity and mark the forecast **provisional**. Never equate Story Points with hours, compute individual velocity, or invent a fixed reserve.
3. **Select candidate Planning Units.**
   - Start with carry-over items that still serve the Sprint Goal.
   - Derive an unplanned-work buffer from recorded scope changes if available, otherwise ask (never double-count reserves).
   - Inspect shortlisted units via `workitem get`: flag unestimated items, weak Acceptance Criteria or Bug reproduction, pending Decisions, manual blockers, and unmet `blockedBy` dependencies (placing both items in the same Sprint does not clear a dependency).
   - Flag specialist concentration by person without inferring personal productivity.
   - Allocate **Planning Units only** (User Stories, Bugs, standalone Tasks); child Tasks inherit their parent's Sprint. Disclose explicitly if moving an item out of another open Sprint.
4. **Present three options before previewing:**
   - **Conservative**, **Recommended**, and **Ambitious** scopes — each showing exact `displayId`s added/removed, total Story Points, unestimated count, target Capacity, buffer, prerequisites, and the first item to drop if disruptions hit. Offer a smaller Sprint Goal if no candidate set fits safely.
5. **Validate and commit:**
   - Preview only the user's chosen option via `sprint create --dry-run` (or `sprint update --dry-run`) to expose exact `phaseDateConflicts`.
   - Apply once approved; resolve Phase date conflicts via `roadmap phase-update` only if the user chooses to extend Phase dates.
   - Ask separately whether to keep the Sprint `planned` or run `sprint start <ref>` (which moves Backlog items and descendants to To Do).
