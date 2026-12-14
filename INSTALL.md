# Install ECHO-CLAW 0.4.0-rc.8

Use Node 24.16+ on 24.x or Node 26.1+ on 26.x. The OpenClaw compatibility range is `>=2026.12.1 <2026.12.2`. Run the commands in the same Windows, Linux, macOS or WSL environment and profile as your Gateway. OpenClaw 2026.11.12 lacks the final model-request hook required for blind Viewer transport. Upgrade the host to 2026.12.1 before loading RC8.

## Install directly from GitHub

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

Doctor should report `READY`. To install a specific revision, replace `main` with its commit hash or tag.

Use the host's approval prompts when it requires them. The source confirmation flag is for the reviewed source. Check the inventory before replacing an older or manually installed copy. Launch the Gateway if Doctor reports `RESTART_REQUIRED`, then rerun Doctor. Run the [live host acceptance checks](docs/openclaw/ECHO_4_REAL_HOST_GATE_PL.md) from the source checkout before certifying an installation.

### Step 4. Verify chat access

After `READY`, open a fresh authenticated owner chat with `main`.

> Call echo_owner_session with {"action":"training_setup"}. Explain ECHO and report Advisor availability without starting a session.

Look for the Monitor ID and `full_training_available`. False still permits ordinary sessions. This proves tool access. An accepted Viewer step tests model transport.

### Troubleshooting

- **SETUP_REQUIRED** or missing Viewer and Monitor. Complete step 2 including capability consent.
- **config.patch persisted but was not applied**. Inspect the transaction rollback and current config before retrying. Resolve any incomplete rollback. Once active work is finished run `openclaw gateway restart` outside chat, then step 3. Repeat step 2 only if required.
- **RELOAD_PENDING**. Run `openclaw plugins reload echo-claw --wait --json` outside chat, then step 3. Unknown ECHO command? Check `openclaw plugins inspect echo-claw --runtime --json` and see Recovery.
- **Missing before_model_request**. Pause sessions. Verify `allowModelRequest`, `allowConversationAccess` and `allowPromptModification` under `plugins.entries.echo-claw.hooks` after setup. Reload and repeat Doctor. Keep both reports if registration still fails.
- **READY but tool absent**. Check the owner, Gateway profile and **Agents → Available tools**. Coding may limit visibility. Setup grants main just `echo_owner_session` through `tools.alsoAllow` or an existing `tools.allow`. Review higher-level restrictions and explicit denies. Prefer this narrow grant over Full, which exposes additional tools. **Gateway command defaults** controls command approvals. Leave those and Browser tools unchanged. Repeat step 4.

### First session

> Create one new RCP session from the ECHO library. I conduct, the AI Viewer performs. Start it and run the first step. Report the session ID and actual tool result. Stop on errors.

Call `echo_owner_session` three times, substituting the actual returned ID in the last two calls.


```jsonl
{"action":"create","protocol_id":"rcp","mode":"manual","conductor_mode":"human_user"}
{"action":"start","session_id":"<session_id>"}
{"action":"run_next","session_id":"<session_id>"}
```

Use `action` without a dot. `manual` is a mode. For `SESSION_NOT_FOUND` check the create result and original owner profile. A target code cannot replace session_id. Arbitrary external codes cannot be supplied as new targets here. Explain this before substituting a library target. Never duplicate or simulate a session.

RV Lite Extended is the default, with Core for shorter sessions. Other families are RCP and Telepathy. A human or the AI Monitor (`ai_monitor`) conducts. Setup prepares the Monitor. Use `training` for practice or `full_training` for a separate Advisor after Reveal. See Advisor setup below.

## Instructions for an OpenClaw agent

1. Confirm the requested source and inspect the ECHO-CLAW entry in OpenClaw's inventory. Reuse an existing installation when its recorded source matches the requested revision. If the owner requested an update and the existing tracked Git revision differs, install the reviewed ref using the native Git command above. Report any unmanaged copy.
2. Install the reviewed GitHub revision using OpenClaw's native plugin installation. Respect host execution and capability approvals. Reuse approvals already granted for the same source and capabilities.
3. Run `openclaw echo-claw setup --accept-capabilities --defer-reload --json` with the applicable capability approval. The setup output can report `RELOAD_PENDING`.
4. In a Gateway-hosted conversation supporting turn yield, use the native OpenClaw `plugins` tool with `action: "reloadAndResume"` and `pluginId: "echo-claw"`. It lets the host end the turn before applying reload and continue with the result. If the tool or action is unavailable, finish the active turn and report `RELOAD_PENDING`. A terminal operator can then run `openclaw plugins reload echo-claw --wait --json` outside the active conversation.
5. After reload, run Doctor, then call `echo_owner_session` with `action: "training_setup"` in a fresh owner turn. Report installation complete when Doctor returns `READY` and the call succeeds.

