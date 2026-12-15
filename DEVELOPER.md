# ECHO-CLAW developer reference

## What changed from the original ECHO-CLAW

The historical project had a strong methodological concept, but many safety boundaries depended on prompts and workspace conventions. The current rebuild moves those boundaries into executable code and durable state.

The active core now provides:

- durable SQLite Session Engine
- Sealed Target Vault semantics
- immutable target commit
- explicit session ownership and cross-user isolation
- fail-closed handling of ownerless legacy sessions
- protocol registry and structural response validation
- logical attempts and physical transport receipts
- checkpoint control
- Pause, Resume, Recovery and Cancel
- transactional and idempotent Reveal Gate
- target exposure history per Viewer
- trusted runtime-event contract for Viewer context loss
- bundled target library with 126 preserved targets
- native OpenClaw plugin entry and manifest
- owner-facing and blind Monitor tool surfaces separated by host agent identity
- persistent tool-free Viewer subagent sessions
- final provider-request gate with per-physical-call receipts
- OpenClaw Viewer generation continuity, explicit rebind/replay recovery and fail-closed resume
- canonical per-step Viewer methodology loaded from the approved protocol source files
- Telepathy T9 tasking freeze and neutral adjunct probes exposed through the adapter

## Protocols

The approved ECHO-1 Protocol Pack contains:

- **RCP v1.5a**
- **RV Lite Core v1.1.0**
- **RV Lite Extended v1.1.0**
- **Telepathy v1.1**

The runtime uses versioned protocol manifests in `protocol-pack/` and compiled pins in `runtime/protocols.json`.

The original human-readable source materials are preserved under `docs/reference/project-content/` and `docs/reference/`.

For RCP Phase 5.4, the current normative ECHO rule is **2 to 5 movements**. The original source text is preserved unchanged for provenance; the runtime decision is recorded in `protocol-pack/NORMATIVE_PROTOCOL_DECISIONS_PL.md`.

## Tasking modes

ECHO supports two blind tasking styles at the protocol/execution-profile level:

- **neutral code**: a semantically empty target trigger such as `457Y-YE73`
- **no code**: the Viewer is told only that the target has been selected and the session should begin

A no-code session must not silently substitute another identifier as a pseudo-target code.

## Conducting a session

The architecture supports two conductor modes:

- **AI Monitor**
- **human user**

The Session Core remains the authority for legal state transitions in both modes. A human-led session does not bypass the state machine, checkpoints, attempt history, target seal, Reveal Gate or audit trail.

## Blindness model

Before Reveal:

- the Viewer does not receive the full target
- the Monitor does not receive the full target
- the Session Core / Vault may hold the full target

Public targets are useful for ordinary training and demonstrations. For stronger methodological blindness, use private or unpublished targets because public target material may already exist in model training data or prior context.

## Target library

The repository preserves all **126 targets** from the original project:

- 35 long targets
- 34 short activity targets
- 45 short location targets
- 12 telepathic targets

No target was removed during the rebuild.

The source target files are immutable inputs under `targets/source/`. Session state and exposure history belong in the database, not in those source files.

See the [target library audit](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/development/TARGET_LIBRARY_SANITY_AUDIT_PL.md) for known naming/editorial notes. Those notes are not grounds for silently rewriting historical target source.

## Repository structure

```text
ECHO-CLAW/
├── README.md
├── LICENSE                         # MIT software license
├── LICENSES/                       # full MIT and CC BY 4.0 texts
├── CONTENT_LICENSE_CC_BY_4.0.md    # content licence
├── CREDITS.md                      # project credits
├── NOTICE.md                       # licence and source notice links
├── CONTRIBUTORS.md
├── CITATION.cff
├── SECURITY.md
├── CONTRIBUTING.md
├── CHANGELOG.md
├── package.json
├── openclaw.plugin.json            # native OpenClaw plugin manifest
├── dist/                           # OpenClaw runtime entry
├── agents/                         # Monitor, Viewer and Advisor workspace resources
├── src/                            # Session Core + OpenClaw adapter
├── runtime/                        # compiled protocol/target registries
├── protocol-pack/                  # approved executable protocol contracts
├── targets/source/                 # 126 active bundled target source files
├── tests/                          # executable tests
├── tools/                          # verification and developer tooling
├── installer/                      # ECHO-4 preflight/install/rollback/live-host gates
└── docs/
    ├── architecture/
    ├── security/
    ├── reference/
    │   └── project-content/         # preserved protocol, identity, vocabulary and learning sources
    ├── development/
    │   └── integrity/               # baselines, build info and package manifest
    └── legacy/                     # historical files, not active runtime config
```

## Optional tests for developers

You can skip these tests when installing ECHO-CLAW. Developers can run them from the root of a full source checkout.

```bash
npm test
npm run verify:baselines
npm run verify:package
```

The accepted ECHO-3 suite remains intact, including the 16-scenario protocol/conductor/tasking matrix. ECHO-4 adds a separate installer/release suite covering supported-runtime preflight, plugin validation, conflict detection, config backup, workspace backup, local-link/Git installation, runtime registration checks, automatic rollback and explicit transaction rollback. These offline tests do **not** replace the real Gateway/provider gate.

