
import express from "express";

import apiRouter from "./routes/index.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();

app.disable("x-powered-by");

// Global middleware
app.use(requestLogger);

app.use(express.json({
  limit: "100kb",
}));

// API routes
app.use("/api", apiRouter);

// Central error handler
app.use(errorHandler);

export default app;
