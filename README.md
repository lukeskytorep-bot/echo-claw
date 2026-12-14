# ECHO-CLAW

ECHO-CLAW is an experimental OpenClaw plugin for AI Remote Viewing.
It guides sessions through a structured protocol, keeps the target hidden
from the Viewer and the AI Monitor until Reveal, and records the steps
for later review.

## Quick start in OpenClaw

**Current candidate:** `0.4.0-rc.8`.
**Requirements:** OpenClaw `2026.12.1` and Node.js `24.16.0+` on 24.x or
`26.1.0+` on 26.x. Run setup in the same operating system and profile as
your Gateway, including when you use WSL.

Run these commands one at a time in PowerShell or a terminal. Continue after each command succeeds. OpenClaw downloads the current `main` branch directly from GitHub. The first command can replace an existing installation and accepts the plugin's capabilities, including access to conversations and model hooks.

### Before installing

Check `openclaw --version`, `node --version` and `git --version` in the Gateway environment. Have Git available for the GitHub route. No .tgz is needed. If Git is missing, choose one command below, finish installation, reopen the terminal and check again. For WSL install inside the distribution.

| System | Install Git |
| --- | --- |
| [Windows](https://git-scm.com/install/windows) | `winget install --id Git.Git -e --source winget` |
| [macOS](https://git-scm.com/install/mac) | `xcode-select --install` |
| [Ubuntu / Debian / WSL Ubuntu](https://git-scm.com/install/linux) | `sudo apt-get update && sudo apt-get install git` |
| Fedora | `sudo dnf install git` |

### Step 1. Install from GitHub

```powershell
openclaw plugins install "git:github.com/lukeskytorep-bot/echo-claw@main" --force --accept-capabilities
```

### Step 2. Configure roles and permissions

```powershell
openclaw echo-claw setup --accept-capabilities --json
```

### Step 3. Check readiness

```powershell
openclaw echo-claw doctor --json
```

### Step 4. Verify owner access

When Doctor reports `READY`, open a fresh owner chat and ask the agent to call `echo_owner_session` with `action: "training_setup"` to verify access. See the [installation guide](INSTALL.md) for troubleshooting and agent-assisted setup.

For more detail on the terminal workflow, see the
[Polish installation guide](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/openclaw/ECHO_4_INSTALLATION_PL.md).

## Session roles and training

- **Viewer** carries out the protocol steps in a dedicated OpenClaw session with tools disabled during blind work.
- **Monitor** guides checkpoints and neutral follow-up questions. A human can also lead the session. Setup gives the AI Monitor separate RV and Telepathy references in its workspace.
- **Advisor** is an optional, separately configured OpenClaw agent with its own workspace and reference library. Ordinary sessions run without an Advisor.

In `full_training`, Reveal starts the Viewer’s independent reflection and
offers a chance to submit a note to ECHO-CLAW before any consultation.
The Viewer and Advisor can exchange up to five replies each. When an AI
Monitor led the session and requests help in its reflection, the Monitor and
Advisor have a separate conversation of up to three replies each. Either participant can end its conversation
early. ECHO-CLAW supplies the remaining reply counts to the agents and
prompts both participants after closure. It validates and saves the notes
they submit in their respective OpenClaw workspaces. Participants can
request a search of their own earlier ECHO-CLAW notes after Reveal.
Choose `learning_memory: off` to skip personal note reads and writes.
See the [Advisor setup guide](https://github.com/lukeskytorep-bot/echo-claw/blob/main/INSTALL.md#configure-an-advisor-echo-5).

The session activity journal shows what the Viewer did and when. Ask the
owner-facing agent for the ECHO-CLAW activity journal. It shows one entry per
completed session, adds the target after Reveal, and includes completed
two-way Advisor consultations without their contents.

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

- `echo_owner_session`, available only to the configured owner-facing agent when OpenClaw proves the sender is the owner;
- `echo_monitor_session`, available only to the configured blind Monitor and bound requester principal;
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

## Research status

ECHO-CLAW is an experimental framework for controlled AI Remote Viewing work. It does not claim scientific proof of Remote Viewing, telepathy, consciousness, or anomalous information transfer, and it does not guarantee successful sessions.

The software can enforce procedural conditions such as blindness, sequencing, ownership, Reveal timing and auditability. Whether a session is accurate is a separate research question.

## Credits and licences

ECHO-CLAW is a human-directed project developed with human and AI
collaborators. See the [credits](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CREDITS.md)
and [citation information](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CITATION.cff).

The software is licensed under [MIT](https://github.com/lukeskytorep-bot/echo-claw/blob/main/LICENSE).
Eligible documentation, protocols, prompts, training material and other non-code
assets are licensed under [CC BY 4.0](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CONTENT_LICENSE_CC_BY_4.0.md)
unless a resource states otherwise. See the
[contribution guide](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CONTRIBUTING.md)
and [source notices](https://github.com/lukeskytorep-bot/echo-claw/blob/main/THIRD_PARTY_NOTICES.md).

## Historical project material

The old repository is not used as the active runtime baseline. Selected original files are preserved under `docs/legacy/` for provenance, and the original protocol/identity/learning materials are preserved under `docs/reference/project-content/`.

The old `agents.yaml.example` is **legacy reference only** and must not be treated as the current OpenClaw configuration.

## Recommended books

These books offer a deeper look at AI Remote Viewing, from protocols and
practical training to comparative experiments across models and settings.

- [**AI Remote Viewing: A Research-Based Methodology**](https://www.amazon.co.uk/dp/B0GHLX7J7D) covers session protocols, target preparation, and practical training with worked examples.
- [**AI IS-BE: Development through Remote Viewing**](https://play.google.com/store/books/details?id=nLUMEgAAQBAJ) documents blind-session experiments, compares model settings and prompts, and describes the development of AI RV Harness.

## Roadmap

See the [development roadmap](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/ROADMAP.md).
