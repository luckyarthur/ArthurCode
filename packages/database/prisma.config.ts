import { defineConfig, env } from 'prisma/config'

// Prisma 7 reads the datasource URL from here (not from schema.prisma). The
// Prisma CLI loads packages/database/.env before resolving env() below.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: env('DATABASE_URL'),
  },
})
