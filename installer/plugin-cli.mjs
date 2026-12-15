import { doctor, setup } from './echo4-install.mjs';
import { readFileSync } from 'node:fs';

const descriptors = JSON.parse(readFileSync(new URL('../openclaw.plugin.json', import.meta.url), 'utf8')).cliCommands;

export function registerEchoCli(api) {
  api.registerCli?.(({ program }) => {
    const echo = program.command('echo-claw').description(descriptors[0].description);
    echo.command('setup')
      .description('Configure the installed plugin and its RV agents')
      .option('--accept-capabilities', 'Confirm reviewed ECHO-CLAW configuration and capabilities')
      .option('--advisor-agent <id>', 'Use an existing, separate OpenClaw agent as Advisor')
      .option('--viewer-mode <mode>', 'Viewer execution mode: self (isolated owner agent) or dedicated (echo-viewer)')
      .option('--single-local-owner', 'Explicitly enable the default local owner identity for WebChat and CLI')
      .option('--defer-reload', 'Leave reload to OpenClaw after the active agent turn')
      .option('--json', 'Output JSON')
      .action((options) => output(setup({ ...options, advisorAgentId: options.advisorAgent, viewerMode: options.viewerMode })));
    for (const name of ['doctor', 'status']) {
      echo.command(name)
        .description('Inspect ECHO-CLAW registration, configuration, and Gateway readiness')
        .option('--json', 'Output JSON')
        .action(() => output(doctor()));
    }
  }, { descriptors });
}

function output(result) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.ok) process.exitCode = 1;
}
