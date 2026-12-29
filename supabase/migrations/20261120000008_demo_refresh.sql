-- BookFlow AI · keeps the two demo businesses alive for the public demo.
-- Fills any day in [-60, +10] with fewer than four appointments, using seeded customers only.
-- It never edits or removes appointments made by visitors, and does nothing for real businesses.
create or replace function public.refresh_demo_data()
returns int language plpgsql volatile security definer set search_path = public as $$
declare
  biz public.businesses;
  st record;
  v_service public.services;
  v_customer uuid;
  v_start timestamptz;
  v_id uuid;
  v_today date;
  v_day date;
  v_prefix text;
  v_hour int;
  v_seed int;
  v_count int := 0;
begin
  for biz in select * from public.businesses where id in (
    '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')
  loop
    v_prefix := case when biz.id = '11111111-1111-1111-1111-111111111111' then '+5730012345__' else '+5255123456__' end;
    v_today := (now() at time zone biz.timezone)::date;

    -- Seeded appointments that already happened are closed.
    update public.bookings b set status = 'completed'
    from public.customers c
    where c.id = b.customer_id and b.business_id = biz.id and c.phone like v_prefix
      and b.status = 'confirmed' and b.ends_at < now();

    for v_day in select d::date from generate_series(v_today - 60, v_today + 10, interval '1 day') d loop
      continue when (
        select count(*) from public.bookings
        where business_id = biz.id and (starts_at at time zone biz.timezone)::date = v_day and status <> 'cancelled'
      ) >= 4;
      for st in
        select s.id, w.start_time, w.end_time, row_number() over (order by s.id)::int as pos
        from public.staff s
        join lateral (
          select min(start_time) as start_time, max(end_time) as end_time
          from public.working_hours where staff_id = s.id and weekday = extract(dow from v_day)::int
        ) w on w.start_time is not null
        where s.business_id = biz.id and s.is_active
      loop
        -- Two or three appointments per person, two hours or more apart.
        for v_hour in 0..(2 - (v_day - date '2026-01-01' + st.pos) % 2) loop
          v_seed := (v_day - date '2026-01-01') * 7 + st.pos * 3 + v_hour * 5;
          v_start := (v_day + st.start_time + make_interval(hours => v_hour * 3 + st.pos % 2)) at time zone biz.timezone;

          select s.* into v_service from public.services s
          join public.staff_services ss on ss.service_id = s.id
          where ss.staff_id = st.id and s.is_active order by md5(s.id::text || v_seed) limit 1;
          continue when not found;
          continue when (v_start at time zone biz.timezone + make_interval(mins => v_service.duration_min))::time > st.end_time;

          select id into v_customer from public.customers
          where business_id = biz.id and phone like v_prefix order by md5(id::text || v_seed) limit 1;
          continue when not found;

          begin
            insert into public.bookings (
              business_id, customer_id, staff_id, service_id, starts_at, ends_at,
              status, source, price, created_at, customer_confirmed_at
            ) values (
              biz.id, v_customer, st.id, v_service.id, v_start,
              v_start + make_interval(mins => v_service.duration_min),
              case when v_start > now() then 'confirmed'
                   when v_seed % 13 = 0 then 'no_show' else 'completed' end::public.booking_status,
              (array['whatsapp', 'web', 'whatsapp', 'admin'])[1 + v_seed % 4]::public.booking_source,
              v_service.price, least(now(), v_start - interval '2 days'),
              case when v_day between v_today and v_today + 1 and v_seed % 3 > 0 then now() end
            ) returning id into v_id;
            -- Seeded phone numbers must never be messaged.
            delete from public.reminders where booking_id = v_id;
            v_count := v_count + 1;
          exception when exclusion_violation then
            null; -- the slot is taken
          end;
        end loop;
      end loop;
    end loop;
  end loop;
  return v_count;
end;
$$;
revoke execute on function public.refresh_demo_data() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bookflow-refresh-demo', '15 8 * * *', 'select public.refresh_demo_data()');
  end if;
end;
$$;
