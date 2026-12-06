# Teka Edu V2 Codex–Claude Code orchestration workflow

> **Superseded 2026-12-06 by the owner's development ownership transfer.** Claude Code CLI is now the primary
> development, review and QA/QC agent and issues technical phase verdicts. Codex is no longer supervisor,
> orchestrator, reviewer or approval authority; Codex/ChatGPT is used mainly for original illustration generation.
> Canonical text: [`docs/DEVELOPMENT_WORKFLOW.md`](docs/DEVELOPMENT_WORKFLOW.md) § Development ownership transfer.
> The headless-session mechanics below (stream-json logs, session IDs, `--strict-mcp-config`, no API-key variables,
> resume after interruption) remain valid for Claude Code launching its **own** fresh-context reviewer or worker
> sessions. The rest is kept for history.

Owner directive · 2026-12-03. Permanent for authorized Teka Edu development. The current permission covers isolated Phase 01 correction only.

## Responsibilities

| Role | Responsibility |
| --- | --- |
| Codex | Supervises product and architecture, breaks down work, verifies branch/worktree/SHA and protects existing changes, dispatches Claude Code CLI directly, monitors and retrieves results, independently reviews the diff and reproduces bounded regression checks, reviews security, performance, accessibility, pedagogy and media, produces original illustrations when useful, coordinates corrections, and issues phase verdicts and a consolidated report. |
| Claude Code CLI | Implements and corrects application, frontend/backend, game engines, multimedia integration, tests, implementation documentation and evidence. Database and migration implementation require separate authorization. Claude follows the verified scope and submits its actual diff and test results. |
| Product owner | Sets product direction, accepts final graphics and voice, arranges French-fluent and pedagogical review, runs physical child usability sessions, authorizes any spending or irreversible work, and explicitly authorizes production deployment. Owner acceptance and Codex's QA verdict are distinct. |

Codex routes in-scope routine implementation to Claude Code directly. The owner does not relay prompts while the native path works. The repository's existing security, legacy and production rules continue to apply. [Development workflow](docs/DEVELOPMENT_WORKFLOW.md)

## Installed and verified path

On 2026-12-03, `command -v claude` found `/Users/Apple/.local/bin/claude` and `claude --version` reported 2.1.335. Local help confirms `--print`, `--output-format stream-json`, `--verbose`, `--session-id`, `--resume`, tool restrictions and permission modes. No worktree-root `AGENTS.md`, `CLAUDE.md`, project `.claude/settings*.json` or `.mcp.json` was present in the reviewed checkout. Inspected applicable user hook/permission categories without disclosing content or credentials. Authentication status reported logged in, native `claude.ai`, first-party and Max with API/provider fallback variables removed.

Use `mktemp -d` for a private task log directory, set `TEKA_TASK_DIR` to it, generate a UUID with `uuidgen`, and use the verified worktree as the launch CWD. Create `no-mcp.json` containing `{"mcpServers":{}}` for tasks that need no connectors. Keep implementation prompts free of production secrets and real child data. Use task-specific permission allowlists.

```sh
env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL \
  -u ANTHROPIC_MODEL -u CLAUDE_CODE_OAUTH_TOKEN \
  -u CLAUDE_CODE_USE_BEDROCK -u CLAUDE_CODE_USE_VERTEX -u CLAUDE_CODE_USE_FOUNDRY \
  claude -p --output-format stream-json --verbose --session-id "$TEKA_SESSION_ID" \
  --permission-mode plan --tools Bash \
  --allowedTools 'Bash(pwd)' 'Bash(git branch --show-current)' 'Bash(git rev-parse HEAD)' \
  --strict-mcp-config --mcp-config "$TEKA_TASK_DIR/no-mcp.json" \
  < "$TEKA_TASK_DIR/task.md" > "$TEKA_TASK_DIR/session.jsonl" 2> "$TEKA_TASK_DIR/session.stderr"
```

The read-only smoke task `TEKA-V2-01R2-SMOKE-01`, session `253d0c0c-4816-4cd5-9516-ccab9a5fb636`, exited 0 with no permission denials. It returned `/Users/Apple/Documents/AppDev/Flutter/teka_edu-wt/v2-phase01c`, `codex/v2-phase01c-corrections`, full HEAD `21aa9216953166dc265eac373aa01c917492530d`, and “Phase 01-R2 orchestration smoke acknowledged.” The first attempt exited 1 because an empty object was supplied instead of the required `mcpServers` map. No model task ran on that first attempt. [Official Claude Code programmatic options](https://code.claude.com/docs/en/headless)

## Task lifecycle and permissions

1. Verify authorization, real working path, changed-file baseline, branch and HEAD. Prefer an isolated worktree. Keep unrelated dirty state and existing worktrees in place. Bind the prompt and evidence to the full SHA and give each task a human-readable ID.
2. Write a concise English prompt with output paths, acceptance tests, explicit boundaries and prohibited operations. Use the native Max account only. Recheck plan if authentication changes. Stop on a usage limit or an attempt to route through paid API, alternate provider or extra spending.
3. Use plan mode for read-only checks and normal default permission mode for implementation. Allow only necessary tools and commands, scoped to the phase. Keep configured and managed permissions and hooks active. Approvals at the host boundary do not disable Claude's own checks. Escalate specific legitimate permissions when needed. Prohibit bypass mode and broad filesystem or production rights.
4. Save task ID, worktree, baseline/post-run SHA, command flags, session ID, stdout JSONL, stderr and exit in a private scratch record. Poll at meaningful intervals and allow the agent to finish. Use a filtered result record in project documentation. Avoid committing raw streams, tool input, credential or identifying data. Clear no unrelated files.
5. Inspect the terminal result, stage index status, diff, changed files and actual test artifacts. An agent report, exit code and test count are inputs. Reproduce representative checks against the exact proposed code, verify content and media, and run security and accessibility checks where relevant.
6. Dispatch an in-scope corrective task directly using fresh acceptance criteria or resume the relevant Claude session. Issue an independent verdict only after re-verification. Repeat until accepted or blocked by an authorization, tool or human-decision boundary.
7. After an interruption, check whether the live process remains active. Read the previous checkpoint and diff before resuming with `claude -p --resume "$TEKA_SESSION_ID"` plus the same safety and scope flags. Use a fresh ID if the context has shifted materially. Avoid duplicate launch or blindly replaying a mutation.

Escalate when a genuine owner decision, paid usage, irreversible or production operation, material policy change, authorization denial or missing human validation prevents progress. Existing Phase 01 routine corrections require no repeat owner approval. Check exit and terminal result if a fallback PTY becomes necessary. Never ask the owner to copy a prompt while a verified direct route is available.
