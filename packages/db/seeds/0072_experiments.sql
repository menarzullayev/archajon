-- 0072 seed: experiments in both states, and assignments of synthetic people to every variant. Re-runnable. Synthetic ids only.
insert into core.experiments(key, variants, active, started_at) values
  ('paused_copy', '["a", "b"]', false, null)
on conflict (key) do nothing;

insert into core.users(id, first_name)
select x, 'Exp ' || x from generate_series(9000400000001, 9000400000006) x
on conflict (id) do nothing;

insert into core.experiment_assignments(user_id, experiment, variant)
select x, 'home_share_label', case when x % 2 = 0 then 'share' else 'short' end
from generate_series(9000400000001, 9000400000006) x
on conflict (user_id, experiment) do nothing;

insert into core.experiment_assignments(user_id, experiment, variant)
select x, 'paused_copy', case when x % 2 = 0 then 'a' else 'b' end
from generate_series(9000400000001, 9000400000002) x
on conflict (user_id, experiment) do nothing;
