
import { AppError } from "../utils/errors.js";

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
  }

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid JSON request body.",
      },
    });
  }

  if (err.type === "entity.too.large") {
    return res.status(413).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request body is too large.",
      },
    });
  }

  console.error(
    "Unexpected API error:",
    err.name,
    err.code,
    err.stack?.split("\n")
      .filter(line => line.trimStart().startsWith("at "))
      .join("\n")
  );

  return res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}