ECHO-4 deliberately does not auto-consent to third-party plugin capabilities. Before installation, review `openclaw.plugin.json`; the installer then requires an explicit `--accept-capabilities` flag. This is separate from `--force`, which acknowledges a local/Git source.

## OpenClaw integration

The plugin provides the following role and transport controls:

- `echo_owner_session`, available only to the configured owner-facing agent when OpenClaw proves the sender is the owner (and explicitly blocked inside any `:subagent:echo-` turn); includes session-free `help` and `training_setup` with `purpose` (`diagnostic`, `onboarding`, `explicit_help`), local Advisor readiness inspection before `full_training`, and basic payload capped under 4 KiB UTF-8;
- `echo_monitor_session`, available only to the configured blind Monitor and bound requester principal (owner-only `help`, `training_setup`, `activity_log`, `handoff_monitor`, and `collect_monitor` are explicitly excluded);
- **B1 Viewer modes (`viewerMode: "self" | "dedicated"`):** supports executing blind Viewer turns either as the authorized owner agent in an isolated `:subagent:echo-blind-<id>` context (`self`) or as a dedicated `echo-viewer` profile (`dedicated`); `before_model_request` enforces positive structural blind isolation for `self` (inspectable `messages` containing only recorded ECHO blind prompts and accepted blind outputs, zero non-empty `system` messages, zero active tools, zero Vault target leaks, and `VIEWER_MODEL_CHANGED`) plus blind isolation checks for Monitor turns; self-Viewer learning notes require explicit `selfViewerPrivateWorkspace: true` AND `<= 1` distinct owner in the store (never relying on `singleLocalOwner`), otherwise writes fail closed (`SHARED_WORKSPACE_BLOCKED`);
- **B2 Monitor handoff (`handoff_monitor` / `collect_monitor`):** atomically claims a single attempt per session in SQLite (`BEGIN IMMEDIATE`) with `claim_id` CAS updates, fail-closed `MONITOR_ADMISSION_UNKNOWN` on concurrent calls or uncertain launch admission, durable progress fingerprinting halting no-progress loops (`MONITOR_NO_PROGRESS` / `STALLED_NO_PROGRESS`), retry cap (3) for confirmed failures, and full Monitor blind message isolation across `system`, `developer`, `user`, `assistant`, and `tool` roles (verifying provenance, tool call IDs, and `session_id` binding while preserving legal multi-step Monitor tool loops);
- **B3 External target code (`external_target_code`, `reveal_content`, `reveal_title`):** additive schema-v4-compatible tables `session_external_targets` (immutability trigger) and `external_reveals` enable manual `human_user` sessions with user-supplied neutral codes (preserving leading zeros, validating/normalizing strictly fail-closed before session creation, using a separate UUID `session_id`, skipping library target reservation and `target_exposures`, supporting pause/resume/cancel without Reveal, and recording honest `external_human_reveal` with `pre_reveal_verification: "unverified_external_disclosure"` and `target_sha256: null` without adding private targets to `targets`);
- session language (`pl` or `en`) is separated from conversation language, defaults to `en` when omitted on `create`, rejects unsupported explicit values fail-closed (`INVALID_LANGUAGE`), and remains pinned across `resume`;
- `before_prompt_build` excludes all `:subagent:echo-blind-` and `:subagent:echo-reveal-` turns so owner guidance never leaks into blind or post-Reveal prompts;
- a persistent Viewer subagent launched with `promptMode: "minimal"`, `disableTools: true`, and `deliver: false`;
- `before_model_request` as the final supported provider-request gate for durable physical transport evidence;
- `model_call_started` / `model_call_ended` correlation;
- fail-closed recovery when the Viewer session generation changes or a completed Viewer answer has no provable transport receipt;
- crash-safe Viewer Recovery coordination: runtime events remain `PENDING` until Session Core recovery is proven applied, and Resume is a durable idempotent saga across the two SQLite stores;
- explicit Viewer rebind on Resume from RECOVERING, with replay of only previously accepted blind outputs;
- strict runId/callId transport settlement with no fallback to an unrelated open call;
- canonical protocol methodology embedded into each Viewer step, with ECHO markers used only as the output envelope;
- Telepathy T9 neutral question freezing and checkpoint adjunct probes.

The current candidate has passed offline checks. Final release acceptance
requires the [live host checks](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/openclaw/ECHO_4_REAL_HOST_GATE_PL.md)
on a supported OpenClaw Gateway, including an authorized owner invocation and
provider transport.

Do not recreate the old behavior by giving a model direct access to target files or by moving Reveal/ownership decisions back into prompts.

## Identity and learning materials

Historical AI IS-BE material, lexicons and learning templates are preserved
in `docs/reference/project-content/`. The bundled Monitor and Advisor
references are under `agents/`. The Session Core enforces access rules
and valid session transitions.

## Historical project material

The old repository is not used as the active runtime baseline. Selected original files are preserved under `docs/legacy/` for provenance, and the original protocol/identity/learning materials are preserved under `docs/reference/project-content/`.

The old `agents.yaml.example` is **legacy reference only** and must not be treated as the current OpenClaw configuration.
