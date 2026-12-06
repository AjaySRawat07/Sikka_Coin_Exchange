export function assertTestDatabase(): void {
  const urlString = process.env.DATABASE_URL;
  if (!urlString) {
    throw new Error("DATABASE_URL is not configured for integration tests");
  }

  let dbName: string;
  try {
    const parsed = new URL(urlString);
    dbName = parsed.pathname.replace(/^\//, "");
  } catch {
    throw new Error("Invalid DATABASE_URL format for integration tests");
  }

  if (!dbName.endsWith("_test")) {
    throw new Error(
      `Refusing to run destructive integration test helper against non-test database '${dbName}'`,
    );
  }
}
