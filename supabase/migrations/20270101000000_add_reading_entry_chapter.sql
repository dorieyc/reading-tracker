alter table public.reading_entries
  add column if not exists chapter text;

notify pgrst, 'reload schema';
