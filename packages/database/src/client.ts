import { PrismaClient } from '../generated/client'
import { PrismaPg } from '@prisma/adapter-pg'

// The shared Postgres client — "@arthurcode/database/client". Kept out of the
// package's root entry because constructing it needs DATABASE_URL: anything
// that only wants a type or an enum imports the root and never trips this.
//
// Single client per process — each PrismaClient opens its own connection pool,
// so importers must reuse this instance rather than constructing their own.
const url = process.env.DATABASE_URL
if (!url) {
  throw new Error('DATABASE_URL is not set (see packages/database/.env.example)')
}

const adapter = new PrismaPg({ connectionString: url })
export const prisma = new PrismaClient({ adapter })
