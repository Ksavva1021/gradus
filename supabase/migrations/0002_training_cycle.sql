-- cycle: workout ids in order, null = rest day. Training follows the cycle, not the calendar.
alter table public.settings add column cycle jsonb not null default '[]';
alter table public.workouts add column cue text check (char_length(cue) <= 1000);
-- imported: results copied from a paper log book, so their date isn't a real training day.
alter table public.sessions add column imported boolean not null default false;
