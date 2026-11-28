export type ApiErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "EMAIL_TAKEN"
  | "PHONE_TAKEN"
  | "VOICE_DISABLED"
  | "CALLS_DISABLED"
  | "NO_PHONE"
  | "VOICE_QUOTA_EXCEEDED"
  | "VOICE_PLAN_REQUIRED"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "RATE_LIMITED"
  | "CONFIRMATION_PENDING"
  | "NO_PENDING_CONFIRMATION"
  | "AGENT_ERROR"
  | "UPSTREAM_ERROR"
  | "TIMEOUT"
  | "INTERNAL_ERROR";

export type ApiErrorBody = {
  error: { code: ApiErrorCode; message: string; details?: unknown };
};

/** A typed error that route handlers turn into a JSON response with `status`. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
