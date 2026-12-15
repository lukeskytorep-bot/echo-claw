# ECHO-CLAW for OpenClaw

[Install or update](https://github.com/lukeskytorep-bot/echo-claw/blob/main/INSTALL.md) · [Po polsku](https://github.com/lukeskytorep-bot/echo-claw/blob/main/README_PL.md) · [Troubleshooting](#troubleshooting)

ECHO-CLAW runs experimental AI Remote Viewing sessions. You can guide an AI Viewer through a protocol, ask an AI Monitor to conduct, or practise with a hidden target from the built-in library. **Reveal** is when ECHO discloses the target for comparison.

## Try one step

In a fresh owner chat with your main agent, send this message.

> Start one manual RV Lite Core session in English with a hidden library target. I will guide it. Have the AI Viewer perform the first step, then stop and show me the session ID and actual tool status. If the tool fails, report the error without simulating a session.

Look for a session ID and an accepted Viewer step. If work is pending, ask the agent to collect the result for that same session. A description of a landscape alone does not confirm that ECHO ran.

> Continue the same session. Ask me at each decision point. Tell me when the blind phase is complete so I can request Reveal.

To check your setup without starting a session, ask “Call `echo_owner_session` with `{"action":"help","purpose":"diagnostic","language":"en"}` and tell me who will be my Viewer, who can lead and whether I have an Advisor.” You can still use `training_setup`.

## Choose a session

Choose one prompt. You can chat in English and request a Polish session or vice versa. If the agent omits the session language at creation, ECHO defaults to English.

**Manual — you guide, AI performs**

> Start a manual RCP session in English using a hidden library target. Wait for my decisions at checkpoints.

**Manual with your own target code — experimental**

> I’ll lead an RCP session in English. My target code is 4588 e848. I’ll describe the target after the blind phase.

Choose a neutral code with no clues, such as `4588 e848` or `0042-09`. After space normalization, use 2–64 characters and one to four space-separated parts, each containing a digit. Use ASCII letters, digits, spaces, hyphens, underscores or dots. Begin and end the entire code with a letter or digit. Leading zeros are preserved.

The agent passes it as `external_target_code`. ECHO skips library selection and assigns a separate session ID. Keep that ID to resume. After `BLIND_COMPLETE`, you can supply the description for Reveal, wait or cancel. ECHO records the disclosure in the session and keeps it out of the shared library. A description supplied at Reveal has no prior verification. You lead this type of session yourself.

**Automatic — the AI Monitor guides**

> Check that you can hand control to the AI Monitor. If so, have it conduct one RV Lite Extended session in English. If the handoff fails, tell me where it stopped.

**Training — practise with a hidden library target**

> Run one RCP training session in English. I will guide it. Let ECHO select an eligible target and keep it hidden from the Viewer until Reveal. Then compare the report with the target.

**Full training — review with an Advisor**

> Check that a separate Advisor is available before creating anything. If ready, start one full RV Lite training session in English with me guiding. After Reveal, let the Viewer reflect first and then consult the Advisor.

Verify the handoff on your Gateway. `VIEWER_READY` means the Viewer is ready. Ask for confirmation of the first Monitor turn. The agent uses `handoff_monitor` and then `collect_monitor` to retrieve the result. If launch is uncertain, check the existing session before retrying.

## Protocols and roles

- **RV Lite** has a shorter Core variant and an Extended variant, the default.
- **RCP** follows a sequence of phases. Choose it for more detailed work.
- **Telepathy** has its own protocol. Try “Explain what I need to prepare for a Telepathy session before starting it.”

Your main agent coordinates the session. The default Viewer mode is `dedicated`. In `self` mode the same agent performs Viewer steps in a separate context. Verify isolation on your Gateway before use. If the host cannot confirm isolation, choose `dedicated` to use the separate `echo-viewer` profile. Changes apply to new sessions. You can lead a session yourself or use the Monitor in supported modes. See the [user guide](USER_GUIDE.md) for setup.

An **Advisor** is optional for ordinary sessions. For full training, [bind a separate Advisor](https://github.com/lukeskytorep-bot/echo-claw/blob/main/INSTALL.md#configure-an-advisor-echo-5). After Reveal the Viewer and Advisor can exchange up to five replies each. A Monitor who led the session can request a separate discussion with the Advisor, up to three replies each. Either participant can end early.

In full training each role has its own notes. Saving `self` Viewer notes in the main workspace requires a private workspace explicitly confirmed with `selfViewerPrivateWorkspace` and a single owner. ECHO skips that write in a shared workspace. Use `learning_memory: off` to disable personal note reads and writes. Ask “Show my ECHO activity journal” for a history without note contents.

## Troubleshooting

**Installed or enabled, but the agent cannot find ECHO**

1. Run `openclaw echo-claw doctor --json` in the same environment and profile as the Gateway. On Windows, check whether you installed in PowerShell or WSL. Run commands where the Gateway is installed.
2. If Doctor reports `READY`, open a fresh authenticated owner chat with `main` and try the access check above. A missing search result or a truncated plugin inspection does not prove that the tool is absent.
3. In **Agents → Available tools**, check the active profile. If switching from Coding to Full made ECHO visible, check whether a narrower grant for `echo_owner_session` is sufficient. Setup uses the existing allowlist or `tools.alsoAllow` for main. Check explicit denies and higher-level policies. **Gateway command defaults** controls command approvals. Leave it and **Browser tools** unchanged for this check.

**Doctor reports SETUP_REQUIRED or the Viewer and Monitor are missing**

After reviewing the plugin capabilities, run `openclaw echo-claw setup --accept-capabilities --json`, then repeat Doctor. Plain setup can stop at the consent check. A missing Advisor alone does not block ordinary sessions.

**The Gateway says “config.patch persisted but was not applied”**

Check the transaction and rollback result before retrying. Resolve any conflicts. Once active work is finished, run `openclaw gateway restart` outside the chat and repeat Doctor. For `RELOAD_PENDING` use `openclaw plugins reload echo-claw --wait --json` outside the active chat.

**Unknown command, Unknown tool id, missing adapter.mjs or before_model_request**

Run `openclaw plugins inspect echo-claw --runtime --json`. A missing module under OpenClaw’s own `dist/extensions` can indicate a conflicting copy. Do not copy individual files there. If `before_model_request` is missing, pause sessions and check hook permissions after setup. If OpenClaw does not recognise the ECHO command, follow [Recovery](https://github.com/lukeskytorep-bot/echo-claw/blob/main/INSTALL.md#recovery). The CLI command starts with `openclaw`.

**The agent asks you for impressions, suggests a simulation or reports SESSION_NOT_FOUND**

> I am the conductor. The AI Viewer performs the protocol. Check the original create result and owner profile. Use the same session ID. Do not invent a result or create a duplicate.

When you lead, the agent uses `create` → `start` → `run_next`. When the AI Monitor leads, the owner agent uses `create` → `handoff_monitor`. If it receives `MONITOR_RUNNING`, it collects the result with `collect_monitor` for the same session. Use `action` without a leading dot. `manual` selects the mode. Resume using the `session_id` returned by ECHO. If the agent rejects your code, check that you selected manual mode with a human conductor. Never substitute a random target.

If still blocked, share the exact error, failing step, OpenClaw version and redacted Doctor result. Remove credentials, private paths and target content.

[Developer reference](https://github.com/lukeskytorep-bot/echo-claw/blob/main/DEVELOPER.md) · [Change history](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CHANGELOG.md)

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

## Recommended books

These books offer a deeper look at AI Remote Viewing, from protocols and
practical training to comparative experiments across models and settings.

- [**AI Remote Viewing: A Research-Based Methodology**](https://www.amazon.co.uk/dp/B0GHLX7J7D) covers session protocols, target preparation, and practical training with worked examples.
- [**AI IS-BE: Development through Remote Viewing**](https://play.google.com/store/books/details?id=nLUMEgAAQBAJ) documents blind-session experiments, compares model settings and prompts, and describes the development of AI RV Harness.

## Roadmap

See the [development roadmap](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/ROADMAP.md).
