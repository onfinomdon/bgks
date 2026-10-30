import { LOG_LEVEL_ORDER } from '../config/runtime.mjs';
import { CoreError } from './errors.mjs';

export function formatLogLine({ level, prefix, message, timestamp }) {
  const tag = prefix ? `[${prefix}]` : '';
  const stamp = timestamp ? `${timestamp} ` : '';
  return `${stamp}${tag}[${level}] ${message}`;
}

/**
 * Create a leveled logger with injectable streams for deterministic tests.
 */
export function createLogger(options = {}) {
  const level = options.level ?? 'info';
  if (!Object.prototype.hasOwnProperty.call(LOG_LEVEL_ORDER, level)) {
    throw new CoreError('INVALID_LOG_LEVEL', `Unsupported log level: ${level}`);
  }
  const prefix = options.prefix ?? '';
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const timestamp = options.timestamp ?? (() => new Date().toISOString());
  const threshold = LOG_LEVEL_ORDER[level];

  function write(logLevel, message, meta) {
    if (LOG_LEVEL_ORDER[logLevel] > threshold) return;
    let text = typeof message === 'string' ? message : String(message);
    if (meta !== undefined) {
      text += ` ${meta instanceof Error ? `${meta.name}: ${meta.message}` : JSON.stringify(meta)}`;
    }
    const line = formatLogLine({ level: logLevel, prefix, message: text, timestamp: timestamp() });
    const stream = logLevel === 'error' || logLevel === 'warn' ? stderr : stdout;
    stream.write(`${line}\n`);
  }

  return {
    level,
    prefix,
    debug: (message, meta) => write('debug', message, meta),
    info: (message, meta) => write('info', message, meta),
    warn: (message, meta) => write('warn', message, meta),
    error: (message, meta) => write('error', message, meta),
    child: (tag) =>
      createLogger({
        level,
        prefix: prefix ? `${prefix}:${tag}` : tag,
        stdout,
        stderr,
        timestamp,
      }),
  };
}
