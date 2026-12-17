-- Nieuwe laag in het spelmodel: het partnerspel (zie 20261217110000_partnerspellen.sql).
--
-- Een waarde aan een enum toevoegen moet in een eigen migratie: Postgres laat
-- een nieuwe enumwaarde pas gebruiken nadat de transactie is afgesloten.
alter type public.game_layer add value if not exists 'partner' before 'client';
