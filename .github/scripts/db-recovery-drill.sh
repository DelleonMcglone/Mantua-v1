#!/usr/bin/env bash
# Local-only rehearsal. Never accept a connection, a dump, or a key from the caller.
set -euo pipefail
umask 077
if [ "$#" -ne 0 ]; then echo "No arguments accepted" >&2; exit 2; fi
cd "$(dirname "$0")/../.."
scratch=$(mktemp -d /tmp/mantua-drill.XXXXXXXX)
started=0
local_tool() {
  env -i PATH="$PATH" HOME="$scratch" LC_ALL=C PGHOST="$scratch" PGUSER=postgres     PGDATABASE=postgres PGTZ=UTC "$@"
}
cleanup() {
  if [ "$started" = 1 ]; then
    local_tool pg_ctl -D "$scratch/pg" -m fast -w stop >/dev/null || {
      echo "Could not stop the private cluster in $scratch" >&2; exit 1;
    }
  fi
  rm -rf -- "${scratch:?}"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
sql() { local_tool psql -X -qAt -v ON_ERROR_STOP=1 -d "$@"; }
digest() { local_tool shasum -a 256 | cut -d' ' -f1; }
millis() { local_tool node -p 'Date.now()'; }
fingerprint() {
  sql "$1" -f .github/scripts/db-synthetic-fingerprint.sql | digest
}
history() {
  sql "$1" <<'SQL' | digest
select row_to_json(r) from event_revisions r order by id;
select row_to_json(l) from event_line_history l order by id;
select tgrelid::regclass::text, tgname, tgenabled, pg_get_triggerdef(oid)
from pg_trigger where not tgisinternal order by 1,2;
select indexname,indexdef from pg_indexes where schemaname='public' order by indexname;
select * from synthetic_migrations order by version;
SQL
}
local_tool initdb -D "$scratch/pg" -U postgres -A trust --no-locale -E UTF8 >/dev/null
local_tool pg_ctl -D "$scratch/pg" -l "$scratch/log" -o "-c listen_addresses='' -k $scratch" -w start >/dev/null
started=1
local_tool createdb synthetic_source
local_tool createdb synthetic_restored
sql synthetic_source <<'SQL'
create role backup_reader login;
grant pg_read_all_data to backup_reader;
alter role backup_reader set default_transaction_read_only=on;
create table events(id uuid primary key);
create table synthetic_migrations(version int primary key);
create table synthetic_rows(id int primary key, label text not null, amount int not null);
-- Enough synthetic data to pass the same 50 MiB size gate as production.
insert into synthetic_rows
select g, (select string_agg(encode(sha256(convert_to(g::text || ':' || n::text,'UTF8')),'hex'),'' order by n)
 from generate_series(1,9) n), (g * 7) % 1000 from generate_series(1,200000) g;
create table synthetic_notes(id serial primary key,row_id int references synthetic_rows(id), note text);
insert into synthetic_notes(row_id,note) select g,'fixture '||g from generate_series(1,5000) g;
create table synthetic_retention(id int primary key, kind text);
insert into synthetic_retention values (1,'erased user'),(2,'expired source'),(3,'retained');
SQL
for migration in 0081_event_revisions 0084_event_line_history 0091_history_availability; do
  sql synthetic_source -f "server/drizzle/migrations/$migration.sql"
  sql synthetic_source -c "insert into synthetic_migrations values (${migration%%_*})"
done
sql synthetic_source <<'SQL'
insert into events values('00000000-0000-0000-0000-000000000001');
insert into event_revisions(event_id,provider,status,starts_at,content_hash)
select id,'fixture','scheduled',now(),repeat('a',64) from events;
insert into event_line_history(provider,league_slug,provider_event_id,book,kind,home_bps,away_bps,starts_at,content_hash)
values ('fixture','nba','1','test','open',5000,5000,now(),repeat('b',64));
SQL
[ "$(sql synthetic_source -U backup_reader -c "select current_setting('transaction_read_only'),has_table_privilege(current_user,'synthetic_rows','UPDATE')")" = 'on|f' ]
local_tool age-keygen -o "$scratch/identity" 2>/dev/null
recipient=$(local_tool age-keygen -y "$scratch/identity")
dump="$scratch/backup.dump.age"
start=$(millis)
local_tool pg_dump --format=custom --no-owner --no-acl -U backup_reader -d synthetic_source |
  local_tool age --recipient "$recipient" --output "$dump"
local_tool node --import tsx server/src/scripts/backup-plan.ts check-file "$dump"
encrypted=$(digest < "$dump")
cp "$dump" "$scratch/readback.age"
[ "$encrypted" = "$(digest < "$scratch/readback.age")" ]
dump_ms=$(( $(millis) - start ))
# Negative controls must fail before any restore.
local_tool age-keygen -o "$scratch/wrong" 2>/dev/null
if local_tool age -d -i "$scratch/wrong" "$dump" >/dev/null 2>&1; then
  echo "Unrelated key accepted" >&2; exit 1
fi
head -c 4096 "$dump" > "$scratch/incomplete.age"
if local_tool age -d -i "$scratch/identity" "$scratch/incomplete.age" >/dev/null 2>&1; then
  echo "Incomplete archive accepted" >&2; exit 1
fi
start=$(millis)
local_tool age --decrypt --identity "$scratch/identity" "$scratch/readback.age" |
  local_tool pg_restore --single-transaction --exit-on-error --no-owner --no-acl -d synthetic_restored
restore_ms=$(( $(millis) - start ))
rows=$(fingerprint synthetic_source)
metadata=$(history synthetic_source)
[ "$rows" = "$(fingerprint synthetic_restored)" ]
[ "$metadata" = "$(history synthetic_restored)" ]
sql synthetic_restored <<'SQL'
do $$
begin
  if (select count(*) from synthetic_rows) <> 200000 or
     (select count(*) from synthetic_notes) <> 5000 or
     (select max(version) from synthetic_migrations) is distinct from 90 then
    raise exception 'Missing data or migration';
  end if;
  begin
    update event_line_history set home_bps=1;
    raise exception 'Line update allowed';
  exception when restrict_violation then null;
  end;
  begin
    delete from event_revisions;
    raise exception 'Event deletion allowed';
  exception when restrict_violation then null;
  end;
  begin
    insert into synthetic_notes(row_id,note) values(-1,'invalid');
    raise exception 'Missing foreign key';
  exception when foreign_key_violation then null;
  end;
end $$;
SQL
# Detect a same-count content change, then rehearse replay on synthetic rows.
sql synthetic_restored -c "update synthetic_notes set note='changed' where id=1"
changed=$(fingerprint synthetic_restored)
[ "$changed" != "$rows" ]
sql synthetic_restored -c "update synthetic_notes set note='fixture 1' where id=1"
sql synthetic_source -c "delete from synthetic_retention where id in (1,2)"
[ "$(sql synthetic_restored -c 'select count(*) from synthetic_retention')" = 3 ]
for pass in 1 2; do
  sql synthetic_restored -c "delete from synthetic_retention where id in (1,2)"
done
[ "$(sql synthetic_restored -c 'select * from synthetic_retention')" = '3|retained' ]
[ "$(sql synthetic_source -c 'select * from synthetic_retention')" = '3|retained' ]
echo "PASS local synthetic recovery: rows=200000 notes=5000 migrations=81,84,90"
echo "dump_encrypt_readback_ms=$dump_ms decrypt_restore_ms=$restore_ms"
echo "row_sha256=$rows history_sha256=$metadata"
echo "PASS reader privileges, readback, negative controls, constraints, history guards, erasure and purge replay"
