# Stop and recover

| Signal | Safe response |
|---|---|
| Missing skills or Node | Confirm trusted installation at the opened root, Node 22+, supported discovery path and shell permissions. Restart the session. Check `--help`, then `discover` before writes. |
| NO_PROJECTS / invalid history / legacy | Check the selected root, `discover.errors` and legacy files. Import or recover in TeamOS. Never construct missing data or repair JSON by hand. |
| Ambiguous target / unknown author | Request the exact folder and member. Re-read summary and verify display ID and title. Membership changes require a separate decision. |
| READ_ONLY / permission denied | Stay read-only. Report what could be inspected. Never bypass permissions. |
| AUTOMATION_CHOICE | Review proposed effects, choose approve or skip, preview again. Never repeat a saved move. |
| CONFLICT / VERIFY_FAILED / interrupted operation | Stop. Check the Timeline, project revision, records and comments. Resolve local edits in TeamOS, then preview only missing changes and renew consent. A failure after publication can still leave saved work. |
| LOCKED | Wait for the other writer to finish. If a crash left `.teamos-cli.lock`, have the folder owner verify no writer is active before removing the empty lock directory. |
| Unexpected result | Pause writes. Review history with the user. Restore via TeamOS only with specific consent and after checking any intervening edits. |
