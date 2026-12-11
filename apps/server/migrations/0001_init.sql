-- First migration. It only proves the runner works: the real tables arrive in M1.
-- Each file runs inside the runner's transaction, so never add BEGIN or COMMIT here.
comment on table schema_migrations is 'SQL migrations applied by src/lib/migrate.ts';
