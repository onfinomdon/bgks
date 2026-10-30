/**
 * Shared error hierarchy for the core layers.
 * Every error carries a stable machine-readable `code` for CLI and tests.
 */
export class CoreError extends Error {
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'CoreError';
    this.code = code;
  }
}

export class NormalizationError extends CoreError {
  constructor(code, message, cause) {
    super(code, message, cause);
    this.name = 'NormalizationError';
  }
}

export class MetadataError extends CoreError {
  constructor(code, message, cause) {
    super(code, message, cause);
    this.name = 'MetadataError';
  }
}