Authenticated WebChat and CLI owner turns without a sender ID use the same local owner identity across sessions by default. When OpenClaw supplies individual sender IDs, ECHO-CLAW keeps their sessions separate. A Gateway that requires individual sender IDs can set `plugins.entries.echo-claw.config.singleLocalOwner` to `false`.

For RV, RCP, RV Lite, and Telepathy, use the session tool for your role and follow its reported state.
If the tool is unavailable, stop and report the blocker. Never simulate a session from memory.
For operator diagnostics use `openclaw echo-claw doctor`.

When a Viewer step is rejected for a format error, retrying that step supplies a correction derived from the validator. It can name the expected marker, its position, or its missing payload. The same validation, attempt limit, and checkpoint rules apply to the retry. Viewer reports use the protocol format. OpenClaw parses structured tool arguments before passing them to ECHO-CLAW.

## Recovery

If `openclaw echo-claw` is unavailable, download the matching source revision from GitHub using **Code → Download ZIP**, extract it, open a terminal in the folder containing `package.json`, and run `node installer/echo4-install.mjs diagnose --json` there. It reports CLI discovery, plugin inventory and host health independently of the plugin command registry. Once the host registers the plugin, use the same source directory to run `node installer/echo4-install.mjs setup --accept-capabilities --json`.

Set `ECHO_OPENCLAW_BIN` to an explicit OpenClaw package directory, JavaScript entry, or native executable when the host uses a wrapper the resolver cannot identify. Use `--source local-link` only for a development checkout. Setup records a transaction directory. To roll back its configuration and workspace changes, run `node installer/echo4-install.mjs rollback --transaction PATH --json`. A setup transaction leaves its separately installed plugin registered.

For Polish instructions see [Instalacja ECHO-4](docs/openclaw/ECHO_4_INSTALLATION_PL.md).

## Configure an Advisor (ECHO-5)

Ordinary RV sessions remain available without an Advisor. To configure one,
choose an existing dedicated OpenClaw agent or create it with
`openclaw agents add echo-advisor`. Select its model and authentication in
OpenClaw. Then bind the agent in ECHO:

```sh
openclaw echo-claw setup --advisor-agent echo-advisor --accept-capabilities
openclaw echo-claw doctor --json
```

The Advisor must have a distinct agent ID, workspace and agent state directory.
Setup adds `ECHO-ADVISOR.md` and leaves existing personal instructions and
memory alone. Rerunning setup without the option retains the saved binding.
To switch, repeat setup with the new agent ID. The former agent remains in
OpenClaw.

The Monitor inherits OpenClaw's default model unless its native agent settings
specify another model. The Viewer also inherits the default unless configured
individually. Setup preserves explicit models. If Viewer and Advisor share a
credential, prefer different models. You can use the same model with separate
provider access. ECHO does not read or compare credentials.

Setup and doctor report the role models and Advisor configuration in
`training`. Doctor checks whether OpenClaw reports missing provider
configuration. Provider connectivity needs a separate live test. The owner
agent can relay setup guidance in chat when asked about full training.
For full training, ask the owner agent to create a session in
`full_training` mode. Reveal starts the Viewer’s independent reflection.
Use `post_reveal` to collect the pending turn and continue. ECHO-CLAW
offers the Viewer a separate note prompt before either consultation. If an
AI Monitor led the session, it also produces an independent reflection.

The Viewer and Advisor can exchange up to five replies each by default
(`consultation_turn_limit: 2` allows two each). A participating AI Monitor can
request a separate dialogue with the Advisor by starting its reflection
with `CONSULT_MONITOR`. Each can give up to three replies. Prompts show
the remaining counts privately. Either participant can use
`END_CONSULTATION` to finish early. After closure both get the reason and,
when workspace memory is enabled and available, a prompt to submit a note
to ECHO-CLAW. Reflection, search and note prompts sit outside the reply
budgets. Full training shares the revealed target and sealed session record
with the participating OpenClaw agents during post-Reveal review.

