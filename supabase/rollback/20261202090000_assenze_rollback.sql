-- Annulla 20261202090000_assenze.sql: elimina la tabella delle assenze (e le assenze segnate) e il suo trigger.
-- Rapportini, interventi e orari della giornata non cambiano.
drop table if exists public.assenze;
drop function if exists public.controlla_assenza();
