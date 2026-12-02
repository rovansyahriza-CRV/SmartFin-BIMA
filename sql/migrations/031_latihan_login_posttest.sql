-- 031 · Aplikasi latihan SMMS: login dengan password asli + post-test di dalam aplikasi latihan
-- - latihan_login: cek password paswordTbl (verify_login, batas 5x salah / 15 menit seperti login SMMS),
--   cek orang itu peserta sesi tsb, lalu buat token sesi latihan (8 jam). Token ini TIDAK berlaku
--   untuk SMMS/SmartFin; hanya untuk RPC latihan_* di bawah.
-- - latihan_status: nilai post-test, sisa percobaan, nilai praktik (yang sudah diambil trainer),
--   nilai akhir, status lulus (read-only).
-- - latihan_quiz_start / latihan_quiz_submit: post-test sama persis dengan SmartFin (bank soal, jumlah
--   soal, waktu, maks percobaan, penilaian di server). Hasil masuk ke finance.training_attempt yang
--   sama, jadi jatah percobaan dan nilai sama di SmartFin maupun aplikasi latihan.

create table if not exists finance.latihan_session (
  token_hash bytea primary key,
  result_id bigint not null references finance.training_result(result_id) on delete cascade,
  employee_id bigint not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table finance.latihan_session enable row level security;
revoke all on finance.latihan_session from public, anon, authenticated;

-- Sesi latihan dari token (null bila tidak valid / habis).
create or replace function finance.latihan_result(p_token text)
returns finance.training_result language plpgsql stable security definer set search_path to '' as $$
declare r finance.training_result%rowtype;
begin
  if p_token is null or length(p_token) <> 64 then raise exception 'Sesi latihan tidak valid. Silakan login lagi.' using errcode = '28000'; end if;
  select x.* into r from finance.latihan_session s join finance.training_result x on x.result_id = s.result_id
   where s.token_hash = sha256(convert_to(p_token, 'UTF8')) and s.expires_at > now();
  if r.result_id is null then raise exception 'Sesi latihan habis. Silakan login lagi.' using errcode = '28000'; end if;
  return r;
end; $$;

create or replace function public.latihan_login(p_result_id bigint, p_password text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r finance.training_result%rowtype; s finance.training_session%rowtype; u record; attempts int; token text;
begin
  if p_result_id is null or p_password is null or length(p_password) > 1024 then return jsonb_build_object('error', 'Login gagal'); end if;
  select * into r from finance.training_result where result_id = p_result_id;
  if r.result_id is null then return jsonb_build_object('error', 'Peserta tidak terdaftar di sesi training ini.'); end if;
  select * into s from finance.training_session where session_id = r.session_id;
  if s.module_no < 11 then return jsonb_build_object('error', 'Aplikasi latihan hanya untuk modul SMMS.'); end if;
  -- batas percobaan sama dengan login SMMS (per karyawan, 5x / 15 menit)
  perform pg_advisory_xact_lock(hashtextextended('operational-login:' || r.employee_id::text, 0));
  delete from operational.login_attempts where window_start < now() - interval '15 minutes';
  select a.attempts into attempts from operational.login_attempts a where employee_id = r.employee_id;
  if attempts >= 5 then return jsonb_build_object('error', 'Terlalu banyak percobaan. Tunggu 15 menit.'); end if;
  insert into operational.login_attempts values (r.employee_id, 1, now())
    on conflict (employee_id) do update set attempts = operational.login_attempts.attempts + 1;
  select * into u from public.verify_login(r.employee_id, p_password) limit 1;
  if u.id is null then return jsonb_build_object('error', 'Password salah. Gunakan password SMMS / Fusion4 Anda.'); end if;
  delete from operational.login_attempts where employee_id = r.employee_id;
  if r.latihan_kode is null then
    update finance.training_result set latihan_kode = finance.latihan_new_kode() where result_id = r.result_id returning * into r;
  end if;
  token := encode(extensions.gen_random_bytes(32), 'hex');
  delete from finance.latihan_session where expires_at < now();
  insert into finance.latihan_session (token_hash, result_id, employee_id, expires_at)
  values (sha256(convert_to(token, 'UTF8')), r.result_id, r.employee_id, now() + interval '8 hours');
  return jsonb_build_object('token', token, 'expiresAt', now() + interval '8 hours', 'result_id', r.result_id,
    'nama', r.employee_name, 'module_no', s.module_no, 'module_name', (select name from finance.training_module where module_no = s.module_no),
    'session_date', s.session_date, 'kode', r.latihan_kode);
end; $$;

create or replace function public.latihan_logout(p_token text)
returns jsonb language sql security definer set search_path to '' as $$
  delete from finance.latihan_session where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  select jsonb_build_object('ok', true);
$$;

create or replace function public.latihan_status(p_token text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r finance.training_result%rowtype; m finance.training_module%rowtype; v_max int; c record;
begin
  r := finance.latihan_result(p_token);
  select mm.* into m from finance.training_module mm join finance.training_session s on s.module_no = mm.module_no where s.session_id = r.session_id;
  update finance.training_attempt set status = 'EXPIRED', score = 0, correct = 0, submitted_at = expires_at
   where result_id = r.result_id and status = 'OPEN' and expires_at + interval '1 minute' < now();
  select * into r from finance.training_result where result_id = r.result_id;
  select t.cert_no, t.revoked_at into c from finance.training_cert t where t.result_id = r.result_id;
  v_max := finance.training_setting('training_quiz_max_attempts', 3)::int;
  return jsonb_build_object(
    'nama', r.employee_name, 'module_no', m.module_no, 'module_name', m.name,
    'pass_score', finance.training_setting('training_pass_score', 70),
    'quiz_count', finance.training_setting('training_quiz_count', 10), 'quiz_minutes', finance.training_setting('training_quiz_minutes', 20),
    'max_attempts', v_max,
    'attempts_used', (select count(*) from finance.training_attempt a where a.result_id = r.result_id and a.status in ('SUBMITTED','EXPIRED')),
    'open_attempt', (select a.attempt_id from finance.training_attempt a where a.result_id = r.result_id and a.status = 'OPEN' limit 1),
    'questions_ready', (select count(*) from finance.training_question q where q.module_no = m.module_no and q.is_active),
    'score', r.score, 'practice_mode', m.practice_mode, 'w_test', m.w_test, 'w_practice', m.w_practice,
    'min_test', m.min_test, 'min_practice', m.min_practice,
    'practice_score', r.practice_score, 'practice_status', r.practice_status, 'final_score', r.final_score,
    'passed', r.passed, 'cert_no', case when c.revoked_at is null then c.cert_no end);
end; $$;

create or replace function public.latihan_quiz_start(p_token text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r finance.training_result%rowtype; v_mod smallint; v_n int; v_used int; v_max int; v_min int;
        a finance.training_attempt%rowtype; v_items jsonb;
begin
  r := finance.latihan_result(p_token);
  select * into r from finance.training_result where result_id = r.result_id for update;
  select module_no into v_mod from finance.training_session where session_id = r.session_id;
  update finance.training_attempt set status = 'EXPIRED', score = 0, correct = 0, submitted_at = expires_at
   where result_id = r.result_id and status = 'OPEN' and expires_at + interval '1 minute' < now();
  select * into a from finance.training_attempt where result_id = r.result_id and status = 'OPEN';
  if a.attempt_id is null then
    if r.score is not null and r.score >= finance.training_setting('training_pass_score', 70) then
      raise exception 'Post-test sesi ini sudah lulus (nilai %).', r.score;
    end if;
    v_max := finance.training_setting('training_quiz_max_attempts', 3)::int;
    select count(*) into v_used from finance.training_attempt where result_id = r.result_id and status in ('SUBMITTED','EXPIRED');
    if v_used >= v_max then raise exception 'Batas % percobaan sudah habis. Hubungi trainer untuk remedial.', v_max; end if;
    v_n := finance.training_setting('training_quiz_count', 10)::int;
    v_min := finance.training_setting('training_quiz_minutes', 20)::int;
    if (select count(*) from finance.training_question where module_no = v_mod and is_active) < v_n then
      raise exception 'Bank soal modul ini belum cukup (perlu % soal aktif). Hubungi trainer.', v_n;
    end if;
    select jsonb_agg(jsonb_build_object('q', q.question_id,
             'p', (select jsonb_agg(x order by random()) from generate_series(0, 3) x)) order by random())
      into v_items
      from (select question_id from finance.training_question where module_no = v_mod and is_active order by random() limit v_n) q;
    insert into finance.training_attempt (result_id, items, total, expires_at)
    values (r.result_id, v_items, v_n, now() + make_interval(mins => v_min)) returning * into a;
  end if;
  return jsonb_build_object('attempt_id', a.attempt_id, 'expires_at', a.expires_at, 'total', a.total, 'server_now', now(),
    'questions', (select jsonb_agg(jsonb_build_object('no', it.ord, 'question', q.question,
                     'options', (select jsonb_agg(q.options -> (pp.v::int) order by pp.o)
                                   from jsonb_array_elements_text(it.e -> 'p') with ordinality pp(v, o)))
                   order by it.ord)
                    from jsonb_array_elements(a.items) with ordinality it(e, ord)
                    join finance.training_question q on q.question_id = (it.e ->> 'q')::bigint));
end; $$;

create or replace function public.latihan_quiz_submit(p_token text, p_attempt_id bigint, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r finance.training_result%rowtype; a finance.training_attempt%rowtype; v_ok int; v_score numeric; c record;
begin
  r := finance.latihan_result(p_token);
  select * into a from finance.training_attempt where attempt_id = p_attempt_id for update;
  if a.attempt_id is null then raise exception 'Percobaan tidak ditemukan'; end if;
  if a.result_id <> r.result_id then raise exception 'Percobaan ini bukan milik Anda.' using errcode = '42501'; end if;
  if a.status <> 'OPEN' then raise exception 'Percobaan ini sudah ditutup (status %).', a.status; end if;
  if jsonb_typeof(coalesce(p_answers, '[]'::jsonb)) <> 'array' then raise exception 'Format jawaban tidak valid'; end if;
  if now() > a.expires_at + interval '1 minute' then
    update finance.training_attempt set status = 'EXPIRED', score = 0, correct = 0, submitted_at = now() where attempt_id = a.attempt_id;
    perform finance.training_recalc(a.result_id);
    raise exception 'Waktu post-test sudah habis. Percobaan ini dihitung nilai 0.';
  end if;
  select count(*) into v_ok
    from jsonb_array_elements(a.items) with ordinality it(e, ord)
    join finance.training_question q on q.question_id = (it.e ->> 'q')::bigint
   where jsonb_typeof(p_answers -> (it.ord::int - 1)) = 'number'
     and (p_answers ->> (it.ord::int - 1))::int between 0 and 3
     and ((it.e -> 'p') ->> ((p_answers ->> (it.ord::int - 1))::int))::int = q.answer_idx;
  v_score := round(v_ok * 100.0 / greatest(a.total, 1), 2);
  update finance.training_attempt set answers = p_answers, correct = v_ok, score = v_score, status = 'SUBMITTED', submitted_at = now()
   where attempt_id = a.attempt_id;
  perform finance.training_recalc(a.result_id);
  select x.passed, x.score as best, x.final_score, t.cert_no, t.revoked_at into c
    from finance.training_result x left join finance.training_cert t on t.result_id = x.result_id where x.result_id = a.result_id;
  return jsonb_build_object('score', v_score, 'correct', v_ok, 'total', a.total, 'best', c.best,
    'pass_score', finance.training_setting('training_pass_score', 70),
    'quiz_passed', v_score >= finance.training_setting('training_pass_score', 70),
    'final_score', c.final_score, 'passed', c.passed, 'cert_no', case when c.revoked_at is null then c.cert_no end);
end; $$;

revoke all on function finance.latihan_result(text) from public, anon, authenticated;
grant execute on function public.latihan_login(bigint, text) to anon, authenticated;
grant execute on function public.latihan_logout(text) to anon, authenticated;
grant execute on function public.latihan_status(text) to anon, authenticated;
grant execute on function public.latihan_quiz_start(text) to anon, authenticated;
grant execute on function public.latihan_quiz_submit(text, bigint, jsonb) to anon, authenticated;
