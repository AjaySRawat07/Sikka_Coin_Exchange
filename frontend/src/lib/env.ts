import { z } from "zod";

const publicEnvSchema = z.object({
  apiUrl: z
    .string()
    .url()
    .default("http://localhost:8080/api")
    .transform((url) => url.replace(/\/+$/, "")),
  wsUrl: z
    .string()
    .regex(/^wss?:\/\/.+/, "NEXT_PUBLIC_WS_URL must start with ws:// or wss://")
    .default("ws://localhost:8080/ws"),
});

export const publicEnv = publicEnvSchema.parse({
  apiUrl: process.env.NEXT_PUBLIC_API_URL || undefined,
  wsUrl: process.env.NEXT_PUBLIC_WS_URL || undefined,
});
