-- =====================================================================
-- SmartFin BIMA — Migration 019: Training terintegrasi, post-test otomatis, sertifikat ber-QR, gerbang approval
-- Status : ✅ Sudah dijalankan (29 Nov 2026 — dipasang dalam 3 bagian: 019a core, 019b rpc, 019c seed)
--
-- 1. Sesi training per modul (1–7). Admin training (FIN-TRN / ALL) mendaftarkan peserta ke sesi.
-- 2. POST-TEST OTOMATIS: peserta mengerjakan soal pilihan ganda di menu Training. Sistem mengambil
--    training_quiz_count soal acak dari bank soal modul (urutan pilihan juga diacak per percobaan),
--    batas waktu training_quiz_minutes, maks training_quiz_max_attempts percobaan per sesi.
--    Nilai = % jawaban benar, dihitung server; kunci jawaban tidak pernah dikirim ke peserta.
--    Nilai peserta = nilai tertinggi dari percobaan yang dikumpulkan.
-- 3. PRAKTIK: trainer mencentang checklist praktik per modul. Praktik lulus = semua langkah aktif tercentang.
-- 4. Lulus = nilai >= training_pass_score (default 70) DAN praktik lulus → sertifikat terbit otomatis:
--    nomor SF-TRN/yyyy/mm/nnnn + kode QR 'SF-' + 16 hex (verifikasi.html yang sama dengan BBK).
--    Bila kemudian tidak lulus lagi (mis. checklist dikurangi), sertifikat dicabut; lulus lagi → aktif lagi.
-- 5. Gerbang approval (Opsi B): fungsi approval dipetakan ke modul (finance.training_gate). Bila gerbang
--    modul dinyalakan, finance.check_session menolak approval dari akun tanpa sertifikat aktif modul itu.
--    Default semua gerbang MATI. Akun ALL dikecualikan.
-- 6. Bank soal & checklist awal (12 soal + 4–5 langkah per modul) disertakan sebagai draft untuk direview trainer.
-- 7. Menyalakan gerbang dan mengubah pengaturan hanya ALL.
-- =====================================================================

-- ---------- master modul & pemetaan gerbang ----------
create table if not exists finance.training_module (
  module_no  smallint primary key check (module_no between 1 and 20),
  name       text not null,
  gate_on    boolean not null default false,
  gate_by    text,
  gate_at    timestamptz
);
alter table finance.training_module enable row level security;

insert into finance.training_module (module_no, name) values
  (1, 'Kas & Kasbon'), (2, 'Hutang Vendor (AP)'), (3, 'Pembayaran Vendor'), (4, 'Bank'),
  (5, 'Payroll'), (6, 'Pendanaan'), (7, 'Piutang Klien (AR)')
on conflict (module_no) do nothing;

create table if not exists finance.training_gate (
  fn_name    text primary key,
  module_no  smallint not null references finance.training_module(module_no)
);
alter table finance.training_gate enable row level security;

insert into finance.training_gate (fn_name, module_no) values
  ('fin_decide_cash', 1), ('fin_decide_expense', 1),
  ('fin_approve_invoice', 2),
  ('fin_approve_payment', 3),
  ('fin_decide_bank_txn', 4), ('fin_approve_recon', 4),
  ('fin_decide_payroll_payment', 5),
  ('fin_decide_loan', 6), ('fin_decide_loan_txn', 6),
  ('fin_decide_ar_invoice', 7), ('fin_decide_ar_receipt', 7)
on conflict (fn_name) do nothing;

insert into finance.setting (key, value, notes) values
  ('training_pass_score', '70', 'Nilai minimal post-test training (0–100). Lulus = nilai >= ini dan semua checklist praktik tercentang.'),
  ('training_director_name', '', 'Nama Director penanda tangan sertifikat training. Kosong = tertulis "Director" saja.'),
  ('training_quiz_count', '10', 'Jumlah soal post-test per percobaan (diambil acak dari bank soal modul).'),
  ('training_quiz_minutes', '20', 'Batas waktu post-test (menit).'),
  ('training_quiz_max_attempts', '3', 'Maksimal percobaan post-test per peserta per sesi. Trainer bisa mereset.')
on conflict (key) do nothing;

-- ---------- bank soal & checklist praktik ----------
create table if not exists finance.training_question (
  question_id  bigserial primary key,
  module_no    smallint not null references finance.training_module(module_no),
  question     text not null,
  options      jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  answer_idx   smallint not null check (answer_idx between 0 and 3),
  explanation  text,
  is_active    boolean not null default true,
  created_by   text,
  updated_at   timestamptz not null default now()
);
alter table finance.training_question enable row level security;

create table if not exists finance.training_check_item (
  item_id    bigserial primary key,
  module_no  smallint not null references finance.training_module(module_no),
  seq        smallint not null default 1,
  label      text not null,
  is_active  boolean not null default true
);
alter table finance.training_check_item enable row level security;

-- ---------- sesi, peserta, percobaan, sertifikat ----------
create table if not exists finance.training_session (
  session_id    bigserial primary key,
  module_no     smallint not null references finance.training_module(module_no),
  session_date  date not null,
  trainer_id    bigint,
  trainer_name  text not null,
  location      text,
  notes         text,
  created_by    text,
  created_at    timestamptz not null default now()
);
alter table finance.training_session enable row level security;

create table if not exists finance.training_result (
  result_id      bigserial primary key,
  session_id     bigint not null references finance.training_session(session_id) on delete cascade,
  employee_id    bigint not null,
  employee_name  text not null,
  score          numeric(5,2) check (score between 0 and 100),
  practice       jsonb not null default '{}'::jsonb,
  practice_ok    boolean not null default false,
  passed         boolean not null default false,
  notes          text,
  enrolled_by    text,
  enrolled_at    timestamptz not null default now(),
  practice_by    text,
  practice_at    timestamptz,
  unique (session_id, employee_id)
);
alter table finance.training_result enable row level security;

create table if not exists finance.training_attempt (
  attempt_id    bigserial primary key,
  result_id     bigint not null references finance.training_result(result_id) on delete cascade,
  items         jsonb not null,
  answers       jsonb,
  correct       smallint,
  total         smallint not null,
  score         numeric(5,2),
  status        text not null default 'OPEN' check (status in ('OPEN','SUBMITTED','EXPIRED','RESET')),
  started_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  submitted_at  timestamptz
);
alter table finance.training_attempt enable row level security;
create index if not exists training_attempt_result on finance.training_attempt (result_id);

create table if not exists finance.training_cert (
  cert_id        bigserial primary key,
  cert_no        text not null unique,
  sign_code      text not null unique,
  result_id      bigint not null unique references finance.training_result(result_id) on delete cascade,
  employee_id    bigint not null,
  employee_name  text not null,
  position       text,
  department     text,
  module_no      smallint not null,
  module_name    text not null,
  score          numeric(5,2) not null,
  session_date   date not null,
  trainer_name   text not null,
  director_name  text,
  issued_at      timestamptz not null default now(),
  revoked_at     timestamptz
);
alter table finance.training_cert enable row level security;
create index if not exists training_cert_emp_mod on finance.training_cert (employee_id, module_no) where revoked_at is null;

-- ---------- hitung ulang hasil peserta ----------
create or replace function finance.training_setting(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(value),'')::numeric from finance.setting where key = p_key), p_default);
$$;

