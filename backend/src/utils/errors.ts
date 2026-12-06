export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly code?: string;

    constructor(
      message: string,
      statusCode: number = 400,
      isOperational: boolean = true,
      code ?: string,
    ) {
      super(message);
      this.statusCode = statusCode;
      this.isOperational = isOperational;
      if (code !== undefined) {
        this.code = code;
      }
      Object.setPrototypeOf(this, new.target.prototype);
      Error.captureStackTrace(this, this.constructor);
    }
  }

export class ConflictError extends AppError {
    constructor(message: string = "Resource already exists", code ?: string) {
      super(message, 409, true, code);
    }
  }

export class BadRequestError extends AppError {
    constructor(message: string = "Bad request", code ?: string) {
      super(message, 400, true, code);
    }
  }

export class UnauthorizedError extends AppError {
  constructor(message: string = "Unauthorized") {
    super(message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string = "Forbidden") {
    super(message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string = "Resource not found") {
    super(message, 404);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message: string = "Service temporarily unavailable") {
    super(message, 503);
  }
}


