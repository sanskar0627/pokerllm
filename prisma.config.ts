import { config } from "dotenv"
import { existsSync } from "fs"
import { defineConfig } from "prisma/config"

if (existsSync(".env.local")) {
  config({ path: ".env.local" })
}

const databaseUrl =
  process.env["DATABASE_URL"] || "postgresql://placeholder:placeholder@localhost:5432/placeholder"

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: databaseUrl,
  },
})

