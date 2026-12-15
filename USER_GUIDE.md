# ECHO-CLAW User Guide

For installation and Gateway troubleshooting, see [INSTALL.md](INSTALL.md). For architecture and developer details, see [DEVELOPER.md](DEVELOPER.md).

## Roles and Viewer modes (B1)

- **Owner (`main`)** coordinates the session with `echo_owner_session`.
- **Viewer (`viewerMode: "self"` or `"dedicated"`):**
  - **Self agent (`viewerMode: "self"`):** Your authorized owner agent (`main`) performs the blind Viewer steps in a fresh isolated blind subagent context (`:subagent:echo-blind-<id>`) with owner tools removed, blind prompt isolation verified at `before_model_request`, and its own post-Reveal learning notes (in single-owner mode).
  - **Dedicated Viewer (`viewerMode: "dedicated"`):** A separate `echo-viewer` profile with its own context and workspace.
  - Switch via `openclaw echo-claw setup --viewer-mode self|dedicated --accept-capabilities --json`. Active sessions retain their original Viewer binding.
  - You never act as the Viewer; the AI Viewer produces the protocol steps.
- **Monitor (`echo-monitor`)** is a blind AI conductor for AI-led sessions.
- **Advisor (optional)** is a separate OpenClaw agent used only for **full training** post-Reveal mentoring. Ordinary sessions work without an Advisor.

## Getting help without starting a session

Ask your agent for ECHO help (`echo_owner_session` with `action: "help"` or `"training_setup"`):

- `purpose: "diagnostic"` (default for `training_setup`) checks configuration without consuming the first-use welcome.
- `purpose: "onboarding"` records the first-use welcome presentation (`delivery_confirmation: "host_unconfirmed"` because OpenClaw does not confirm UI rendering).
- `purpose: "explicit_help"` (default for `help`) answers explicit help questions without repeating unsolicited onboarding.
- Help never creates a session, reserves a target, calls the Viewer model, or writes personal learning notes.
- Request `detail: "extended"` for Telepathy, mixed languages, pause/resume, activity journal, and Monitor model examples.

## Languages

- **Chat language** follows your conversation language.
- **Session language** (`pl` or `en`) can be chosen independently when creating a session.
- Omitting `language` on `create` or `help` defaults to **English (`en`)**.
- Unsupported languages fail closed (`INVALID_LANGUAGE`) with a prompt to choose `pl` or `en`.
- A saved session keeps its original language across `pause` and `resume`.

## Protocols

- **RV Lite Core (`rv-lite-core` 1.1.0)** — shorter Remote Viewing sequence.
- **RV Lite Extended (`rv-lite-extended` 1.1.0)** — default Remote Viewing sequence with deepening steps.
- **RCP (`rcp` 1.5a)** — multi-phase Remote Viewing protocol.
- **Telepathy (`telepathy` 1.1)** — dedicated telepathy protocol (including T8/T9 tasking freeze and T10 cited summary).

## Session modes and conductor flow (A1 + B2 + B3)

1. **Manual (`mode: manual`, `conductor_mode: human_user`)** — owner calls `create` → `start` → `run_next`.
   > Start an RCP session in English with a library target. I will guide. Stop at decision points.
   - **External target code (B3):** For a manual human-led session with your own target code (2–64 chars, 1–4 space-separated tokens, each token containing at least one digit, e.g. `4588 e848` or `0042-09`), pass `external_target_code` on `create`. ECHO generates a separate `session_id`, skips library target reservation, and delivers your code to the Viewer as a neutral trigger. Natural-language phrases without digits are rejected before session creation. After `BLIND_COMPLETE`, call `reveal` with `reveal_content` (and optional `reveal_title`) to record an `external_human_reveal` (`unverified_external_disclosure`, never added to the shared library), or `cancel` without Reveal.
2. **Automatic (`mode: automation`, `conductor_mode: ai_monitor`)** — owner calls `create` → `handoff_monitor` (and `collect_monitor` if `MONITOR_RUNNING`). The owner never calls `start` directly for an `ai_monitor` session (`requireConductor` remains enforced).
   > Have the AI Monitor conduct one RV Lite Extended session in English with a library target.
3. **Training (`mode: training`, `viewer_blindness: BLIND`)** — supports both `human_user` (`create` → `start` → `run_next`) and `ai_monitor` (`create` → `handoff_monitor`).
   > Run an RCP training session with a hidden library target kept blind until Reveal.
4. **Full training (`mode: full_training`)** — verify Advisor readiness (`help` / `openclaw echo-claw doctor --json`) before `create`.
   > Check that a separate Advisor is ready, then run full RV Lite training. After Reveal, let the Viewer reflect first and then consult the Advisor.
   - To skip reading and saving personal learning notes, specify `learning_memory: off`.
   - Learning stores validated experience notes in role workspaces; it does not change model weights.

## Managing active sessions and history

- **Pause / Resume / Cancel:** Use the session's `session_id` (`pause`, `resume`, `cancel`). Works for both library-target and external-target-code sessions.
- **Activity journal:** Ask *"Show my ECHO activity journal"* (`action: activity_log`) for completed sessions without private notes or transcripts.
- **Monitor model:** Monitor inherits the OpenClaw default model until you configure a native model on `echo-monitor`.

## Notes and host verification

- **External target code privacy:** Private targets revealed via `reveal_content` are stored only in `external_reveals` for that session and are never added to the shared `targets` library. Because the target was not pre-committed in ECHO's Vault, ECHO explicitly marks it `unverified_external_disclosure` with `target_sha256: null`.
- **Live host verification:** Self-Viewer blind prompt isolation (`viewerMode: "self"`) and Monitor handoff (`handoff_monitor`) must be verified on your live OpenClaw Gateway before relying on them in production; if a host build does not isolate `main` subagent context, use `viewerMode: "dedicated"`.
- **Never simulate:** If `echo_owner_session` is unavailable, a hook is missing, or a step fails, the agent must report the error code, stage, and next step instead of simulating a session in chat.
