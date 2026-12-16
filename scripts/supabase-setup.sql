-- One-time setup of a fresh Supabase project for this app.
-- Run it in the Supabase SQL editor, after replacing the password.
-- Never commit the real password.
--
-- Why a separate "prisma" role: the app only talks to Postgres through
-- Prisma. A dedicated role keeps that access separate from Supabase's own
-- roles and shows up on its own in Supabase's query monitoring.

create user "prisma" with password 'REPLACE_WITH_A_LONG_RANDOM_PASSWORD' bypassrls createdb;
grant "prisma" to "postgres";

-- `prisma migrate deploy` runs `CREATE SCHEMA IF NOT EXISTS "public"`,
-- which needs CREATE on the database even though the schema exists.
grant create on database postgres to prisma;

grant usage on schema public to prisma;
grant create on schema public to prisma;
grant all on all tables in schema public to prisma;
grant all on all routines in schema public to prisma;
grant all on all sequences in schema public to prisma;
alter default privileges for role postgres in schema public grant all on tables to prisma;
alter default privileges for role postgres in schema public grant all on routines to prisma;
alter default privileges for role postgres in schema public grant all on sequences to prisma;

-- Supabase exposes the public schema through its REST Data API to the roles
-- anon and authenticated. This app has no use for that API, and without RLS
-- policies the tables (incl. password hashes) would be readable with the
-- public anon key. Take those roles out of the schema entirely.
revoke all on schema public from anon, authenticated;
