-- 030 · Training: nilai praktik otomatis dari aplikasi latihan SMMS
-- - Per modul: practice_mode CHECKLIST (seperti sekarang) atau AUTO (nilai dari aplikasi latihan),
--   bobot post-test/praktik dan batas minimal masing-masing. Modul SMMS 2 (12) = AUTO, 40/60, min 60/60.
-- - Per peserta: nilai praktik otomatis, koreksi trainer (wajib alasan), rincian rapor, nilai akhir.
-- - Kelulusan modul AUTO: nilai akhir >= nilai lulus (70) DAN post-test >= min DAN praktik >= min.
--   Modul CHECKLIST tidak berubah (nilai akhir = nilai post-test).
-- - Sertifikat mencetak nilai akhir.
-- - RPC: fin_training_nilai, fin_set_training_practice_auto, fin_adjust_training_practice.

alter table finance.training_module
  add column if not exists practice_mode text not null default 'CHECKLIST',
  add column if not exists w_test numeric not null default 40,
  add column if not exists w_practice numeric not null default 60,
  add column if not exists min_test numeric not null default 60,
  add column if not exists min_practice numeric not null default 60;
do $$ begin
  alter table finance.training_module add constraint training_module_practice_mode_chk check (practice_mode in ('CHECKLIST','AUTO'));
exception when duplicate_object then null; end $$;
update finance.training_module set practice_mode = 'AUTO' where module_no = 12;

alter table finance.training_result
  add column if not exists practice_auto numeric,      -- nilai dari aplikasi latihan
  add column if not exists practice_score numeric,     -- nilai praktik yang dipakai (otomatis / koreksi trainer)
  add column if not exists practice_reason text,       -- alasan koreksi trainer (null = pakai nilai otomatis)
  add column if not exists practice_status text,       -- SELESAI / BERJALAN (status di aplikasi latihan saat diambil)
  add column if not exists practice_detail jsonb,      -- rincian rapor
  add column if not exists final_score numeric;        -- nilai akhir

create or replace function finance.training_recalc(p_result_id bigint)
returns void language plpgsql security definer set search_path to '' as $function$
declare r finance.training_result%rowtype; m finance.training_module%rowtype; v_score numeric; v_prac boolean; v_n int; v_final numeric;
        v_pass numeric := finance.training_setting('training_pass_score', 70);
begin
  select * into r from finance.training_result where result_id = p_result_id for update;
  if r.result_id is null then return; end if;
  select mm.* into m from finance.training_module mm join finance.training_session s on s.module_no = mm.module_no where s.session_id = r.session_id;
  select max(score) into v_score from finance.training_attempt where result_id = r.result_id and status in ('SUBMITTED','EXPIRED');
  if m.practice_mode = 'AUTO' then
    v_prac := coalesce(r.practice_score >= m.min_practice, false);
    v_final := case when v_score is not null and r.practice_score is not null and (m.w_test + m.w_practice) > 0
                    then round((v_score * m.w_test + r.practice_score * m.w_practice) / (m.w_test + m.w_practice), 1) end;
    update finance.training_result
       set score = v_score, practice_ok = v_prac, final_score = v_final,
           passed = coalesce(v_final >= v_pass and v_score >= m.min_test, false) and v_prac
     where result_id = r.result_id;
  else
    select count(*), coalesce(bool_and(coalesce((r.practice ->> i.item_id::text)::boolean, false)), false)
      into v_n, v_prac from finance.training_check_item i where i.module_no = m.module_no and i.is_active;
    if v_n = 0 then v_prac := false; end if;
    update finance.training_result
       set score = v_score, practice_ok = v_prac, final_score = v_score,
           passed = coalesce(v_score >= v_pass, false) and v_prac
     where result_id = r.result_id;
  end if;
end; $function$;

-- Sertifikat: nilai = nilai akhir (modul CHECKLIST: sama dengan nilai post-test).
create or replace function finance.trg_training_cert()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare s finance.training_session%rowtype; m finance.training_module%rowtype; c finance.training_cert%rowtype;
        v_no text; v_pfx text; v_n int; k record; v_nilai numeric := coalesce(new.final_score, new.score);
begin
  select * into c from finance.training_cert where result_id = new.result_id;
  if not new.passed then
    if c.cert_id is not null and c.revoked_at is null then
      update finance.training_cert set revoked_at = now() where cert_id = c.cert_id;
    end if;
    return new;
  end if;
  if c.cert_id is not null then
    update finance.training_cert set revoked_at = null, score = v_nilai where cert_id = c.cert_id;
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
          new.employee_name, k.pos, k.dept, m.module_no, m.name, v_nilai, s.session_date, s.trainer_name,
          nullif((select value from finance.setting where key = 'training_director_name'), ''));
  return new;
end; $function$;

drop trigger if exists trg_sft_result_cert on finance.training_result;
create trigger trg_sft_result_cert after insert or update of score, practice_ok, passed, final_score
  on finance.training_result for each row execute function finance.trg_training_cert();

