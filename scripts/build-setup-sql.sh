#!/bin/sh
# Combines the database migrations into one file you can paste into the Supabase SQL editor.
cd "$(dirname "$0")/.."
{
  echo "-- Glocal Production: full database setup. Paste all of this into Supabase > SQL Editor and click Run."
  echo "-- Generated from supabase/migrations by scripts/build-setup-sql.sh. Do not edit by hand."
  for f in supabase/migrations/*.sql; do echo; echo "-- ===== $f ====="; cat "$f"; done
} > supabase/setup.sql
echo "Wrote supabase/setup.sql"
