
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";

import { errorHandler } from "../../src/middleware/errorHandler.js";
import { AppError } from "../../src/utils/errors.js";

test("API errors are mapped safely", async () => {
  const app = express();

  app.get("/known-error", () => {
    throw new AppError(
      "NOT_FOUND",
      404,
      "Resource not found."
    );
  });

  app.get("/internal-error", () => {
    throw new Error("SELECT password_hash FROM users");
  });

  app.use(errorHandler);

  const server = app.listen(0, "127.0.0.1");

  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });

    const base = `http://127.0.0.1:${server.address().port}`;

    const known = await fetch(`${base}/known-error`);

    assert.equal(known.status, 404);
    assert.equal(
      (await known.json()).error.code,
      "NOT_FOUND"
    );

    const internal = await fetch(`${base}/internal-error`);

    assert.equal(internal.status, 500);

    assert.deepEqual(await internal.json(), {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
