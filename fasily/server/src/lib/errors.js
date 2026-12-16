// Errors that are safe to show to API clients. Anything else becomes a generic 500.
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new AppError(400, code, message, details);
export const unauthorized = (message = 'Authentication required') => new AppError(401, 'unauthorized', message);
export const forbidden = (message = 'You do not have access to this resource') => new AppError(403, 'forbidden', message);
export const notFound = (what = 'Resource') => new AppError(404, 'not_found', `${what} not found`);
export const conflict = (code, message) => new AppError(409, code, message);

// Raised when an upstream provider (Moyasar, Bodygram) fails. The raw upstream body is
// kept for logs only; clients get a short message.
export class UpstreamError extends Error {
  constructor(provider, status, body, message) {
    super(message || `${provider} request failed with status ${status}`);
    this.provider = provider;
    this.status = status;
    this.body = body;
  }
}
