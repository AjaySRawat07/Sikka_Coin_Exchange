import { existsSync } from "node:fs";
import path from "node:path";

const envTestPath = path.resolve(process.cwd(), ".env.test");
if (existsSync(envTestPath)) {
  process.loadEnvFile(envTestPath);
}
