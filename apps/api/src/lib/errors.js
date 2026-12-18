export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const notFound = (what = 'Recurso') => new HttpError(404, `${what} não encontrado(a)`);
export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const conflict = (msg) => new HttpError(409, msg);
