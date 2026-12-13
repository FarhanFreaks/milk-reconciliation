
import { Router } from "express";
import { AppError } from "../utils/errors.js";

const router = Router();

// API-037: Public health endpoint
router.get("/system/health", (_req, res) => {
  res.json({ status: "ok" });
});

// Unknown API routes
router.use((_req, _res, next) => {
  next(
    new AppError(
      "NOT_FOUND",
      404,
      "API endpoint not found."
    )
  );
});

export default router;
