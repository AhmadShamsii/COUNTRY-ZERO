-- Pin search_path on the two trigger functions (Supabase advisor: function_search_path_mutable).
alter function public.forbid_mutation() set search_path = public, pg_temp;
alter function public.challenges_guard() set search_path = public, pg_temp;
