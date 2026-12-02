-- Assenze (migrazione 20261202090000): ognuno le proprie, chi pianifica quelle di tutti; orario del permesso;
-- una per persona e giorno; identita' imposta dal server.
\set ON_ERROR_STOP 1
\o /dev/null
insert into auth.users (id) values ('7a000000-0000-4000-8000-000000000001'),('7a000000-0000-4000-8000-000000000002'),
  ('7a000000-0000-4000-8000-000000000003'),('7a000000-0000-4000-8000-000000000004'),('7a000000-0000-4000-8000-000000000005');
insert into public.profili (id, username, nome, ruolo, ruoli, deve_cambiare_password, attivo) values
 ('7a000000-0000-4000-8000-000000000001','as_admin','Admin','admin','{admin,worker}',false,true),
 ('7a000000-0000-4000-8000-000000000002','as_mario','Mario','worker','{worker}',false,true),
 ('7a000000-0000-4000-8000-000000000003','as_anna','Anna','worker','{worker}',false,true),
 ('7a000000-0000-4000-8000-000000000004','as_comp','Comp','company','{company}',false,true),
 ('7a000000-0000-4000-8000-000000000005','as_ex','Ex','worker','{worker}',false,false);
\o
create or replace function pg_temp.come(p_uid text, p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('test.uid', p_uid, true);
  set local role authenticated;
  execute p_sql into r;
  reset role;
  return r;
end $$;
create or replace function pg_temp.negato(p_uid text, p_sql text) returns boolean language plpgsql as $$
begin
  perform pg_temp.come(p_uid, p_sql);
  return false;
exception when insufficient_privilege or check_violation or raise_exception or unique_violation then
  reset role; return true;
end $$;

do $$
declare
  adm text := '7a000000-0000-4000-8000-000000000001'; mario text := '7a000000-0000-4000-8000-000000000002';
  anna text := '7a000000-0000-4000-8000-000000000003'; comp text := '7a000000-0000-4000-8000-000000000004'; ex text := '7a000000-0000-4000-8000-000000000005';
  r jsonb;
begin
  -- l'operaio segna le proprie: ferie (giornata intera) e permesso con orario
  r := pg_temp.come(mario, $q$with x as (insert into public.assenze (operaio_id, data, tipo, creato_da) values ('7a000000-0000-4000-8000-000000000002','2026-12-07','ferie','7a000000-0000-4000-8000-000000000003') returning creato_da) select to_jsonb(x) from x$q$);
  assert r->>'creato_da' = mario, 'creato_da imposto dal server';
  perform pg_temp.come(mario, $q$with x as (insert into public.assenze (operaio_id, data, tipo, dalle, alle) values ('7a000000-0000-4000-8000-000000000002','2026-12-09','permesso','14:00','17:00') returning 1) select to_jsonb(1)$q$);
  -- non per un collega, non due nello stesso giorno, orario obbligatorio per il permesso, niente orario per ferie/malattia
  assert pg_temp.negato(mario, $q$insert into public.assenze (operaio_id, data, tipo) values ('7a000000-0000-4000-8000-000000000003','2026-12-07','ferie') returning to_jsonb(1)$q$), 'operaio: assenze di un collega';
  assert pg_temp.negato(mario, $q$insert into public.assenze (operaio_id, data, tipo) values ('7a000000-0000-4000-8000-000000000002','2026-12-07','malattia') returning to_jsonb(1)$q$), 'due assenze nello stesso giorno';
  assert pg_temp.negato(mario, $q$insert into public.assenze (operaio_id, data, tipo) values ('7a000000-0000-4000-8000-000000000002','2026-12-10','permesso') returning to_jsonb(1)$q$), 'permesso senza orario';
  assert pg_temp.negato(mario, $q$insert into public.assenze (operaio_id, data, tipo, dalle, alle) values ('7a000000-0000-4000-8000-000000000002','2026-12-10','permesso','17:00','14:00') returning to_jsonb(1)$q$), 'orario al contrario';
  assert pg_temp.negato(mario, $q$insert into public.assenze (operaio_id, data, tipo, dalle, alle) values ('7a000000-0000-4000-8000-000000000002','2026-12-11','ferie','08:00','12:00') returning to_jsonb(1)$q$), 'ferie con orario';
  -- lettura: l'operaio vede solo le sue; admin e azienda tutte
  assert (pg_temp.come(anna, $q$select to_jsonb(count(*)) from public.assenze$q$))::int = 0, 'anna non vede le assenze di mario';
  assert (pg_temp.come(mario, $q$select to_jsonb(count(*)) from public.assenze$q$))::int = 2, 'mario vede le sue';
  assert (pg_temp.come(comp, $q$select to_jsonb(count(*)) from public.assenze$q$))::int = 2, 'azienda vede tutte';
  -- l'operaio non modifica ne' elimina quelle dei colleghi (RLS: nessuna riga)
  assert (pg_temp.come(anna, $q$with x as (delete from public.assenze returning 1) select to_jsonb(count(*)) from x$q$))::int = 0, 'anna non elimina';
  -- chi pianifica segna e corregge per tutti; la persona e il giorno non cambiano
  perform pg_temp.come(comp, $q$with x as (insert into public.assenze (operaio_id, data, tipo) values ('7a000000-0000-4000-8000-000000000003','2026-12-07','malattia') returning 1) select to_jsonb(1)$q$);
  r := pg_temp.come(adm, $q$with x as (update public.assenze set tipo = 'ferie', operaio_id = '7a000000-0000-4000-8000-000000000002', data = '2026-12-31' where operaio_id = '7a000000-0000-4000-8000-000000000003' returning operaio_id, data, tipo) select to_jsonb(x) from x$q$);
  assert r->>'operaio_id' = anna and r->>'data' = '2026-12-07' and r->>'tipo' = 'ferie', 'persona e giorno invariati, tipo corretto';
  assert pg_temp.negato(adm, $q$insert into public.assenze (operaio_id, data, tipo) values ('7a000000-0000-4000-8000-000000000004','2026-12-07','ferie') returning to_jsonb(1)$q$), 'azienda non e'' un operaio';
  assert pg_temp.negato(adm, $q$insert into public.assenze (operaio_id, data, tipo) values ('7a000000-0000-4000-8000-000000000005','2026-12-07','ferie') returning to_jsonb(1)$q$), 'operaio disattivato';
  -- account disattivato: non vede e non scrive nemmeno le proprie
  assert (pg_temp.come(ex, $q$select to_jsonb(count(*)) from public.assenze$q$))::int = 0, 'disattivato non legge';
  -- mario elimina la sua
  assert (pg_temp.come(mario, $q$with x as (delete from public.assenze where data = '2026-12-09' returning 1) select to_jsonb(count(*)) from x$q$))::int = 1, 'mario elimina la sua';
  -- anon: nessun accesso
  begin
    set local role anon;
    perform 1 from public.assenze;
    reset role;
    raise exception 'anon legge le assenze';
  exception when insufficient_privilege then reset role;
  end;
end $$;
select 'assenze: ok';
