-- 029 · Training: peserta sesi SmartFin bisa login di aplikasi latihan SMMS
-- - Kode login latihan per peserta (training_result.latihan_kode), dibuat saat trainer mengirim peserta.
-- - Alamat & kunci Google Sheet latihan disimpan di finance.setting (hanya trainer yang bisa baca/ubah).
-- - RPC trainer: fin_latihan_config, fin_save_latihan_config, fin_latihan_peserta.
-- - RPC peserta: fin_my_latihan (kode latihan milik sendiri).
-- Tidak mengubah alur post-test, checklist, kelulusan, maupun sertifikat yang sudah ada.

alter table finance.training_result add column if not exists latihan_kode text;

insert into finance.setting (key, value, notes) values
  ('latihan_sheet_url', '', 'URL Web App Google Sheet aplikasi latihan SMMS (…/exec)'),
  ('latihan_sheet_key', '', 'Kunci tulis Google Sheet latihan (tab _config di Sheet)'),
  ('latihan_app_url', 'https://smms.fusion4app.com/latihan/', 'Alamat aplikasi latihan SMMS')
on conflict (key) do nothing;

-- kode 6 karakter tanpa huruf/angka yang mirip (0/O, 1/I/L)
create or replace function finance.latihan_new_kode()
returns text language plpgsql volatile security definer set search_path to '' as $$
declare abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(6); k text := ''; i int;
begin
  for i in 0..5 loop k := k || substr(abc, (get_byte(b, i) % length(abc)) + 1, 1); end loop;
  return k;
end; $$;

create or replace function public.fin_latihan_config(p_token text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare who bigint;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  return jsonb_build_object(
    'sheet_url', coalesce((select value from finance.setting where key = 'latihan_sheet_url'), ''),
    'sheet_key', coalesce((select value from finance.setting where key = 'latihan_sheet_key'), ''),
    'app_url', coalesce(nullif((select value from finance.setting where key = 'latihan_app_url'), ''), 'https://smms.fusion4app.com/latihan/'));
end; $$;

create or replace function public.fin_save_latihan_config(p_token text, p_sheet_url text, p_sheet_key text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare who bigint; v_url text := btrim(coalesce(p_sheet_url, '')); v_key text := btrim(coalesce(p_sheet_key, ''));
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  if v_url <> '' and v_url !~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$' then
    raise exception 'URL harus URL Web App Google Apps Script (https://script.google.com/macros/s/…/exec)';
  end if;
  if v_url <> '' and length(v_key) < 16 then raise exception 'Kunci Sheet minimal 16 karakter (lihat tab _config di Sheet latihan)'; end if;
  insert into finance.setting (key, value, notes, updated_by, updated_at) values
    ('latihan_sheet_url', v_url, 'URL Web App Google Sheet aplikasi latihan SMMS (…/exec)', finance.employee_name(who), now()),
    ('latihan_sheet_key', v_key, 'Kunci tulis Google Sheet latihan (tab _config di Sheet)', finance.employee_name(who), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  return jsonb_build_object('ok', true);
end; $$;

-- Daftar peserta sesi + kode latihan (kode dibuat bila belum ada). Hanya trainer.
create or replace function public.fin_latihan_peserta(p_token text, p_session_id bigint)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare who bigint; s finance.training_session%rowtype; r record;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  select * into s from finance.training_session where session_id = p_session_id;
  if s.session_id is null then raise exception 'Sesi tidak ditemukan'; end if;
  if s.module_no < 11 then raise exception 'Aplikasi latihan hanya untuk modul SMMS'; end if;
  for r in select result_id from finance.training_result where session_id = s.session_id and latihan_kode is null for update loop
    update finance.training_result set latihan_kode = finance.latihan_new_kode() where result_id = r.result_id;
  end loop;
  return jsonb_build_object(
    'session_id', s.session_id, 'module_no', s.module_no, 'session_date', s.session_date, 'trainer_name', s.trainer_name,
    'peserta', (select coalesce(jsonb_agg(jsonb_build_object('result_id', x.result_id, 'employee_id', x.employee_id,
                  'nama', x.employee_name, 'kode', x.latihan_kode) order by x.employee_name), '[]'::jsonb)
                from finance.training_result x where x.session_id = s.session_id));
end; $$;

-- Kode latihan milik peserta yang login (untuk ditampilkan di halaman Training-nya).
create or replace function public.fin_my_latihan(p_token text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare who bigint;
begin
  who := finance.check_session(p_token, array['fin','all','fin-ap','fin-ar','fin-pc','fin-pr','fin-jv','fin-bva','fin-ast','fin-trn','trn']);
  return jsonb_build_object(
    'app_url', coalesce(nullif((select value from finance.setting where key = 'latihan_app_url'), ''), 'https://smms.fusion4app.com/latihan/'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('result_id', r.result_id, 'kode', r.latihan_kode)), '[]'::jsonb)
              from finance.training_result r where r.employee_id = who and r.latihan_kode is not null));
end; $$;

revoke all on function finance.latihan_new_kode() from public, anon, authenticated;
grant execute on function public.fin_latihan_config(text) to anon, authenticated;
grant execute on function public.fin_save_latihan_config(text, text, text) to anon, authenticated;
grant execute on function public.fin_latihan_peserta(text, bigint) to anon, authenticated;
grant execute on function public.fin_my_latihan(text) to anon, authenticated;
