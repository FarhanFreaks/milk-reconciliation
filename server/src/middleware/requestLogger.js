
export function requestLogger(req, res, next) {
  const startedAt = performance.now();

  res.on("finish", () => {
    const duration = Math.round(
      performance.now() - startedAt
    );

    console.log(
      `[${new Date().toISOString()}]`,
      req.method,
      res.statusCode,
      `${duration}ms`
    );
  });

  next();
}
