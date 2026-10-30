import { CoreError } from './errors.mjs';

export const COMMON_OPTIONS = [
  { flag: '--root', key: 'root', value: true, description: 'Repository root (default: repository containing this CLI)' },
  { flag: '--config', key: 'configPath', value: true, description: 'Runtime config path relative to root (default: config/runtime.json)' },
  { flag: '--year', key: 'year', value: true, description: 'Year prefix to process (default: from runtime.json)' },
  { flag: '--log-level', key: 'logLevel', value: true, description: 'Log level: silent|error|warn|info|debug' },
  { flag: '-h', key: 'help', value: false, description: 'Show help' },
  { flag: '--help', key: 'help', value: false, description: 'Show help' },
];

/**
 * Parse unified CLI arguments against a command registry:
 *   { migrate: { description, options: [{ flag, key, value, description }] }, ... }
 */
export function parseArguments(argv, commands) {
  const byFlag = new Map();
  for (const spec of COMMON_OPTIONS) byFlag.set(spec.flag, { ...spec, scope: 'common' });
  for (const [name, command] of Object.entries(commands)) {
    for (const spec of command.options ?? []) {
      byFlag.set(spec.flag, { ...spec, scope: name });
    }
  }

  const options = { command: null, root: undefined, configPath: undefined, year: undefined, logLevel: undefined, help: false };
  const args = [...argv];
  if (args.length > 0 && !args[0].startsWith('-')) {
    options.command = args.shift();
  }

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    const spec = byFlag.get(arg);
    if (!spec) {
      throw new CoreError('UNKNOWN_OPTION', `Unknown option: ${arg}`);
    }
    if (spec.value) {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) {
        throw new CoreError('MISSING_OPTION_VALUE', `Option ${arg} requires a value`);
      }
      options[spec.key] = value;
      i += 1;
    } else {
      options[spec.key] = true;
    }
  }

  if (options.command && !Object.prototype.hasOwnProperty.call(commands, options.command)) {
    throw new CoreError('UNKNOWN_COMMAND', `Unknown command: ${options.command}`);
  }
  if (!options.command && !options.help) {
    throw new CoreError('MISSING_COMMAND', 'A command is required (migrate | verify | index)');
  }
  return options;
}

export function renderHelp(commands, config) {
  const lines = ['Usage: node src/cli/index.mjs <command> [options]', '', 'Commands:'];
  for (const [name, spec] of Object.entries(commands)) {
    lines.push(`  ${name.padEnd(10)}${spec.description}`);
  }
  lines.push('', 'Common options:');
  for (const spec of COMMON_OPTIONS.filter((item) => item.flag !== '-h')) {
    const placeholder = spec.value ? ' <value>' : '';
    lines.push(`  ${(spec.flag + placeholder).padEnd(22)}${spec.description}`);
  }
  lines.push('', 'Command options:');
  for (const spec of Object.values(commands).flatMap((item) => item.options ?? [])) {
    const placeholder = spec.value ? ' <value>' : '';
    lines.push(`  ${(spec.flag + placeholder).padEnd(22)}${spec.description}`);
  }
  if (config) {
    lines.push('', `Runtime config: ${config.configPath} (year=${config.year})`);
  }
  return `${lines.join('\n')}\n`;
}
