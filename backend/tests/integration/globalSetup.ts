import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { assertTestDatabase } from "./helpers/env-guard.js";

export default function globalSetup() {
  const envTestPath = path.resolve(process.cwd(), ".env.test");
  if (existsSync(envTestPath)) {
    process.loadEnvFile(envTestPath);
  }

  assertTestDatabase();

  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: process.env,
  });
}