create or replace function finance.training_recalc(p_result_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare r finance.training_result%rowtype; v_mod smallint; v_score numeric; v_prac boolean; v_n int;
begin
  select * into r from finance.training_result where result_id = p_result_id for update;
  if r.result_id is null then return; end if;
  select module_no into v_mod from finance.training_session where session_id = r.session_id;
  select max(score) into v_score from finance.training_attempt where result_id = r.result_id and status in ('SUBMITTED','EXPIRED');
  select count(*), coalesce(bool_and(coalesce((r.practice ->> i.item_id::text)::boolean, false)), false)
    into v_n, v_prac from finance.training_check_item i where i.module_no = v_mod and i.is_active;
  if v_n = 0 then v_prac := false; end if;
  update finance.training_result
     set score = v_score, practice_ok = v_prac,
         passed = coalesce(v_score >= finance.training_setting('training_pass_score', 70), false) and v_prac
   where result_id = r.result_id;
end; $$;

-- ---------- terbitkan / cabut sertifikat otomatis ----------
create or replace function finance.trg_training_cert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s finance.training_session%rowtype; m finance.training_module%rowtype; c finance.training_cert%rowtype;
        v_no text; v_pfx text; v_n int; k record;
begin
  select * into c from finance.training_cert where result_id = new.result_id;
  if not new.passed then
    if c.cert_id is not null and c.revoked_at is null then
      update finance.training_cert set revoked_at = now() where cert_id = c.cert_id;
    end if;
    return new;
  end if;
  if c.cert_id is not null then
    update finance.training_cert set revoked_at = null, score = new.score where cert_id = c.cert_id;
    return new;
  end if;
  select * into s from finance.training_session where session_id = new.session_id;
  select * into m from finance.training_module where module_no = s.module_no;
  select coalesce(nullif(btrim(kk."Kualifikasi"),''), null) as pos,
         coalesce(nullif(btrim(kk."Divisi"),''), nullif(btrim(kk."Departemen"),'')) as dept
    into k from public."karyawanTbl" kk where kk."Id" = new.employee_id;
  v_pfx := 'SF-TRN/' || to_char(now() at time zone 'Asia/Makassar', 'YYYY/MM') || '/';
  perform pg_advisory_xact_lock(hashtextextended('smartfin-training-cert:' || v_pfx, 0));
  select coalesce(max(substring(cert_no from length(v_pfx) + 1)::int), 0) + 1 into v_n
    from finance.training_cert where cert_no like v_pfx || '%';
  v_no := v_pfx || lpad(v_n::text, 4, '0');
  insert into finance.training_cert (cert_no, sign_code, result_id, employee_id, employee_name, position, department,
                                     module_no, module_name, score, session_date, trainer_name, director_name)
  values (v_no, 'SF-' || upper(encode(extensions.gen_random_bytes(8), 'hex')), new.result_id, new.employee_id,
          new.employee_name, k.pos, k.dept, m.module_no, m.name, new.score, s.session_date, s.trainer_name,
          nullif((select value from finance.setting where key = 'training_director_name'), ''));
  return new;
end; $$;

drop trigger if exists trg_sft_result_cert on finance.training_result;
create trigger trg_sft_result_cert after insert or update of score, practice_ok, passed on finance.training_result
  for each row execute function finance.trg_training_cert();

-- ---------- check_session + gerbang training ----------
create or replace function finance.check_session(p_token text, p_pic text[], p_author text default null, p_project_code text default null)
returns bigint language plpgsql security definer set search_path = '' as $function$
declare
  who bigint; pics text[]; authors text[]; v_ctx text; v_fn text; v_mod smallint; v_mname text;
begin
  if p_token is null or length(p_token) <> 64 then
    raise exception 'Sesi tidak valid. Login kembali.' using errcode = '28000';
  end if;
  select s.employee_id,
         finance.tokens(coalesce(nullif(btrim(p."PIC"),''), p.pic)),
         finance.tokens(p."Author")
    into who, pics, authors
    from finance.sessions s
    join public."paswordTbl" p on p."Id" = s.employee_id
   where s.token_hash = sha256(convert_to(p_token,'UTF8'))
     and s.expires_at > now() and p."IsActive" = true
     and s.credential_hash = sha256(convert_to(coalesce(p."PasswordHas",''),'UTF8'));
  if who is null then
    raise exception 'Sesi berakhir atau akun dinonaktifkan. Login kembali.' using errcode = '28000';
  end if;
  if 'all' = any(pics) then authors := authors || pics; end if;
  if not (pics && p_pic) then
    raise exception 'Akun ini tidak punya akses ke menu tersebut.' using errcode = '42501';
  end if;
  if p_author is not null and not (
       lower(p_author) = any(authors)
       or (p_project_code is not null and lower(p_author || '-' || p_project_code) = any(authors))
     ) then
    raise exception 'Akun ini tidak punya level approval %.', upper(p_author) || coalesce(' untuk proyek ' || p_project_code, '')
      using errcode = '42501';
  end if;
  -- Gerbang training: hanya untuk approval (p_author terisi), akun ALL dikecualikan
  if p_author is not null and not ('all' = any(pics)) then
    get diagnostics v_ctx = pg_context;
    v_fn := (regexp_match(split_part(v_ctx, E'\n', 2), 'function (?:[a-z_0-9]+\.)?([a-z_0-9]+)\('))[1];
    if v_fn is not null then
      select g.module_no, m.name into v_mod, v_mname
        from finance.training_gate g join finance.training_module m on m.module_no = g.module_no
       where g.fn_name = v_fn and m.gate_on;
      if v_mod is not null and not exists (
           select 1 from finance.training_cert c where c.employee_id = who and c.module_no = v_mod and c.revoked_at is null) then
        raise exception 'Akun ini belum lulus training Modul % (%). Approval bisa dilakukan setelah lulus training.', v_mod, v_mname
          using errcode = '42501';
      end if;
    end if;
  end if;
  return who;
end;
$function$;

-- ---------- RPC: ringkasan menu Training ----------
create or replace function public.fin_training_overview(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; v_admin boolean; v_all boolean; v_max numeric;
begin
  who := finance.check_session(p_token, array['fin','all','fin-ap','fin-ar','fin-pc','fin-pr','fin-jv','fin-bva','fin-ast','fin-trn']);
  v_all := finance.emp_has(who, 'all');
  v_admin := v_all or finance.emp_has(who, 'fin-trn');
  v_max := finance.training_setting('training_quiz_max_attempts', 3);
  -- percobaan yang lewat waktu ditutup (nilai 0)
  update finance.training_attempt set status = 'EXPIRED', score = 0, correct = 0, submitted_at = expires_at
   where status = 'OPEN' and expires_at + interval '1 minute' < now();
  return jsonb_build_object(
    'me', who, 'is_admin', v_admin, 'is_all', v_all,
    'pass_score', finance.training_setting('training_pass_score', 70),
    'quiz_count', finance.training_setting('training_quiz_count', 10),
    'quiz_minutes', finance.training_setting('training_quiz_minutes', 20),
    'max_attempts', v_max,
    'director_name', (select value from finance.setting where key = 'training_director_name'),
    'modules', (select coalesce(jsonb_agg(jsonb_build_object('module_no', m.module_no, 'name', m.name, 'gate_on', m.gate_on,
                    'gate_by', m.gate_by, 'gate_at', m.gate_at,
                    'passed', (select count(*) from finance.training_cert c where c.module_no = m.module_no and c.revoked_at is null),
                    'questions', (select count(*) from finance.training_question q where q.module_no = m.module_no and q.is_active),
                    'check_items', (select coalesce(jsonb_agg(jsonb_build_object('item_id', i.item_id, 'seq', i.seq, 'label', i.label, 'is_active', i.is_active)
                                     order by i.seq, i.item_id), '[]'::jsonb) from finance.training_check_item i where i.module_no = m.module_no))
                  order by m.module_no), '[]'::jsonb) from finance.training_module m),
    'my_certs', (select coalesce(jsonb_agg(jsonb_build_object('cert_id', c.cert_id, 'cert_no', c.cert_no, 'module_no', c.module_no,
                    'module_name', c.module_name, 'score', c.score, 'session_date', c.session_date, 'revoked_at', c.revoked_at)
                  order by c.module_no), '[]'::jsonb) from finance.training_cert c where c.employee_id = who),
    'my_sessions', (select coalesce(jsonb_agg(jsonb_build_object('result_id', r.result_id, 'session_id', s.session_id,
                    'module_no', s.module_no, 'module_name', m.name, 'session_date', s.session_date, 'trainer_name', s.trainer_name,
                    'location', s.location, 'score', r.score, 'practice_ok', r.practice_ok, 'passed', r.passed,
                    'attempts_used', (select count(*) from finance.training_attempt a where a.result_id = r.result_id and a.status in ('SUBMITTED','EXPIRED')),
                    'open_attempt', (select a.attempt_id from finance.training_attempt a where a.result_id = r.result_id and a.status = 'OPEN' limit 1))
                  order by s.session_date desc), '[]'::jsonb)
                  from finance.training_result r join finance.training_session s on s.session_id = r.session_id
                  join finance.training_module m on m.module_no = s.module_no where r.employee_id = who),
    'sessions', case when v_admin then (select coalesce(jsonb_agg(jsonb_build_object(
                    'session_id', s.session_id, 'module_no', s.module_no, 'session_date', s.session_date, 'trainer_id', s.trainer_id,
                    'trainer_name', s.trainer_name, 'location', s.location, 'notes', s.notes, 'created_by', s.created_by,
                    'results', (select coalesce(jsonb_agg(jsonb_build_object('result_id', r.result_id, 'employee_id', r.employee_id,
                                   'employee_name', r.employee_name, 'score', r.score, 'practice', r.practice, 'practice_ok', r.practice_ok,
                                   'passed', r.passed, 'notes', r.notes, 'cert_id', c.cert_id, 'cert_no', c.cert_no, 'revoked_at', c.revoked_at,
                                   'attempts_used', (select count(*) from finance.training_attempt a where a.result_id = r.result_id and a.status in ('SUBMITTED','EXPIRED')),
                                   'attempts_any', (select count(*) from finance.training_attempt a where a.result_id = r.result_id))
                                 order by r.employee_name), '[]'::jsonb)
                                  from finance.training_result r left join finance.training_cert c on c.result_id = r.result_id
                                 where r.session_id = s.session_id))
                  order by s.session_date desc, s.session_id desc), '[]'::jsonb) from finance.training_session s) end,
    'certs', case when v_admin then (select coalesce(jsonb_agg(jsonb_build_object('cert_id', c.cert_id, 'cert_no', c.cert_no,
                    'employee_id', c.employee_id, 'employee_name', c.employee_name, 'module_no', c.module_no, 'score', c.score,
                    'issued_at', c.issued_at, 'revoked_at', c.revoked_at) order by c.employee_name, c.module_no), '[]'::jsonb)
                  from finance.training_cert c) end,
    'employees', case when v_admin then (select coalesce(jsonb_agg(jsonb_build_object('id', p."Id",
                    'name', coalesce(k."NamaPersonnel", p."Nama", p."Id"::text),
                    'department', coalesce(nullif(btrim(k."Divisi"),''), nullif(btrim(k."Departemen"),'')),
                    'position', nullif(btrim(k."Kualifikasi"),''),
                    'pic', coalesce(nullif(btrim(p."PIC"),''), p.pic), 'author', p."Author")
                  order by coalesce(k."NamaPersonnel", p."Nama")), '[]'::jsonb)
                  from public."paswordTbl" p left join public."karyawanTbl" k on k."Id" = p."Id" where p."IsActive") end);
end; $$;

-- ---------- RPC: sesi & peserta (FIN-TRN / ALL) ----------
create or replace function public.fin_save_training_session(p_token text, p_session_id bigint, p_module_no smallint,
  p_session_date date, p_trainer_id bigint, p_location text, p_notes text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; v_id bigint; v_tn text;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  if not exists (select 1 from finance.training_module where module_no = p_module_no) then raise exception 'Pilih modul training'; end if;
  if p_session_date is null or p_session_date > current_date + 60 then raise exception 'Tanggal training tidak valid'; end if;
  if p_trainer_id is null or not exists (select 1 from public."paswordTbl" where "Id" = p_trainer_id) then raise exception 'Pilih trainer'; end if;
  v_tn := finance.employee_name(p_trainer_id);
  if p_session_id is null then
    insert into finance.training_session (module_no, session_date, trainer_id, trainer_name, location, notes, created_by)
    values (p_module_no, p_session_date, p_trainer_id, v_tn, nullif(btrim(p_location),''), nullif(btrim(p_notes),''), finance.employee_name(who))
    returning session_id into v_id;
  else
    if exists (select 1 from finance.training_session where session_id = p_session_id and module_no <> p_module_no)
       and exists (select 1 from finance.training_result r join finance.training_attempt a on a.result_id = r.result_id where r.session_id = p_session_id) then
      raise exception 'Modul tidak bisa diganti: peserta sesi ini sudah mengerjakan post-test';
    end if;
    update finance.training_session set module_no = p_module_no, session_date = p_session_date, trainer_id = p_trainer_id,
           trainer_name = v_tn, location = nullif(btrim(p_location),''), notes = nullif(btrim(p_notes),'')
     where session_id = p_session_id returning session_id into v_id;
    if v_id is null then raise exception 'Sesi training tidak ditemukan'; end if;
  end if;
  return jsonb_build_object('session_id', v_id);
end; $$;

create or replace function public.fin_enroll_training(p_token text, p_session_id bigint, p_employee_ids bigint[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; v_n int;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  if not exists (select 1 from finance.training_session where session_id = p_session_id) then raise exception 'Sesi training tidak ditemukan'; end if;
  if coalesce(array_length(p_employee_ids, 1), 0) = 0 then raise exception 'Pilih minimal satu peserta'; end if;
  insert into finance.training_result (session_id, employee_id, employee_name, enrolled_by)
  select p_session_id, p."Id", finance.employee_name(p."Id"), finance.employee_name(who)
    from public."paswordTbl" p where p."Id" = any(p_employee_ids) and p."IsActive"
  on conflict (session_id, employee_id) do nothing;
  get diagnostics v_n = row_count;
  return jsonb_build_object('added', v_n);
end; $$;

create or replace function public.fin_remove_training_participant(p_token text, p_result_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  if exists (select 1 from finance.training_cert where result_id = p_result_id) then
    raise exception 'Peserta ini sudah pernah menerima sertifikat, tidak bisa dihapus.';
  end if;
  if exists (select 1 from finance.training_attempt where result_id = p_result_id and status <> 'RESET') then
    raise exception 'Peserta ini sudah mengerjakan post-test, tidak bisa dihapus.';
  end if;
  delete from finance.training_result where result_id = p_result_id;
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.fin_set_training_practice(p_token text, p_result_id bigint, p_items jsonb, p_notes text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; r finance.training_result%rowtype; c record;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  if jsonb_typeof(coalesce(p_items, '{}'::jsonb)) <> 'object' then raise exception 'Format checklist tidak valid'; end if;
  update finance.training_result set practice = coalesce(p_items, '{}'::jsonb), notes = nullif(btrim(p_notes),''),
         practice_by = finance.employee_name(who), practice_at = now()
   where result_id = p_result_id returning * into r;
  if r.result_id is null then raise exception 'Peserta tidak ditemukan'; end if;
  perform finance.training_recalc(p_result_id);
  select x.passed, x.practice_ok, x.score, t.cert_no, t.revoked_at into c
    from finance.training_result x left join finance.training_cert t on t.result_id = x.result_id where x.result_id = p_result_id;
  return jsonb_build_object('passed', c.passed, 'practice_ok', c.practice_ok, 'score', c.score,
                            'cert_no', case when c.revoked_at is null then c.cert_no end);
end; $$;

create or replace function public.fin_reset_training_attempts(p_token text, p_result_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  if exists (select 1 from finance.training_result where result_id = p_result_id and passed) then
    raise exception 'Peserta sudah lulus; percobaan tidak perlu direset.';
  end if;
  update finance.training_attempt set status = 'RESET' where result_id = p_result_id and status in ('SUBMITTED','EXPIRED','OPEN');
  perform finance.training_recalc(p_result_id);
  return jsonb_build_object('ok', true);
end; $$;

-- ---------- RPC: post-test peserta ----------
create or replace function public.fin_start_training_quiz(p_token text, p_result_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; r finance.training_result%rowtype; v_mod smallint; v_n int; v_used int; v_max int; v_min int;
        a finance.training_attempt%rowtype; v_items jsonb;
begin
  who := finance.check_session(p_token, array['fin','all','fin-ap','fin-ar','fin-pc','fin-pr','fin-jv','fin-bva','fin-ast','fin-trn']);
  select * into r from finance.training_result where result_id = p_result_id for update;
  if r.result_id is null or r.employee_id <> who then raise exception 'Anda tidak terdaftar sebagai peserta sesi ini.' using errcode = '42501'; end if;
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
  return jsonb_build_object('attempt_id', a.attempt_id, 'expires_at', a.expires_at, 'total', a.total,
    'server_now', now(),
    'questions', (select jsonb_agg(jsonb_build_object('no', it.ord, 'question', q.question,
                     'options', (select jsonb_agg(q.options -> (pp.v::int) order by pp.o)
                                   from jsonb_array_elements_text(it.e -> 'p') with ordinality pp(v, o)))
                   order by it.ord)
                    from jsonb_array_elements(a.items) with ordinality it(e, ord)
                    join finance.training_question q on q.question_id = (it.e ->> 'q')::bigint));
end; $$;

create or replace function public.fin_submit_training_quiz(p_token text, p_attempt_id bigint, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; a finance.training_attempt%rowtype; r finance.training_result%rowtype; v_ok int; v_score numeric; c record;
begin
  who := finance.check_session(p_token, array['fin','all','fin-ap','fin-ar','fin-pc','fin-pr','fin-jv','fin-bva','fin-ast','fin-trn']);
  select * into a from finance.training_attempt where attempt_id = p_attempt_id for update;
  if a.attempt_id is null then raise exception 'Percobaan tidak ditemukan'; end if;
  select * into r from finance.training_result where result_id = a.result_id;
  if r.employee_id <> who then raise exception 'Percobaan ini bukan milik Anda.' using errcode = '42501'; end if;
  if a.status <> 'OPEN' then raise exception 'Percobaan ini sudah ditutup (status %).', a.status; end if;
  if jsonb_typeof(coalesce(p_answers, '[]'::jsonb)) <> 'array' then raise exception 'Format jawaban tidak valid'; end if;
  if now() > a.expires_at + interval '1 minute' then
    update finance.training_attempt set status = 'EXPIRED', score = 0, correct = 0, submitted_at = now() where attempt_id = a.attempt_id;
    perform finance.training_recalc(a.result_id);
    raise exception 'Waktu post-test sudah habis. Percobaan ini dihitung nilai 0.';
  end if;
  -- jawaban = indeks pilihan yang DITAMPILKAN; dipetakan balik lewat urutan acak 'p'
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
  select x.passed, x.practice_ok, x.score as best, t.cert_no, t.revoked_at into c
    from finance.training_result x left join finance.training_cert t on t.result_id = x.result_id where x.result_id = a.result_id;
  return jsonb_build_object('score', v_score, 'correct', v_ok, 'total', a.total, 'best', c.best,
    'pass_score', finance.training_setting('training_pass_score', 70),
    'quiz_passed', v_score >= finance.training_setting('training_pass_score', 70),
    'practice_ok', c.practice_ok, 'passed', c.passed, 'cert_no', case when c.revoked_at is null then c.cert_no end);
end; $$;

-- ---------- RPC: bank soal & checklist (FIN-TRN / ALL) ----------
create or replace function public.fin_training_questions(p_token text, p_module_no smallint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare who bigint;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  return (select coalesce(jsonb_agg(jsonb_build_object('question_id', q.question_id, 'question', q.question, 'options', q.options,
            'answer_idx', q.answer_idx, 'explanation', q.explanation, 'is_active', q.is_active) order by q.is_active desc, q.question_id), '[]'::jsonb)
            from finance.training_question q where q.module_no = p_module_no);
end; $$;

create or replace function public.fin_save_training_question(p_token text, p_question_id bigint, p_module_no smallint,
  p_question text, p_options jsonb, p_answer_idx smallint, p_explanation text, p_is_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; v_id bigint;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  if not exists (select 1 from finance.training_module where module_no = p_module_no) then raise exception 'Pilih modul'; end if;
  if coalesce(btrim(p_question),'') = '' then raise exception 'Soal wajib diisi'; end if;
  if jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) <> 4
     or exists (select 1 from jsonb_array_elements_text(p_options) o where btrim(o) = '') then
    raise exception 'Isi keempat pilihan jawaban';
  end if;
  if p_answer_idx is null or p_answer_idx not between 0 and 3 then raise exception 'Pilih kunci jawaban'; end if;
  if p_question_id is null then
    insert into finance.training_question (module_no, question, options, answer_idx, explanation, is_active, created_by)
    values (p_module_no, btrim(p_question), p_options, p_answer_idx, nullif(btrim(p_explanation),''), coalesce(p_is_active, true), finance.employee_name(who))
    returning question_id into v_id;
  else
    update finance.training_question set module_no = p_module_no, question = btrim(p_question), options = p_options, answer_idx = p_answer_idx,
           explanation = nullif(btrim(p_explanation),''), is_active = coalesce(p_is_active, true), updated_at = now()
     where question_id = p_question_id returning question_id into v_id;
    if v_id is null then raise exception 'Soal tidak ditemukan'; end if;
  end if;
  return jsonb_build_object('question_id', v_id);
end; $$;

create or replace function public.fin_save_training_check_items(p_token text, p_module_no smallint, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; x jsonb; i int := 0; v_ids bigint[] := '{}'; v_id bigint;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  if not exists (select 1 from finance.training_module where module_no = p_module_no) then raise exception 'Pilih modul'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Format checklist tidak valid'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    if coalesce(btrim(x->>'label'),'') = '' then continue; end if;
    i := i + 1;
    if nullif(x->>'item_id','') is not null then
      update finance.training_check_item set seq = i, label = btrim(x->>'label'), is_active = true
       where item_id = (x->>'item_id')::bigint and module_no = p_module_no returning item_id into v_id;
    else v_id := null; end if;
    if v_id is null then
      insert into finance.training_check_item (module_no, seq, label) values (p_module_no, i, btrim(x->>'label')) returning item_id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  if i = 0 then raise exception 'Checklist minimal satu langkah'; end if;
  update finance.training_check_item set is_active = false where module_no = p_module_no and not (item_id = any(v_ids));
  -- hasil peserta modul ini dihitung ulang (langkah baru belum tercentang)
  perform finance.training_recalc(r.result_id)
     from finance.training_result r join finance.training_session s on s.session_id = r.session_id where s.module_no = p_module_no;
  return jsonb_build_object('items', i);
end; $$;

-- ---------- RPC: data sertifikat untuk PDF ----------
create or replace function public.fin_training_cert(p_token text, p_cert_id bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare who bigint; c finance.training_cert%rowtype;
begin
  who := finance.check_session(p_token, array['fin','all','fin-ap','fin-ar','fin-pc','fin-pr','fin-jv','fin-bva','fin-ast','fin-trn']);
  select * into c from finance.training_cert where cert_id = p_cert_id;
  if c.cert_id is null then raise exception 'Sertifikat tidak ditemukan'; end if;
  if c.employee_id <> who and not (finance.emp_has(who, 'fin-trn') or finance.emp_has(who, 'all')) then
    raise exception 'Akun ini tidak bisa membuka sertifikat orang lain.' using errcode = '42501';
  end if;
  return jsonb_build_object('cert_id', c.cert_id, 'cert_no', c.cert_no, 'sign_code', c.sign_code,
    'employee_name', c.employee_name, 'position', c.position, 'department', c.department,
    'module_no', c.module_no, 'module_name', c.module_name, 'score', c.score, 'session_date', c.session_date,
    'trainer_name', c.trainer_name, 'director_name', c.director_name, 'issued_at', c.issued_at, 'revoked_at', c.revoked_at);
end; $$;

-- ---------- RPC: pengaturan (ALL saja) ----------
create or replace function public.fin_set_training_gate(p_token text, p_module_no smallint, p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint;
begin
  who := finance.check_session(p_token, array['all']);
  update finance.training_module set gate_on = coalesce(p_on, false), gate_by = finance.employee_name(who), gate_at = now()
   where module_no = p_module_no;
  if not found then raise exception 'Modul tidak ditemukan'; end if;
  return jsonb_build_object('module_no', p_module_no, 'gate_on', coalesce(p_on, false));
end; $$;

create or replace function public.fin_save_training_config(p_token text, p_pass_score numeric, p_director_name text,
  p_quiz_count int, p_quiz_minutes int, p_max_attempts int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint;
begin
  who := finance.check_session(p_token, array['all']);
  if p_pass_score is null or p_pass_score < 0 or p_pass_score > 100 then raise exception 'Nilai lulus harus 0–100'; end if;
  if p_quiz_count is null or p_quiz_count not between 5 and 50 then raise exception 'Jumlah soal 5–50'; end if;
  if p_quiz_minutes is null or p_quiz_minutes not between 5 and 180 then raise exception 'Batas waktu 5–180 menit'; end if;
  if p_max_attempts is null or p_max_attempts not between 1 and 10 then raise exception 'Maksimal percobaan 1–10'; end if;
  update finance.setting s set value = v.val, updated_by = finance.employee_name(who), updated_at = now()
    from (values ('training_pass_score', trim(trailing '.' from to_char(p_pass_score, 'FM990.99'))),
                 ('training_director_name', coalesce(btrim(p_director_name), '')),
                 ('training_quiz_count', p_quiz_count::text), ('training_quiz_minutes', p_quiz_minutes::text),
                 ('training_quiz_max_attempts', p_max_attempts::text)) v(k, val)
   where s.key = v.k;
  return jsonb_build_object('ok', true);
end; $$;

-- ---------- verifikasi QR: BBK + sertifikat ----------
create or replace function public.fin_verify_sign(p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare g finance.voucher_sign%rowtype; v finance.voucher%rowtype; s jsonb; c finance.training_cert%rowtype;
begin
  if p_code is null or p_code !~ '^SF-[0-9A-Fa-f]{16}$' then return jsonb_build_object('found', false); end if;
  select * into g from finance.voucher_sign where sign_code = upper(p_code);
  if g.sign_code is null then
    select * into c from finance.training_cert where sign_code = upper(p_code);
    if c.cert_id is null then return jsonb_build_object('found', false); end if;
    return jsonb_build_object('found', true, 'kind', 'TRAINING', 'valid', c.revoked_at is null,
      'code', c.sign_code, 'cert_no', c.cert_no, 'name', c.employee_name, 'position', c.position, 'department', c.department,
      'module_no', c.module_no, 'module_name', c.module_name, 'session_date', c.session_date,
      'trainer_name', c.trainer_name, 'director_name', c.director_name, 'issued_at', c.issued_at, 'revoked_at', c.revoked_at);
  end if;
  select * into v from finance.voucher where voucher_id = g.voucher_id;
  s := finance.voucher_source(v.source_table, v.source_id);
  return jsonb_build_object(
    'found', true, 'kind', 'VOUCHER',
    'valid', coalesce((s->>'valid')::boolean, false),
    'code', g.sign_code, 'role', g.role, 'name', g.signer_name, 'signed_at', g.signed_at,
    'voucher_no', v.voucher_no, 'kind_label', v.kind_label, 'date', v.voucher_date, 'payee', v.payee, 'amount', v.amount,
    'bank_label', v.bank_label, 'project_code', v.project_code, 'issued_at', v.issued_at,
    'signs', (select jsonb_agg(jsonb_build_object('role', role, 'name', signer_name, 'at', signed_at, 'me', sign_code = g.sign_code) order by seq)
                from finance.voucher_sign where voucher_id = v.voucher_id));
end; $function$;

-- ---------- bank soal & checklist awal (draft, review trainer) ----------
insert into finance.training_question (module_no, question, options, answer_idx, explanation, created_by) select * from (values
  (1::smallint, 'Siapa yang mencatat pengeluaran kas dan nota di menu Kas & Kasbon?', jsonb_build_array('Pemegang APY', 'Admin kas dengan kode FIN-PC', 'PJ proyek', 'Director'), 1::smallint, 'Input kas dan nota dilakukan admin kas (FIN-PC).', 'Seed 019'),
  (1::smallint, 'Nota pengeluaran kas kecil disetujui oleh pemegang kode approval apa?', jsonb_build_array('AI', 'APC', 'PJ', 'AB'), 1::smallint, 'Nota disetujui pemegang APC (proyek terkait).', 'Seed 019'),
  (1::smallint, 'Pengajuan kasbon dan pengeluaran langsung disetujui oleh pemegang kode apa?', jsonb_build_array('APY', 'AI', 'AR', 'AB'), 0::smallint, 'Uang keluar dari kas/bank untuk kasbon dan pengeluaran langsung disetujui APY.', 'Seed 019'),
  (1::smallint, 'Kasbon yang sudah dicairkan diselesaikan dengan cara apa?', jsonb_build_array('Dihapus setelah sebulan', 'Dipertanggungjawabkan dengan nota sampai sisanya nol', 'Dijurnal manual oleh PJ', 'Diganti invoice vendor'), 1::smallint, 'Kasbon ditutup dengan nota pertanggungjawaban; sisa dikembalikan.', 'Seed 019'),
  (1::smallint, 'Dokumen apa yang wajib dilampirkan saat mencatat nota?', jsonb_build_array('Foto/scan nota atau bukti belanja', 'Surat jalan vendor', 'Faktur pajak klien', 'Rekening koran'), 0::smallint, 'Nota tanpa bukti tidak bisa diproses.', 'Seed 019'),
  (1::smallint, 'Setelah pengeluaran kas/kasbon dibayar, dokumen apa yang terbit otomatis?', jsonb_build_array('Invoice klien', 'Bukti Bank Keluar (BBK) ber-QR', 'Faktur pajak', 'Purchase Order'), 1::smallint, 'BBK terbit otomatis dengan tanda tangan QR.', 'Seed 019'),
  (1::smallint, 'Beban dari nota masuk ke proyek mana?', jsonb_build_array('Selalu ke kantor pusat', 'Ke kode proyek yang dipilih saat mencatat', 'Ke proyek terakhir yang aktif', 'Tidak masuk proyek'), 1::smallint, 'Kode proyek di nota menentukan pembebanan biaya.', 'Seed 019'),
  (1::smallint, 'Nota yang sudah disetujui ternyata salah nilai. Apa yang benar?', jsonb_build_array('Edit langsung nilainya', 'Hapus nota', 'Koreksi lewat transaksi/jurnal koreksi sesuai prosedur', 'Biarkan saja'), 2::smallint, 'Transaksi yang sudah disetujui dan dijurnal tidak diubah langsung.', 'Seed 019'),
  (1::smallint, 'QR pada BBK berguna untuk apa?', jsonb_build_array('Membuka menu Kas', 'Memverifikasi keaslian tanda tangan lewat halaman verifikasi', 'Membayar via QRIS', 'Login ke SmartFin'), 1::smallint, 'QR membuka verifikasi.html yang membaca langsung dari database.', 'Seed 019'),
  (1::smallint, 'Jika pengajuan ditolak, apa yang wajib ada?', jsonb_build_array('Tanda tangan basah', 'Alasan penolakan', 'Nomor faktur', 'Persetujuan Director'), 1::smallint, 'Penolakan selalu disertai alasan.', 'Seed 019'),
  (1::smallint, 'Siapa yang boleh menyetujui nota proyek 014 bila kodenya APC-014?', jsonb_build_array('Semua pemegang APC proyek mana pun', 'Hanya pemegang APC atau APC-014', 'Semua FIN-PC', 'Siapa saja yang login'), 1::smallint, 'Kode approval berakhiran proyek hanya berlaku untuk proyek itu.', 'Seed 019'),
  (1::smallint, 'Apa akibatnya bila gerbang training Modul 1 dinyalakan?', jsonb_build_array('Menu Kas hilang', 'Approval kas hanya bisa oleh akun yang sudah lulus Modul 1', 'Semua nota otomatis disetujui', 'Kasbon tidak bisa diajukan'), 1::smallint, 'Gerbang membatasi approval, bukan input.', 'Seed 019'),
  (2::smallint, 'Apa yang dicocokkan dalam 3-way match di menu Hutang Vendor?', jsonb_build_array('PO, penerimaan barang, dan invoice vendor', 'PO, BBK, dan jurnal', 'Invoice, faktur, dan kwitansi', 'SMS, invoice klien, dan PPN'), 0::smallint, '3-way match: PO vs penerimaan vs invoice.', 'Seed 019'),
  (2::smallint, 'Invoice vendor berstatus HOLD artinya apa?', jsonb_build_array('Sudah dibayar', 'Ada selisih atau dokumen wajib belum lengkap', 'Menunggu klien', 'Dibatalkan'), 1::smallint, 'HOLD = belum cocok atau dokumen kurang.', 'Seed 019'),
  (2::smallint, 'Siapa yang meng-approve invoice vendor?', jsonb_build_array('Pemegang AI (FIN-AP + AI)', 'Pemegang APY', 'PJ', 'FIN-AR'), 0::smallint, 'Approval invoice vendor oleh pemegang AI.', 'Seed 019'),
  (2::smallint, 'Invoice hanya bisa di-approve bila statusnya …', jsonb_build_array('RECEIVED', 'HOLD', 'MATCHED', 'CANCELLED'), 2::smallint, 'Approve hanya untuk invoice MATCHED.', 'Seed 019'),
  (2::smallint, 'Dokumen ''Bukti terima di site'' diambil dari mana?', jsonb_build_array('Diupload manual', 'Otomatis dari konfirmasi terima di SMMS', 'Dari Fusion4', 'Dari rekening koran'), 1::smallint, 'Bukti terima site berasal dari SMMS (End User Receiving).', 'Seed 019'),
  (2::smallint, 'Setelah invoice di-approve, apa yang terbentuk otomatis?', jsonb_build_array('Invoice klien', 'Jadwal pelunasan di menu Pembayaran', 'Sertifikat', 'Payroll'), 1::smallint, 'Invoice approved membuat jadwal pelunasan.', 'Seed 019'),
  (2::smallint, 'Invoice yang belum di-approve ternyata salah input. Apa yang dilakukan FIN-AP?', jsonb_build_array('Batalkan dengan alasan, lalu input ulang', 'Minta PJ hapus jurnal', 'Biarkan HOLD selamanya', 'Approve dulu baru dikoreksi'), 0::smallint, 'Invoice belum approved bisa dibatalkan (alasan wajib).', 'Seed 019'),
  (2::smallint, 'Kapan tombol ''Cek ulang'' dipakai?', jsonb_build_array('Setelah sisa barang diterima atau dokumen dilengkapi', 'Setelah invoice dibayar', 'Untuk mencetak BBK', 'Untuk menolak invoice'), 0::smallint, 'Cek ulang menghitung ulang match dan dokumen.', 'Seed 019'),
  (2::smallint, 'Nomor invoice yang sama dari vendor yang sama …', jsonb_build_array('Boleh dipakai berkali-kali', 'Ditolak, kecuali invoice lama sudah dibatalkan', 'Otomatis digabung', 'Diganti sistem'), 1::smallint, 'Nomor invoice unik per vendor untuk invoice yang tidak batal.', 'Seed 019'),
  (2::smallint, 'Invoice yang sudah APPROVED bisa dibatalkan?', jsonb_build_array('Bisa kapan saja', 'Tidak; koreksi lewat jurnal penyesuaian', 'Bisa oleh FIN-AP', 'Bisa bila belum ada faktur'), 1::smallint, 'Invoice approved tidak bisa dibatalkan.', 'Seed 019'),
  (2::smallint, 'Kode AI-014 berarti …', jsonb_build_array('Boleh approve invoice semua proyek', 'Boleh approve invoice proyek 014 saja', 'Admin input invoice', 'Approver pembayaran'), 1::smallint, 'Akhiran proyek membatasi wewenang.', 'Seed 019'),
  (2::smallint, 'Siapa yang menginput invoice vendor?', jsonb_build_array('FIN-AP', 'APY', 'PJ', 'FIN-PR'), 0::smallint, 'Input invoice oleh admin FIN-AP.', 'Seed 019'),
  (3::smallint, 'Jadwal uang muka (DP) dibuat otomatis kapan?', jsonb_build_array('Saat invoice dibayar', 'Saat PO/SO approved dengan termin DP atau 100% sebelum pengiriman', 'Saat payroll diproses', 'Saat klien membayar'), 1::smallint, 'Jadwal uang muka lahir dari PO/SO approved sesuai termin RFQ.', 'Seed 019'),
  (3::smallint, 'Nilai jadwal pelunasan dihitung bagaimana?', jsonb_build_array('Total PO', 'Total invoice dikurangi uang muka yang sudah dibayar', 'Total invoice ditambah PPN', 'Sesuai input manual'), 1::smallint, 'Pelunasan = total invoice − DP yang sudah dibayar.', 'Seed 019'),
  (3::smallint, 'Urutan status jadwal pembayaran yang benar?', jsonb_build_array('Rencana → Disetujui → Lunas', 'Lunas → Disetujui → Rencana', 'Disetujui → Rencana → Lunas', 'Rencana → Lunas → Disetujui'), 0::smallint, 'Rencana, disetujui APY, lalu ditandai lunas.', 'Seed 019'),
  (3::smallint, 'Siapa yang menyetujui jadwal pembayaran?', jsonb_build_array('FIN-AP + APY', 'PJ', 'AI', 'FIN-AR'), 0::smallint, 'Persetujuan pembayaran oleh pemegang APY.', 'Seed 019'),
  (3::smallint, 'Jadwal uang muka berstatus HOLD. Penyebab paling mungkin?', jsonb_build_array('Rekening kosong', 'Dokumen wajib Gate A (invoice DP, jaminan uang muka) belum lengkap', 'Klien belum bayar', 'Jurnal belum diposting'), 1::smallint, 'Gate A wajib invoice DP/proforma dan jaminan uang muka.', 'Seed 019'),
  (3::smallint, 'Kapan FIN-AP menekan ''Tandai Lunas''?', jsonb_build_array('Sebelum transfer', 'Setelah transfer benar-benar dilakukan di bank', 'Saat jadwal dibuat', 'Saat invoice di-approve'), 1::smallint, 'Tandai lunas mencatat transfer nyata.', 'Seed 019'),
  (3::smallint, 'Bila transfer hanya sebagian, apa yang terjadi?', jsonb_build_array('Ditolak sistem', 'Sisanya otomatis jadi jadwal baru ''Sisa: …'' yang perlu disetujui lagi', 'Invoice dibatalkan', 'Sisa hilang'), 1::smallint, 'Pembayaran sebagian membuat jadwal sisa berstatus Rencana.', 'Seed 019'),
  (3::smallint, 'Jurnal saat pelunasan vendor ditandai lunas?', jsonb_build_array('Dr Bank, Cr Hutang Usaha', 'Dr 2-1100 Hutang Usaha, Cr Bank', 'Dr Pendapatan, Cr Bank', 'Dr Uang Muka, Cr Pendapatan'), 1::smallint, 'Pelunasan mengurangi hutang usaha dan bank.', 'Seed 019'),
  (3::smallint, 'Jurnal saat uang muka vendor dibayar?', jsonb_build_array('Dr 1-1500 Uang Muka Vendor, Cr Bank', 'Dr Bank, Cr Uang Muka', 'Dr Beban, Cr Bank', 'Tidak ada jurnal'), 0::smallint, 'DP dicatat sebagai uang muka vendor.', 'Seed 019'),
  (3::smallint, 'Daftar rekening kosong saat Tandai Lunas. Solusinya?', jsonb_build_array('Ketik nomor rekening manual', 'Daftarkan rekening di menu Bank dulu', 'Minta APY menyetujui ulang', 'Batalkan jadwal'), 1::smallint, 'Rekening harus terdaftar di menu Bank.', 'Seed 019'),
  (3::smallint, 'Jatuh tempo bertuliskan ''Menunggu klien'' berarti …', jsonb_build_array('Termin back to back: transfer setelah klien membayar BIMA', 'Klien harus approve', 'Jadwal ditolak', 'Uang muka belum dibayar'), 0::smallint, 'Back to back menunggu pembayaran klien.', 'Seed 019'),
  (3::smallint, 'BBK pembayaran vendor memuat berapa tanda tangan QR pada contoh training?', jsonb_build_array('1', '2', '4: penginput invoice, AI, APY, pembayar', 'Tidak ada'), 2::smallint, 'Empat penanda tangan dengan QR masing-masing.', 'Seed 019'),
  (4::smallint, 'Mutasi bank yang diinput di menu Bank adalah …', jsonb_build_array('Semua transaksi bank', 'Hanya mutasi yang tidak punya menu sendiri (admin, bunga, transfer antar rekening, dll.)', 'Pembayaran vendor', 'Penerimaan klien'), 1::smallint, 'Transaksi yang punya menu sendiri dicatat di menunya.', 'Seed 019'),
  (4::smallint, 'Saldo awal rekening bisa diisi berapa kali?', jsonb_build_array('Setiap bulan', 'Satu kali per rekening', 'Tidak terbatas', 'Dua kali'), 1::smallint, 'Saldo awal hanya sekali per rekening.', 'Seed 019'),
  (4::smallint, 'Jurnal saldo awal rekening?', jsonb_build_array('Dr Bank, Cr 3-9000 Ekuitas Saldo Awal', 'Dr Ekuitas, Cr Bank', 'Dr Bank, Cr Pendapatan', 'Dr Kas, Cr Bank'), 0::smallint, 'Saldo awal dicatat ke ekuitas saldo awal.', 'Seed 019'),
  (4::smallint, 'Siapa yang menyetujui mutasi bank?', jsonb_build_array('PJ (FIN-AP/FIN-JV + PJ)', 'APY', 'AI', 'FIN-AR'), 0::smallint, 'Mutasi bank disetujui PJ.', 'Seed 019'),
  (4::smallint, 'Mutasi yang sudah disetujui ternyata salah. Apa yang dilakukan?', jsonb_build_array('Tolak mutasinya', 'Buat mutasi pembalik/koreksi', 'Hapus jurnal', 'Edit nilainya'), 1::smallint, 'Mutasi disetujui tidak bisa ditolak; koreksi dengan mutasi baru.', 'Seed 019'),
  (4::smallint, 'Akun lawan ''Uang keluar lain'' tidak boleh berupa …', jsonb_build_array('Akun hutang', 'Akun kas atau bank', 'Akun beban', 'Akun modal'), 1::smallint, 'Antar rekening pakai jenis Transfer.', 'Seed 019'),
  (4::smallint, 'Biaya administrasi bank dijurnal ke akun apa?', jsonb_build_array('6-1400 Beban Administrasi Bank', '4-9100 Pendapatan Bunga', '6-1410 Pajak Bunga', '2-1100 Hutang Usaha'), 0::smallint, 'Biaya admin bank = beban administrasi bank.', 'Seed 019'),
  (4::smallint, 'Bunga / jasa giro dijurnal ke …', jsonb_build_array('Dr Bank, Cr 4-9100 Pendapatan Bunga', 'Dr Beban, Cr Bank', 'Dr Bank, Cr Ekuitas', 'Tidak dijurnal'), 0::smallint, 'Bunga diterima adalah pendapatan.', 'Seed 019'),
  (4::smallint, 'Rekonsiliasi dengan selisih bisa disetujui bila …', jsonb_build_array('Selalu bisa', 'Penjelasan selisih diisi', 'Selisih di bawah 1 juta', 'Disetujui Director'), 1::smallint, 'Tanpa penjelasan, rekonsiliasi berselisih ditolak sistem.', 'Seed 019'),
  (4::smallint, 'Saat menambah rekening, sistem otomatis …', jsonb_build_array('Membuat sub-akun bank di COA (1-12xx)', 'Mentransfer saldo', 'Membuat saldo awal', 'Mengirim email ke bank'), 0::smallint, 'Setiap rekening punya sub-akun COA sendiri.', 'Seed 019'),
  (4::smallint, 'Nomor rekening yang diinput cukup …', jsonb_build_array('Lengkap', '4 digit terakhir', 'Nama bank saja', 'Kode SWIFT'), 1::smallint, 'Demi keamanan cukup 4 digit terakhir.', 'Seed 019'),
  (4::smallint, 'Mutasi bertanggal sebelum tanggal saldo awal akan …', jsonb_build_array('Diterima', 'Ditolak sistem', 'Disetujui otomatis', 'Dipindah ke bulan berikut'), 1::smallint, 'Mutasi sebelum cut-off ditolak.', 'Seed 019'),
  (5::smallint, 'Gaji karyawan dihitung di mana?', jsonb_build_array('SmartFin', 'Fusion4 SmartGate (Proses Payroll Bulanan)', 'SMMS', 'Excel'), 1::smallint, 'SmartFin hanya mencatat dan membayar.', 'Seed 019'),
  (5::smallint, 'Siapa yang bisa melihat nama dan gaji per karyawan di menu Payroll?', jsonb_build_array('Semua user', 'Hanya FIN-PR', 'PJ', 'APY'), 1::smallint, 'Detail per karyawan hanya untuk FIN-PR.', 'Seed 019'),
  (5::smallint, 'Biaya karyawan default dialokasikan ke …', jsonb_build_array('Proyek klien terakhir', 'Proyek internal divisinya 100%', 'Kantor pusat', 'Tidak dialokasikan'), 1::smallint, 'Default = proyek internal divisi.', 'Seed 019'),
  (5::smallint, 'Total alokasi seorang karyawan harus …', jsonb_build_array('50%', '100%', 'Bebas', 'Lebih dari 100%'), 1::smallint, 'Alokasi harus tepat 100%.', 'Seed 019'),
  (5::smallint, 'Biaya karyawan yang dialokasikan ke proyek klien masuk akun …', jsonb_build_array('5-1300 Beban Tenaga Kerja Proyek', '6-1000 Gaji Overhead', '2-1200 Hutang Gaji', '4-1000 Pendapatan'), 0::smallint, 'Proyek klien = biaya proyek.', 'Seed 019'),
  (5::smallint, 'Siapa yang memposting jurnal payroll?', jsonb_build_array('FIN-PR', 'PJ di menu Jurnal', 'APY', 'Otomatis tanpa siapa pun'), 1::smallint, 'FIN-PR membuat draft, PJ memposting.', 'Seed 019'),
  (5::smallint, 'Pembayaran gaji, BPJS, PPh 21 bisa diajukan bila …', jsonb_build_array('Kapan saja', 'Jurnal payroll periode itu sudah Terposting', 'Setelah tahun berganti', 'Setelah sertifikat terbit'), 1::smallint, 'Bayar setelah jurnal POSTED.', 'Seed 019'),
  (5::smallint, 'Siapa yang menyetujui pembayaran payroll?', jsonb_build_array('Pemegang APY', 'PJ', 'AI', 'FIN-AR'), 0::smallint, 'Pembayaran payroll disetujui APY.', 'Seed 019'),
  (5::smallint, 'Jurnal saat pembayaran THP disetujui?', jsonb_build_array('Dr 2-1200 Hutang Gaji, Cr Bank', 'Dr Bank, Cr Hutang Gaji', 'Dr Beban Gaji, Cr Bank', 'Dr Bank, Cr Pendapatan'), 0::smallint, 'Pembayaran mengurangi hutang gaji.', 'Seed 019'),
  (5::smallint, 'Jurnal payroll yang sudah Terposting lalu payroll diproses ulang di Fusion4. Apa yang terjadi saat ''Perbarui jurnal''?', jsonb_build_array('Jurnal lama dihapus', 'Dibuat jurnal penyesuaian (Draft) sebesar selisihnya', 'Ditolak sistem', 'Pembayaran dibatalkan'), 1::smallint, 'Jurnal terposting tidak diubah; selisih lewat penyesuaian.', 'Seed 019'),
  (5::smallint, 'Ada potongan gaji di luar BPJS dan PPh 21. Akibatnya?', jsonb_build_array('Jurnal tetap jadi', 'Sistem menolak membuat jurnal, hubungi admin SmartFin', 'Potongan diabaikan', 'Masuk pendapatan'), 1::smallint, 'Potongan lain belum didukung jurnalnya.', 'Seed 019'),
  (5::smallint, 'Tanggal jurnal payroll adalah …', jsonb_build_array('Tanggal proses', 'Akhir bulan periode payroll', 'Tanggal transfer', 'Awal bulan berikut'), 1::smallint, 'Jurnal payroll bertanggal akhir bulan.', 'Seed 019'),
  (6::smallint, 'Akun hutang untuk pinjaman dari bank adalah …', jsonb_build_array('2-1600 Hutang Bank', '2-1610 Hutang Non-Bank', '2-1700 Hutang Leasing', '2-1100 Hutang Usaha'), 0::smallint, 'Pemberi bank → 2-1600.', 'Seed 019'),
  (6::smallint, 'Pinjaman jenis leasing dicatat di akun …', jsonb_build_array('2-1600', '2-1610', '2-1700 Hutang Leasing', '1-1500'), 2::smallint, 'Leasing → 2-1700.', 'Seed 019'),
  (6::smallint, 'Bunga pinjaman dibebankan ke …', jsonb_build_array('6-1600 Beban Bunga Pinjaman pada kode proyek pinjaman', 'Kantor pusat', 'Pendapatan bunga', 'Hutang bank'), 0::smallint, 'Bunga ke proyek pinjaman.', 'Seed 019'),
  (6::smallint, 'Siapa yang menyetujui register pinjaman dan pencairan?', jsonb_build_array('PJ proyek pinjaman', 'APY', 'AI', 'FIN-AR'), 0::smallint, 'Register dan pencairan oleh PJ.', 'Seed 019'),
  (6::smallint, 'Siapa yang menyetujui angsuran pinjaman?', jsonb_build_array('PJ', 'APY proyek pinjaman', 'FIN-PR', 'AI'), 1::smallint, 'Angsuran dan biaya oleh APY.', 'Seed 019'),
  (6::smallint, 'Pinjaman yang sudah berjalan sebelum SmartFin dipakai dicatat bagaimana?', jsonb_build_array('Tidak dicatat', 'Centang ''sudah berjalan'', isi sisa pokok per cut-off', 'Dicairkan ulang', 'Dicatat sebagai pendapatan'), 1::smallint, 'Sisa pokok dijurnal ke ekuitas saldo awal saat disetujui.', 'Seed 019'),
  (6::smallint, 'Jurnal saat register pinjaman berjalan disetujui?', jsonb_build_array('Dr 3-9000 Ekuitas Saldo Awal, Cr hutang pinjaman', 'Dr Bank, Cr Hutang', 'Dr Hutang, Cr Bank', 'Tidak ada jurnal'), 0::smallint, 'Sisa pokok awal dicatat terhadap ekuitas saldo awal.', 'Seed 019'),
  (6::smallint, 'Metode ''Bunga saja, pokok di akhir'' berarti …', jsonb_build_array('Angsuran tetap', 'Tiap bulan bayar bunga, pokok di angsuran terakhir', 'Pokok dibagi rata', 'Tanpa jadwal'), 1::smallint, 'Umum untuk modal kerja bank.', 'Seed 019'),
  (6::smallint, 'Tombol ''Cairkan'' hilang. Penyebabnya?', jsonb_build_array('Plafon sudah habis termasuk pencairan yang menunggu PJ', 'Rekening kosong', 'Pinjaman lunas', 'Bunga nol'), 0::smallint, 'Cairkan disembunyikan bila tidak ada sisa plafon.', 'Seed 019'),
  (6::smallint, 'Untuk pemberi non-bank yang memotong pajak atas bunga, centang …', jsonb_build_array('PPN', 'PPh 23', 'PPh 21', 'Retensi'), 1::smallint, 'PPh 23 atas bunga non-bank.', 'Seed 019'),
  (6::smallint, 'Uang keluar saat angsuran dengan PPh 23 adalah …', jsonb_build_array('Pokok + bunga + biaya − PPh 23', 'Pokok saja', 'Pokok + bunga + PPh 23', 'Bunga saja'), 0::smallint, 'PPh 23 disetor terpisah ke negara.', 'Seed 019'),
  (6::smallint, 'Status pinjaman berubah menjadi Lunas ketika …', jsonb_build_array('Diubah manual', 'Sisa pokok mencapai nol setelah angsuran disetujui', 'Tenor habis', 'PJ menutupnya'), 1::smallint, 'Status lunas otomatis.', 'Seed 019'),
  (7::smallint, 'Sumber utama tagihan invoice klien adalah …', jsonb_build_array('PO vendor', 'SMS (progress for invoice) yang sudah APPROVED di SMMS', 'Payroll', 'Rekening koran'), 1::smallint, 'Tagih dari SMS yang approved.', 'Seed 019'),
  (7::smallint, 'Siapa yang menyetujui invoice klien dan penerimaan uang?', jsonb_build_array('PJ proyek', 'APY', 'AI', 'FIN-AR'), 0::smallint, 'Persetujuan oleh PJ proyek invoice.', 'Seed 019'),
  (7::smallint, 'PPN WAPU artinya …', jsonb_build_array('PPN ditagih BIMA', 'PPN dipungut dan disetor klien, tidak ikut ditagih', 'Tanpa PPN', 'PPN dibayar vendor'), 1::smallint, 'WAPU: klien sebagai pemungut.', 'Seed 019'),
  (7::smallint, 'PPN ''dipungut BIMA'' dijurnal ke akun …', jsonb_build_array('2-1500 PPN Keluaran', '1-1400 PPN Masukan', '4-1000 Pendapatan', '1-1300 Piutang'), 0::smallint, 'PPN yang ditagih BIMA = PPN keluaran.', 'Seed 019'),
  (7::smallint, 'Retensi yang ditahan klien dicatat di akun …', jsonb_build_array('1-1310 Piutang Retensi', '4-1000 Pendapatan', '2-1500 PPN', '1-1450 PPh 23'), 0::smallint, 'Retensi = piutang retensi.', 'Seed 019'),
  (7::smallint, 'Jurnal saat invoice progress disetujui (tanpa PPN dipungut BIMA)?', jsonb_build_array('Dr Piutang Usaha + Piutang Retensi, Cr 4-1000 Pendapatan Kontrak', 'Dr Bank, Cr Pendapatan', 'Dr Pendapatan, Cr Piutang', 'Dr Piutang, Cr Bank'), 0::smallint, 'Pendapatan diakui sebesar DPP.', 'Seed 019'),
  (7::smallint, 'Invoice pencairan retensi saat disetujui …', jsonb_build_array('Menambah pendapatan lagi', 'Memindahkan Piutang Retensi ke Piutang Usaha, tanpa pendapatan baru', 'Tidak dijurnal', 'Mengurangi PPN'), 1::smallint, 'Pendapatan sudah diakui di invoice progress.', 'Seed 019'),
  (7::smallint, 'PPh 23 yang dipotong klien saat uang diterima dijurnal ke …', jsonb_build_array('1-1450 PPh 23 Dibayar Dimuka', '2-1410 Hutang PPh 23', '6-1420 Beban PPh Final', '4-1000'), 0::smallint, 'PPh 23 dipotong klien = pajak dibayar dimuka.', 'Seed 019'),
  (7::smallint, 'Invoice klien ditolak PJ. Apa yang terjadi dengan SMS di dalamnya?', jsonb_build_array('Hilang permanen', 'Dilepas dan bisa ditagih ulang', 'Otomatis disetujui', 'Dipindah ke proyek lain'), 1::smallint, 'SMS kembali ke daftar Siap Ditagih.', 'Seed 019'),
  (7::smallint, 'Nomor faktur pajak invoice klien …', jsonb_build_array('Wajib saat buat draft', 'Boleh diisi belakangan, juga setelah disetujui', 'Tidak perlu', 'Diisi klien'), 1::smallint, 'Faktur bisa diisi kemudian.', 'Seed 019'),
  (7::smallint, 'Penerimaan uang bisa dicicil?', jsonb_build_array('Tidak', 'Bisa; invoice jadi Dibayar sebagian sampai sisa nol', 'Hanya untuk retensi', 'Hanya dengan izin Director'), 1::smallint, 'Status Dibayar sebagian sampai lunas.', 'Seed 019'),
  (7::smallint, 'Satu SMS bisa ditagih di berapa invoice?', jsonb_build_array('Satu saja', 'Dua', 'Tidak terbatas', 'Tergantung PJ'), 0::smallint, 'SMS yang sudah ditagih tidak bisa masuk invoice lain.', 'Seed 019')
) v where not exists (select 1 from finance.training_question);
insert into finance.training_check_item (module_no, seq, label) select * from (values
  (1::smallint, 1::smallint, 'Mencatat nota dengan bukti dan kode proyek'),
  (1::smallint, 2::smallint, 'Mengajukan kasbon / pengeluaran langsung'),
  (1::smallint, 3::smallint, 'Menyetujui atau menolak dengan alasan (APC/APY)'),
  (1::smallint, 4::smallint, 'Mempertanggungjawabkan kasbon dengan nota'),
  (1::smallint, 5::smallint, 'Mencetak BBK dan memindai QR-nya'),
  (2::smallint, 1::smallint, 'Menginput invoice vendor dari PO'),
  (2::smallint, 2::smallint, 'Melengkapi dokumen Gate B'),
  (2::smallint, 3::smallint, 'Membaca status HOLD dan menjalankan Cek ulang'),
  (2::smallint, 4::smallint, 'Meng-approve invoice MATCHED (AI) atau membatalkan dengan alasan'),
  (3::smallint, 1::smallint, 'Membaca tabel jadwal (uang muka, pelunasan, sisa, back to back)'),
  (3::smallint, 2::smallint, 'Melengkapi dokumen Gate A uang muka'),
  (3::smallint, 3::smallint, 'Menyetujui jadwal (APY)'),
  (3::smallint, 4::smallint, 'Menandai lunas sesuai transfer nyata'),
  (3::smallint, 5::smallint, 'Mencetak BBK pembayaran'),
  (4::smallint, 1::smallint, 'Menambah rekening dan saldo awal'),
  (4::smallint, 2::smallint, 'Mengajukan mutasi bank dengan akun yang benar'),
  (4::smallint, 3::smallint, 'Menyetujui / menolak mutasi (PJ)'),
  (4::smallint, 4::smallint, 'Mengisi rekonsiliasi sampai selisih nol atau dijelaskan'),
  (5::smallint, 1::smallint, 'Mencocokkan ringkasan payroll dengan Fusion4'),
  (5::smallint, 2::smallint, 'Mengatur alokasi karyawan ke proyek (total 100%)'),
  (5::smallint, 3::smallint, 'Membuat jurnal payroll dan memeriksa rancangannya'),
  (5::smallint, 4::smallint, 'Mengajukan pembayaran THP / BPJS / PPh 21'),
  (5::smallint, 5::smallint, 'Menyetujui pembayaran (APY) dan mencetak BBK'),
  (6::smallint, 1::smallint, 'Mendaftarkan pinjaman (baru atau berjalan)'),
  (6::smallint, 2::smallint, 'Menyetujui register / pencairan (PJ)'),
  (6::smallint, 3::smallint, 'Mengajukan angsuran dari jadwal'),
  (6::smallint, 4::smallint, 'Menyetujui angsuran (APY) dan membuka Detail + BBK'),
  (7::smallint, 1::smallint, 'Membuat invoice dari SMS siap ditagih'),
  (7::smallint, 2::smallint, 'Mengatur retensi, PPN, dan PPh sesuai kontrak'),
  (7::smallint, 3::smallint, 'Menyetujui invoice (PJ)'),
  (7::smallint, 4::smallint, 'Mencatat penerimaan uang + PPh'),
  (7::smallint, 5::smallint, 'Membuat invoice pencairan retensi')
) v where not exists (select 1 from finance.training_check_item);
-- ---------- hak eksekusi ----------
revoke execute on function finance.trg_training_cert() from public, anon, authenticated;
revoke execute on function finance.training_recalc(bigint) from public, anon, authenticated;
revoke execute on function finance.training_setting(text, numeric) from public, anon, authenticated;
do $g$
declare f text;
begin
  foreach f in array array[
    'public.fin_training_overview(text)',
    'public.fin_save_training_session(text, bigint, smallint, date, bigint, text, text)',
    'public.fin_enroll_training(text, bigint, bigint[])',
    'public.fin_remove_training_participant(text, bigint)',
    'public.fin_set_training_practice(text, bigint, jsonb, text)',
    'public.fin_reset_training_attempts(text, bigint)',
    'public.fin_start_training_quiz(text, bigint)',
    'public.fin_submit_training_quiz(text, bigint, jsonb)',
    'public.fin_training_questions(text, smallint)',
    'public.fin_save_training_question(text, bigint, smallint, text, jsonb, smallint, text, boolean)',
    'public.fin_save_training_check_items(text, smallint, jsonb)',
    'public.fin_training_cert(text, bigint)',
    'public.fin_set_training_gate(text, smallint, boolean)',
    'public.fin_save_training_config(text, numeric, text, int, int, int)',
    'public.fin_verify_sign(text)']
  loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $g$;
