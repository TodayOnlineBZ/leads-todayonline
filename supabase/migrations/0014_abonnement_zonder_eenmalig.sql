-- Een voorstel kan alleen maandbedragen hebben (abonnement), dus zonder eenmalig bedrag. Voer dit één keer uit in de SQL Editor.
alter table public.proposals drop constraint if exists proposals_price_cents_check;
alter table public.proposals drop constraint if exists proposals_final_cents_check;
alter table public.proposals add constraint proposals_price_cents_check check (price_cents >= 0);
alter table public.proposals add constraint proposals_final_cents_check check (final_cents >= 0);
