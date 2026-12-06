# ECHO-CLAW roadmap

## ECHO-0 - architecture and migration

Complete.

## ECHO-1 - Protocol Pack

Complete and accepted.

Includes RCP v1.5a, RV Lite Core v1.1.0, RV Lite Extended v1.1.0 and Telepathy v1.1, plus tasking overlays, structural result contracts and protocol validation.

Normative RCP Phase 5.4 rule: 2 to 5 movements.

## ECHO-2 - Session Core

Complete and accepted.

Includes durable Session Engine, SQLite persistence, Vault semantics, ownership isolation, attempts/transport receipts, checkpoints, Pause/Resume/Recovery/Cancel, Reveal Gate, target exposure history and migration protections.

## ECHO-3 - OpenClaw integration

Complete and accepted offline at version 0.3.4.

Includes native plugin integration, trusted owner/Monitor surfaces, persistent tool-free Viewer sessions, physical provider-call receipts, strict call correlation, canonical protocol rendering, T9/adjunct neutrality gates and crash-safe cross-store Recovery/Resume coordination.

## ECHO-4 - installation and end-to-end release

Implementation candidate 0.4.0-rc.5 after the native Windows/npm host diagnostic; independent offline audit and real H1–H6 remain required.

Implemented offline scope:

- installer preflight and dry planning
- OpenClaw plugin manifest validation
- supported Node/OpenClaw version checks
- verified config backup before mutation
- conflict detection for existing ECHO agent workspaces/config
- local-link and pinned Git installation modes
- transactional workspace/config changes with rollback
- active runtime registration self-test
- opt-in one-step real provider smoke capture
- opt-in full RV Lite Core session capture through Reveal and CLOSED
- Windows PowerShell and POSIX wrappers

The final ECHO-4 gate requires the supported OpenClaw 2026.12.1 Gateway and an authorized provider run.

## ECHO-5 - autonomous training and learning

- E5-1 binds a dedicated Advisor and reports the role configuration.
- E5-2 provisions Monitor references and the Advisor’s library.
- E5-3 runs a bounded post-Reveal consultation with independent reflections
  and durable per-turn recovery.
- E5-4 starts the first reflection at Reveal, provides verified library excerpts,
  and records personal learning notes in the roles’ OpenClaw workspaces.
  The Advisor formulates queries for OpenClaw’s native memory index.
  Results are scoped to the session owner and separate Viewer or Monitor learners.
- E5-5 extends the post-Reveal Viewer–Advisor dialogue to five replies per
  participant. A participating Monitor can request a separate Advisor–Monitor
  consultation of up to three replies per participant. ECHO-CLAW saves
  the Viewer’s independent note before consultation and stores each
  dialogue’s closing notes in separate files. Participants can search their
  own scoped ECHO-CLAW notes during post-Reveal work.

- E5-6 adds the owner’s session activity journal with one factual entry per
  completed session and later updates for Reveal and Advisor consultations.

Subsequent stages cover optional scheduling, target selection policies,
shared teaching patterns, Dreaming, and cost and frequency limits.
