# Install ECHO-CLAW 0.4.0-rc.8

Use Node 24.16+ on 24.x or Node 26.1+ on 26.x. The OpenClaw compatibility range is `>=2026.12.1 <2026.12.2`. Run the commands in the same Windows, Linux, macOS or WSL environment and profile as your Gateway. OpenClaw 2026.11.12 lacks the final model-request hook required for blind Viewer transport. Upgrade the host to 2026.12.1 before loading RC8.

## PowerShell or terminal

Download `presence-beyond-form-echo-claw-0.4.0-rc.8.tgz` and check its SHA-256 against the distributed checksum. Review the publisher, package contents, and `openclaw.plugin.json` capabilities before acknowledging them. The plugin uses model request hooks, prompt modification and conversation read access for the configured RV agents.

```text
openclaw plugins install "npm-pack:./presence-beyond-form-echo-claw-0.4.0-rc.8.tgz" --force --accept-capabilities
openclaw echo-claw setup --accept-capabilities --json
openclaw echo-claw doctor --json
```

With a pinned release ref reviewed by the owner, the official Git source can replace the first command. Substitute the actual commit or release ref for `REVIEWED_REF`.

```text
openclaw plugins install "git:github.com/lukeskytorep-bot/echo-claw@REVIEWED_REF" --force --accept-capabilities
```

Use the host's approval prompts when it requires them. The source confirmation flag is for the reviewed source. Check the inventory before replacing an older or manually installed copy. Launch the Gateway if Doctor reports `RESTART_REQUIRED`, then rerun Doctor. Run the [live host acceptance checks](docs/openclaw/ECHO_4_REAL_HOST_GATE_PL.md) from the source checkout before certifying an installation.

## Instructions for an OpenClaw agent

1. Confirm the requested source and inspect the ECHO-CLAW entry in OpenClaw's inventory. Reuse an existing installation of the same version. Report a different version or unmanaged copy so the owner can decide how to replace it.
2. Install the reviewed package or pinned Git ref using OpenClaw's native plugin installation. Respect host execution and capability approvals. Reuse approvals already granted for the same source and capabilities.
3. Run `openclaw echo-claw setup --accept-capabilities --defer-reload --json` with the applicable capability approval. The setup output can report `RELOAD_PENDING`.
4. In a Gateway-hosted conversation supporting turn yield, use the native OpenClaw `plugins` tool with `action: "reloadAndResume"` and `pluginId: "echo-claw"`. It lets the host end the turn before applying reload and continue with the result. If the tool or action is unavailable, finish the active turn and report `RELOAD_PENDING`. A terminal operator can then run `openclaw plugins reload echo-claw --wait --json` outside the active conversation.
5. After reload, run Doctor. Report `READY` only if Doctor confirms runtime registration and a loaded Gateway. The first owner invocation should occur in a fresh turn with refreshed tools.

For RV, RCP, RV Lite, and Telepathy, use the session tool for your role and follow its reported state.
If the tool is unavailable, stop and report the blocker. Never simulate a session from memory.
For operator diagnostics use `openclaw echo-claw doctor`.

When a Viewer step is rejected for a format error, retrying that step supplies a correction derived from the validator. It can name the expected marker, its position, or its missing payload. The same validation, attempt limit, and checkpoint rules apply to the retry. Viewer reports use the protocol format. OpenClaw parses structured tool arguments before passing them to ECHO-CLAW.

## Recovery

If `openclaw echo-claw` is unavailable, extract the reviewed package to a separate directory and run `node installer/echo4-install.mjs diagnose --json` there. It reports CLI discovery, plugin inventory and host health independently of the plugin command registry. Once the host registers the plugin, the same package can run `node installer/echo4-install.mjs setup --accept-capabilities --json`.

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
Use `post_reveal` to collect the pending turn and continue. If an AI Monitor
led the session, it adds its own reflection before the Advisor consults the
Viewer. An optional Viewer follow-up and a Monitor exchange fit within the
default five dialogue turns. The Viewer can end its own exchange while a
Monitor request stays active. Set `consultation_turn_limit` to two for the
initial Advisor/Viewer exchange only. Full training shares the revealed
target and sealed session record with the participating OpenClaw agents.

A confirmed failed turn can be tried once more. An unconfirmed launch is
reported as `LAUNCH_UNCONFIRMED`. The RV session can close independently, and
`post_reveal` can still resume pending consultation work for that session.

### Learning notes

Full training uses each role’s OpenClaw workspace by default. After the
dialogue each participating role can propose a generalized note or return
`NO_CHANGE`. ECHO stores verified notes under `memory/` in that role’s own
workspace. Each note records the learner, session and protocol. A reported
effect is a model self-report until independently verified. ECHO rejects
exact target identifiers and copied passages from the target description.
Viewer and Monitor can review their own earlier notes during reflection and
discussion after Reveal.

The Advisor writes its own search queries for the relevant learner. ECHO
runs those queries against OpenClaw’s active memory index and checks the
returned paths against the current owner and learner before reading matching
notes from the Advisor’s workspace. Viewer and Monitor consultations use
separate learner IDs. The Advisor receives the search outcome, including an
explicit status when the native index is unavailable.
Ordinary sessions still return review and note prompts. Set
`learning_memory` to `off` when creating a full-training session to skip
personal note reads and writes for that session.

`consultation.learning_memory` reports the outcome for each role.
`SAVED` means ECHO verified the file contents, and `NO_CHANGE` means
the role proposed no update. Workspace errors are reported separately
from completion of the dialogue. OpenClaw can index the Markdown files in
its native workspace memory according to the host configuration.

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
