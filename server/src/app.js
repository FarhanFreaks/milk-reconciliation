
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

import apiRouter from "./routes/index.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();
const distDir = fileURLToPath(new URL("../../client/dist", import.meta.url));
const distIndex = path.join(distDir, "index.html");

app.disable("x-powered-by");

// Global middleware
app.use(requestLogger);

app.use(express.json({
  limit: "100kb",
}));

// API routes
app.use("/api", apiRouter);

// Serve built SPA for non-API GET/HEAD requests when client/dist is present (TC-142).
if (existsSync(distIndex)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if ((req.method === "GET" || req.method === "HEAD")
        && req.path !== "/api"
        && !req.path.startsWith("/api/")) {
      return res.sendFile(distIndex);
    }
    return next();
  });
}

// Central error handler
app.use(errorHandler);

export default app;
