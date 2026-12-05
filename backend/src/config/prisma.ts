import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
    prisma: PrismaClient | undefined;
};

export const prisma =
    globalForPrisma.prisma ??
    new PrismaClient({
        log:
            process.env.NODE_ENV === "development"
                ? ["query", "error", "warn"]
                : ["error"],
    });

if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = prisma;
}


export async function connectDB(): Promise<void> {
    try {
        await prisma.$connect();
        console.log("✅ Database connection established successfully via Prisma.");
    } catch (error) {
        console.error("❌ Database connection failed:", error);
        throw error;
    }
}

export default prisma;