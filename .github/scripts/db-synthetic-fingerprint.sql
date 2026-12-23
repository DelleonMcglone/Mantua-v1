-- Shared by the manual storage workflow and local recovery rehearsal.
-- Stream deterministic row hashes rather than aggregating the dump in memory.
select 'rows', count(*) from synthetic_rows;
select 'notes', count(*) from synthetic_notes;
select id, encode(sha256(convert_to(json_build_array(label, amount)::text,'UTF8')), 'hex')
from synthetic_rows order by id;
select id, encode(sha256(convert_to(json_build_array(row_id, note)::text,'UTF8')), 'hex')
from synthetic_notes order by id;
select conrelid::regclass::text, conname, pg_get_constraintdef(oid), convalidated
from pg_constraint where conrelid in ('synthetic_rows'::regclass,'synthetic_notes'::regclass)
order by 1,2;
select last_value, is_called from synthetic_notes_id_seq;