-- Hitung ulang nilai akhir untuk semua peserta yang sudah ada (modul CHECKLIST: final = post-test).
do $$ declare x record; begin
  for x in select result_id from finance.training_result loop perform finance.training_recalc(x.result_id); end loop;
end $$;

-- Data nilai praktik untuk halaman Training (melengkapi fin_training_overview).
create or replace function public.fin_training_nilai(p_token text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare who bigint; v_admin boolean;
begin
  who := finance.check_session(p_token, array['fin','all','fin-ap','fin-ar','fin-pc','fin-pr','fin-jv','fin-bva','fin-ast','fin-trn','trn']);
  v_admin := finance.emp_has(who, 'all') or finance.emp_has(who, 'fin-trn');
  return jsonb_build_object(
    'modules', (select coalesce(jsonb_agg(jsonb_build_object('module_no', m.module_no, 'practice_mode', m.practice_mode,
                  'w_test', m.w_test, 'w_practice', m.w_practice, 'min_test', m.min_test, 'min_practice', m.min_practice)), '[]'::jsonb)
                from finance.training_module m),
    'results', (select coalesce(jsonb_agg(jsonb_build_object('result_id', r.result_id, 'practice_auto', r.practice_auto,
                  'practice_score', r.practice_score, 'practice_reason', r.practice_reason, 'practice_status', r.practice_status,
                  'practice_at', r.practice_at, 'final_score', r.final_score,
                  'practice_detail', case when v_admin or r.employee_id = who then r.practice_detail end)), '[]'::jsonb)
                from finance.training_result r where v_admin or r.employee_id = who));
end; $function$;

-- Simpan nilai praktik otomatis dari Google Sheet latihan (dipanggil tombol "Ambil nilai praktik").
-- p_items: [{result_id, nilai, status, detail}]. Peserta yang punya koreksi trainer tetap memakai nilai koreksi.
create or replace function public.fin_set_training_practice_auto(p_token text, p_session_id bigint, p_items jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare who bigint; s finance.training_session%rowtype; m finance.training_module%rowtype; it jsonb; v_rid bigint; v_n numeric; n int := 0;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  select * into s from finance.training_session where session_id = p_session_id;
  if s.session_id is null then raise exception 'Sesi tidak ditemukan'; end if;
  select * into m from finance.training_module where module_no = s.module_no;
  if m.practice_mode <> 'AUTO' then raise exception 'Modul ini memakai checklist praktik, bukan nilai otomatis'; end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then raise exception 'Format nilai tidak valid'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v_rid := nullif(it ->> 'result_id', '')::bigint;
    v_n := nullif(it ->> 'nilai', '')::numeric;
    if v_rid is null or v_n is null or v_n < 0 or v_n > 100 then continue; end if;
    if upper(coalesce(it ->> 'status', '')) = 'BELUM' then continue; end if;
    update finance.training_result
       set practice_auto = v_n,
           practice_score = case when practice_reason is null then v_n else practice_score end,
           practice_status = upper(coalesce(it ->> 'status', '')),
           practice_detail = case when jsonb_typeof(it -> 'detail') = 'object' then it -> 'detail' else practice_detail end,
           practice_by = finance.employee_name(who), practice_at = now()
     where result_id = v_rid and session_id = s.session_id;
    if found then perform finance.training_recalc(v_rid); n := n + 1; end if;
  end loop;
  return jsonb_build_object('ok', true, 'updated', n);
end; $function$;

-- Koreksi nilai praktik oleh trainer (alasan wajib). p_score null = kembali ke nilai otomatis.
create or replace function public.fin_adjust_training_practice(p_token text, p_result_id bigint, p_score numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare who bigint; r finance.training_result%rowtype; v_reason text := btrim(coalesce(p_reason, ''));
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  select * into r from finance.training_result where result_id = p_result_id;
  if r.result_id is null then raise exception 'Peserta tidak ditemukan'; end if;
  if p_score is null then
    update finance.training_result set practice_score = practice_auto, practice_reason = null,
           practice_by = finance.employee_name(who), practice_at = now() where result_id = p_result_id;
  else
    if p_score < 0 or p_score > 100 then raise exception 'Nilai praktik harus 0–100'; end if;
    if length(v_reason) < 10 then raise exception 'Alasan koreksi wajib diisi (minimal 10 karakter)'; end if;
    update finance.training_result set practice_score = p_score,
           practice_reason = v_reason || ' — ' || finance.employee_name(who) || ', ' || to_char(now() at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'),
           practice_by = finance.employee_name(who), practice_at = now() where result_id = p_result_id;
  end if;
  perform finance.training_recalc(p_result_id);
  return (select jsonb_build_object('practice_score', x.practice_score, 'final_score', x.final_score, 'passed', x.passed)
            from finance.training_result x where x.result_id = p_result_id);
end; $function$;

grant execute on function public.fin_training_nilai(text) to anon, authenticated;
grant execute on function public.fin_set_training_practice_auto(text, bigint, jsonb) to anon, authenticated;
grant execute on function public.fin_adjust_training_practice(text, bigint, numeric, text) to anon, authenticated;
