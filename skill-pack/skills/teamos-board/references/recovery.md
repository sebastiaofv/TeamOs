# Error Recovery

The [public CLI rules](safety.md) apply throughout recovery. If no documented command supports the requested action, stop and report the limitation. A missing operation is not a storage failure.

| Error / Signal | Action |
|---|---|
| Missing skills or Node < 22 | Confirm Node 22+, `.agents/skills/teamos-*` in the opened root, and shell permissions. Restart the agent session and verify `--help` and `discover --read-only`. |
| `NO_PROJECTS` / `INVALID_HISTORY` | Verify `--root` and inspect `discover.errors` with `--read-only`. If history is invalid, stop writes and report the affected project and error to the owner. Never rebuild or replace the journal. |
| `AMBIGUOUS_PROJECT` / `UNKNOWN_AUTHOR` / `UNKNOWN_MEMBER` | Ask the user for the exact project folder/acronym and existing member name. Confirm separately before adding a new member via `project update --add-member`. |
| `READ_ONLY` / permission denied | Stay in read-only mode and report what could be inspected. |
| `AUTOMATION_CHOICE` | Present the returned `proposals`, ask the user to approve or skip, then run a fresh `--dry-run` with `--approve-automations` or `--skip-automations`. |
| `CONFIRMATION_REQUIRED` | Present exact deletions/removals or Functional/Deliverable acceptance details and obtain explicit consent before applying with `--confirm-delete` or `--confirm-accept`. |
| `CONFLICT` / `VERIFY_FAILED` | Stop immediately. Re-read live state and `report history`; resolve concurrent browser edits in TeamOS before previewing only remaining changes. |
| `LOCKED` | Wait for the active CLI writer to finish. Only if a crash left an orphaned empty `.teamos-cli.lock` directory should the folder owner verify no writer is active and remove it. |
| `MEMBER_IN_USE` / `TAG_IN_USE` | Query Workitems (including completed/archived) and Project Control records using that member/tag and reassign or remove references first. |
