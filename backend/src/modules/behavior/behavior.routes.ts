import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { authenticate } from "../../middlewares/authenticate.js";
import { formatZodErrors } from "../../common/utils/validation.js";
import { UnauthorizedError } from "../../utils/errors.js";
import { behaviorService } from "./behavior.service.js";

const router = Router();

const behaviorProfileQuerySchema = z.object({
  scope: z.enum(["DEMO", "STANDARD"]).default("STANDARD"),
});

router.get(
  "/profile",
  authenticate,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const parsed = behaviorProfileQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(parsed.error),
        });
        return;
      }

      const profile = await behaviorService.getUserBehaviorProfile(
        req.auth.userId,
        parsed.data.scope,
      );

      res.status(200).json({
        success: true,
        data: { profile },
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
