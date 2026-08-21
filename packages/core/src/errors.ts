export type ErrorCode =
  | 'OKF_DOCUMENT_ERROR'
  | 'OKF_VALIDATION_ERROR'
  | 'INVALID_ARGUMENT'
  | 'MISSING_API_KEY'
  | 'VAULT_NOT_FOUND'
  | 'VAULT_EXISTS'
  | 'POLICY_VIOLATION'
  | 'GIT_ERROR'
  | 'FETCH_ERROR'
  | 'SOURCE_ERROR'
  | 'AGENT_INCOMPLETE'
  | 'AGENT_ERROR'
  | 'LLM_ERROR'
  | 'EXTRACT_ERROR'
  | 'SKILL_ERROR'
  | 'VAULT_BUSY'
  | 'BUDGET_EXCEEDED';

export class MossbaseError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'MossbaseError';
  }
}

export class OKFDocumentError extends MossbaseError {
  constructor(message: string) {
    super('OKF_DOCUMENT_ERROR', message);
    this.name = 'OKFDocumentError';
  }
}

export class OKFValidationError extends MossbaseError {
  constructor(message: string) {
    super('OKF_VALIDATION_ERROR', message);
    this.name = 'OKFValidationError';
  }
}
