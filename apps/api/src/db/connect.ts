import mongoose from "mongoose";
import { env } from "../config/env";
import { logger } from "../logger";

export async function connectDb(): Promise<void> {
  if (!env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing in environment");
  }

  mongoose.set("sanitizeFilter", true);

  mongoose.connection.on("connected", () => {
    logger.info("MongoDB connected");
  });
  mongoose.connection.on("error", (err) => {
    logger.error({ err }, "MongoDB error");
  });
  mongoose.connection.on("disconnected", () => {
    logger.warn("MongoDB disconnected");
  });

  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10_000,
  });
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}
