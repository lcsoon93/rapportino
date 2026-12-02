-- Assenze del personale: ferie, malattia, permesso. Una riga per persona e giorno.
-- Ferie e malattia valgono la giornata intera; il permesso ha l'orario (dalle-alle).
-- Chi vede e scrive:
--   - ognuno le proprie (operai e amministratore: chi lavora sul campo, come per i rapportini);
--   - chi pianifica (amministratore, azienda) quelle di tutti.
-- Il report ore del mese le mostra per operaio e le toglie dal monte ore (calcolo nell'app).
-- Solo tabella nuova, trigger e policy: nessun dato esistente modificato. Ripetibile.
-- Annullamento: supabase/rollback/20261202090000_assenze_rollback.sql

create table if not exists public.assenze (
  id uuid primary key default gen_random_uuid(),
  operaio_id uuid not null references public.profili(id),
  data date not null,
  tipo text not null check (tipo in ('ferie', 'malattia', 'permesso')),
  dalle time,
  alle time,
  note text not null default '' check (length(note) <= 300),
  creato_da uuid not null references public.profili(id),
  creato_il timestamptz not null default now(),
  aggiornato_il timestamptz not null default now(),
  -- permesso: orario obbligatorio e coerente; ferie e malattia: giornata intera, senza orario
  constraint assenze_orario check (
    (tipo = 'permesso' and dalle is not null and alle is not null and alle > dalle)
    or (tipo <> 'permesso' and dalle is null and alle is null)),
  constraint assenze_unica unique (operaio_id, data)
);
create index if not exists assenze_data on public.assenze (data);

-- identita' imposta dal server: chi crea, quando; la persona e il giorno non cambiano (si elimina e si ricrea)
create or replace function public.controlla_assenza() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;          -- service_role / pannello
  if tg_op = 'INSERT' then
    new.creato_da := auth.uid();
    new.creato_il := now();
    -- solo per account attivi che lavorano sul campo (come le ore dei rapportini)
    if not exists (select 1 from public.profili p where p.id = new.operaio_id and p.attivo and p.ruolo in ('worker', 'admin')) then
      raise exception 'Le assenze si segnano solo per operai attivi' using errcode = '42501';
    end if;
  else
    new.creato_da := old.creato_da;
    new.creato_il := old.creato_il;
    new.operaio_id := old.operaio_id;
    new.data := old.data;
  end if;
  new.aggiornato_il := now();
  return new;
end $$;
revoke execute on function public.controlla_assenza() from public, anon, authenticated;
drop trigger if exists assenze_controllo on public.assenze;
create trigger assenze_controllo before insert or update on public.assenze
  for each row execute function public.controlla_assenza();

alter table public.assenze enable row level security;
revoke all on public.assenze from anon;
revoke truncate, references, trigger on public.assenze from authenticated;
grant select, insert, update, delete on public.assenze to authenticated;

drop policy if exists assenze_lettura on public.assenze;
drop policy if exists assenze_inserimento on public.assenze;
drop policy if exists assenze_modifica on public.assenze;
drop policy if exists assenze_eliminazione on public.assenze;
create policy assenze_lettura on public.assenze for select to authenticated
  using ((operaio_id = (select auth.uid()) and (select public.mio_ruolo()) is not null) or (select public.pianifica()));
create policy assenze_inserimento on public.assenze for insert to authenticated
  with check ((operaio_id = (select auth.uid()) and (select public.compila())) or (select public.pianifica()));
create policy assenze_modifica on public.assenze for update to authenticated
  using ((operaio_id = (select auth.uid()) and (select public.compila())) or (select public.pianifica()))
  with check ((operaio_id = (select auth.uid()) and (select public.compila())) or (select public.pianifica()));
create policy assenze_eliminazione on public.assenze for delete to authenticated
  using ((operaio_id = (select auth.uid()) and (select public.compila())) or (select public.pianifica()));