A confirmed failed turn can be tried once more. An unconfirmed launch is
reported as `LAUNCH_UNCONFIRMED`. The RV session can close independently, and
`post_reveal` can still resume pending consultation work for that session.

### Session activity journal

Ask the owner-facing agent to show the ECHO-CLAW activity journal. The
`echo_owner_session` tool uses `action: "activity_log"` and returns the most
recent 20 completed sessions owned by the requester. For earlier entries,
pass the returned `next_before_session_id` as `before_session_id`.

The journal reads the existing session records. Each entry uses the time
the blind phase completed, shown in UTC, and includes the session mode,
protocol and conductor. The revealed target and completed two-way Advisor
consultations appear as those facts become available. Entries contain no
reflections, scores, transcript excerpts or learning notes. The action
works for past sessions with a stored completion timestamp and requires no
extra model run to generate entries.

### Learning notes

Full training uses each role’s OpenClaw workspace by default. Agents submit
a generalized lesson to ECHO-CLAW or return `NO_CHANGE`. ECHO-CLAW validates
and saves a Markdown file under `memory/` in their respective workspaces.
A note records its learner, session, protocol and stage. The Viewer’s
independent note and notes from the Advisor and Monitor conversations have
separate files. A reported effect is a model self-report pending independent
verification. ECHO-CLAW rejects exact target identifiers and copied
passages. Post-Reveal notes stay outside the blind prompts.

For new full-training sessions, each participant can submit search phrases
to ECHO-CLAW before their first reply in each dialogue. Results are scoped
to the role, session owner and learner. ECHO-CLAW matches words in up to
256 recent ECHO-CLAW notes in `memory/` and excludes the current session.
OpenClaw can index the Markdown files according to the host configuration.
Existing full-training sessions keep the dialogue version recorded at creation.

Set `learning_memory: off` to skip personal note reads and writes.
`consultation.learning_memory` reports the outcome for each note.
`SAVED` confirms the file contents and `NO_CHANGE` confirms that the
agent proposed no update. File write outcomes are reported separately
from completion of the dialogue. Ordinary sessions still return
review and note prompts.

### Advisor reference library

Setup installs the bundled library into the bound Advisor workspace. It
creates `echo-advisor-library/INDEX.md` together with the Devils Tower and
Harvey sessions and the Gemma notes. Rerunning setup restores missing
bundled files and preserves personal files. Setup reports a conflict if
an existing bundled file contains different content.

Doctor reports the workspace path and library status in
`training.advisorLibrary`. `FILES_VERIFIED` means the installed references
match the bundled source manifest. During a consultation the Advisor can
select up to three excerpts from the installed text references. ECHO obtains
the role's workspace from OpenClaw and verifies the selected files against
the bundled manifest before passing the excerpts and source names to the
Advisor. Invalid selections receive a specific correction and one retry.
Blind turns use the sealed protocol context.

The bundled library contains public training material, including the full
protocols and both vocabularies. See [NOTICE.md](NOTICE.md) and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for licensing and credits.

### Monitor references

Setup copies `MONITOR-RV.txt` and `MONITOR-TELEPATHY.txt` into the Monitor
workspace together with the short `MONITOR-DESCRIPTORS.md` field guide.
The Monitor receives the guide along with the reference on request. The
instructions are in English. The Monitor uses the session language
for replies. On its first decision, it uses `echo_monitor_session` with
`action: "monitor_reference"` and the ECHO `session_id` to read the complete
reference selected for that session. ECHO asks again after a host restart or
a new host session context. If the conversation was shortened in place and the
reference is no longer available, the Monitor is instructed to read it again.

ECHO supplies a short checkpoint prompt, specific instructions at T8 for
preparing T9, and assessment and memory guidance after Reveal. The original
reference files serve as examples and methods. ECHO governs session actions.

Doctor reports the workspace tool policy separately from the public library's
integrity check. Review the host policy for live blind targets, personal
agent memory and any additional owner-supplied data. The installer leaves
the host-wide policy under operator control.
