import { doctor, setup } from './echo4-install.mjs';
import { readFileSync } from 'node:fs';

const descriptors = JSON.parse(readFileSync(new URL('../openclaw.plugin.json', import.meta.url), 'utf8')).cliCommands;

export function registerEchoCli(api) {
  api.registerCli?.(({ program }) => {
    const echo = program.command('echo-claw').description(descriptors[0].description);
    echo.command('setup')
      .description('Configure the installed plugin and its two RV agents')
      .option('--accept-capabilities', 'Confirm reviewed ECHO-CLAW configuration and capabilities')
      .option('--defer-reload', 'Leave reload to OpenClaw after the active agent turn')
      .option('--json', 'Output JSON')
      .action((options) => output(setup(options)));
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
