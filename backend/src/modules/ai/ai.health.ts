import type { Request, Response, NextFunction } from "express";
import { aiTokenGuard } from "./ai.token-guard.js";

export async function aiHealthHandler(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const snapshot = await aiTokenGuard.getHealthSnapshot();
    res.status(200).json({
      success: true,
      data: snapshot,
    });
  } catch (error) {
    next(error);
  }
}
