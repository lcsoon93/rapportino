#!/bin/bash
# Prova migrazioni, RLS e rollback su Postgres 16 LOCALE/CI (mai sul progetto vero).
# Uso locale: bash tests/sql/esegui.sh  (serve: pg_ctlcluster 16 main start, utente postgres)
# In CI impostare PGHOST/PGPORT/PGUSER/PGPASSWORD: psql viene chiamato direttamente.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${SQL_TEST_DB:-prova_rapportino_ai}
DB_IMPORTA=${SQL_TEST_DB_IMPORTA:-prova_rapportino_importa}
W=$(mktemp -d /tmp/rapportino-sql.XXXX); chmod 755 "$W"
trap 'rm -rf "$W"' EXIT
cp supabase/migrations/*.sql tests/sql/*.sql "$W"/; chmod 644 "$W"/*.sql
psql_pg(){
  if [ -n "${PGHOST:-}" ]; then
    # In CI l'errore Postgres va anche come annotazione GitHub, visibile senza aprire i log.
    local err; err=$(mktemp)
    if PGOPTIONS=--client-min-messages=warning psql -X -q -v ON_ERROR_STOP=1 "$@" 2>"$err"; then
      rm -f "$err"
    else
      local rc=$?
      cat "$err" >&2
      echo "::error::psql $*: $(tr '\n' ' ' < "$err")" >&2
      rm -f "$err"
      return $rc
    fi
  else
    # Uso locale storico: il cluster appartiene all'utente postgres.
    local argomenti=""
    local a
    for a in "$@"; do argomenti="$argomenti $(printf '%q' "$a")"; done
    su postgres -c "PGOPTIONS=--client-min-messages=warning psql -X -q -v ON_ERROR_STOP=1$argomenti"
  fi
}
psql_pg -c "drop database if exists $DB" >/dev/null
psql_pg -c "create database $DB" >/dev/null
psql_pg -d "$DB" -f "$W/stub-supabase.sql" >/dev/null
for f in $(cd "$W" && ls 20*.sql | sort); do psql_pg -d "$DB" -f "$W/$f" >/dev/null; done
psql_pg -d "$DB" -c 'grant all on all tables in schema public to service_role' >/dev/null
psql_pg -d "$DB" -t -f "$W/limiti-ai.sql"
psql_pg -d "$DB" -t -f "$W/rls-ai.sql"
psql_pg -d "$DB" -t -f "$W/clienti.sql"
# scheda cliente evoluta: controlli, rollback e nuova applicazione (ripetibile)
psql_pg -d "$DB" -t -f "$W/scheda-cliente.sql"
psql_pg -d "$DB" -t -f "$W/telegram.sql"
psql_pg -d "$DB" -t -f "$W/assenze.sql"
# assenze: rollback e nuova applicazione (ripetibile)
cp supabase/rollback/20261202090000_assenze_rollback.sql "$W"/; chmod 644 "$W"/*.sql
psql_pg -d "$DB" -f "$W/20261202090000_assenze_rollback.sql" >/dev/null
psql_pg -d "$DB" -t -c "select 'rollback assenze: ' || (case when to_regclass('public.assenze') is null then 'ok' else 'ERRORE' end)"
psql_pg -d "$DB" -f "$W/20261202090000_assenze.sql" >/dev/null
psql_pg -d "$DB" -f "$W/20261202090000_assenze.sql" >/dev/null
echo " assenze riapplicate due volte: ok"
cp supabase/rollback/20261128090000_scheda_cliente_rollback.sql "$W"/; chmod 644 "$W"/*.sql
psql_pg -d "$DB" -f "$W/20261128090000_scheda_cliente_rollback.sql" >/dev/null
psql_pg -d "$DB" -t -c "select 'rollback scheda cliente: ' || (case when to_regclass('public.impianti_cliente') is null and to_regclass('public.documenti_cliente') is null and not exists (select 1 from information_schema.columns where table_name='clienti' and column_name='sedi') and to_regclass('public.clienti') is not null then 'ok' else 'ERRORE' end)"
# rollback dell'anagrafica e nuova applicazione (la migrazione e' ripetibile)
cp supabase/rollback/20261116090000_anagrafica_clienti_rollback.sql "$W"/; chmod 644 "$W"/*.sql
psql_pg -d "$DB" -f "$W/20261116090000_anagrafica_clienti_rollback.sql" >/dev/null
psql_pg -d "$DB" -t -c "select 'rollback: ' || (case when to_regclass('public.clienti') is null and not exists (select 1 from information_schema.columns where table_name='rapportini' and column_name='cliente_id') then 'ok' else 'ERRORE' end)"
psql_pg -d "$DB" -f "$W/20261116090000_anagrafica_clienti.sql" >/dev/null
psql_pg -d "$DB" -f "$W/20261116090000_anagrafica_clienti.sql" >/dev/null
echo " migrazione riapplicata due volte: ok"
psql_pg -d "$DB" -f "$W/20261128090000_scheda_cliente.sql" >/dev/null
psql_pg -d "$DB" -f "$W/20261128090000_scheda_cliente.sql" >/dev/null
echo " scheda cliente riapplicata due volte: ok"
cp supabase/rollback/20261128120000_telegram_bot_rollback.sql "$W"/; chmod 644 "$W"/*.sql
psql_pg -d "$DB" -f "$W/20261128120000_telegram_bot_rollback.sql" >/dev/null
psql_pg -d "$DB" -f "$W/20261128120000_telegram_bot.sql" >/dev/null
psql_pg -d "$DB" -f "$W/20261128120000_telegram_bot.sql" >/dev/null
echo " bot telegram: rollback e riapplicazione ok"
psql_pg -d "$DB" -t -c "select 'fuori programma: ' || (case when (select column_default from information_schema.columns where table_name='rapportini' and column_name='fuori_programma') = 'false' then 'ok' else 'ERRORE' end)"
cp supabase/rollback/20261129090000_rapportini_fuori_programma_rollback.sql "$W"/; chmod 644 "$W"/*.sql
psql_pg -d "$DB" -f "$W/20261129090000_rapportini_fuori_programma_rollback.sql" >/dev/null
psql_pg -d "$DB" -f "$W/20261129090000_rapportini_fuori_programma.sql" >/dev/null
psql_pg -d "$DB" -f "$W/20261129090000_rapportini_fuori_programma.sql" >/dev/null
echo " fuori programma: rollback e riapplicazione ok"
psql_pg -c "drop database $DB" >/dev/null

# Importazione storica: database separato, perche' il test inserisce profili e dati propri.
psql_pg -c "drop database if exists $DB_IMPORTA" >/dev/null
psql_pg -c "create database $DB_IMPORTA" >/dev/null
psql_pg -d "$DB_IMPORTA" -f "$W/stub-supabase.sql" >/dev/null
for f in $(cd "$W" && ls 20*.sql | sort); do psql_pg -d "$DB_IMPORTA" -f "$W/$f" >/dev/null; done
psql_pg -d "$DB_IMPORTA" -c 'grant all on all tables in schema public to service_role' >/dev/null
psql_pg -d "$DB_IMPORTA" -t -f "$W/importa-rapporti-vecchi.sql"
psql_pg -c "drop database $DB_IMPORTA" >/dev/null

echo "SQL: tutti i controlli superati"
