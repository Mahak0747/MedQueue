// Small helper so controllers/services can throw errors with an HTTP status code.
// The central errorHandler turns these into JSON responses.
export class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
  }
}

export const badRequest = (message) => new HttpError(400, message);
export const forbidden = (message) => new HttpError(403, message);
export const notFoundError = (message) => new HttpError(404, message);
export const conflict = (message) => new HttpError(409, message);
