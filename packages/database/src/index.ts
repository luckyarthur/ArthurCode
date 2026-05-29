import { PrismaClient } from '../generated/client'
import { PrismaPg } from '@prisma/adapter-pg'

// Single shared client per process — each PrismaClient opens its own connection
// pool, so importers must reuse this instance rather than constructing their own.
const url = process.env.DATABASE_URL
if (!url) {
  throw new Error('DATABASE_URL is not set (see packages/database/.env.example)')
}

const adapter = new PrismaPg({ connectionString: url })
export const prisma = new PrismaClient({ adapter })

// Re-export the generated model types + Role enum so consumers import everything
// DB-related from '@arthurcode/database' without reaching into ../generated.
export * from '../generated/client'
