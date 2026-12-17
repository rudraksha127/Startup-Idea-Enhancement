import dotenv from "dotenv";
dotenv.config();

export const ENV = {
  PORT: parseInt(process.env.PORT || process.env.API_PORT || "4000", 10),
  NODE_ENV: process.env.NODE_ENV || "development",
  JWT_SECRET:
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === "production"
      ? (() => {
          throw new Error("FATAL: JWT_SECRET environment variable must be set in production");
        })()
      : "agencyos-dev-jwt-super-secret-key-min-32-chars-long"),
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",")
    : [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://startup-idea-enhancement.luckyudiya.workers.dev",
        "https://agencyos.pages.dev",
        /\.workers\.dev$/,
        /\.pages\.dev$/,
      ],
  AI_RESEARCH_PROVIDER: process.env.AI_RESEARCH_PROVIDER || "mock",
  EMAIL_PROVIDER: process.env.EMAIL_PROVIDER || "mock",
  MAPS_PROVIDER: process.env.MAPS_PROVIDER || "mock",
};

