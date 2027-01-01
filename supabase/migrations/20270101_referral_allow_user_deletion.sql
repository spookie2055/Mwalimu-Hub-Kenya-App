-- Referral ledgers stay immutable, but deleting a user may blank the reference to that account.
create or replace function public.prevent_referral_ledger_mutation() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_col text;
  v_cleared boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    foreach v_col in array array['referrer_user_id','referred_user_id','actor_user_id'] loop
      if v_old ->> v_col is not null and v_new ->> v_col is null
         and not exists (select 1 from auth.users u where u.id = (v_old ->> v_col)::uuid) then
        v_old := v_old - v_col;
        v_new := v_new - v_col;
        v_cleared := true;
      end if;
    end loop;
    if v_cleared and v_old = v_new then
      return new;
    end if;
  end if;
  raise exception 'Referral financial ledger records are immutable. Insert a reversal entry instead.';
end;
$$;
revoke execute on function public.prevent_referral_ledger_mutation() from public, anon, authenticated;
