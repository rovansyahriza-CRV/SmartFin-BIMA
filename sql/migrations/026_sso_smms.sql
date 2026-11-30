-- =====================================================================
-- SmartFin BIMA — Migration 026: Masuk SmartFin langsung dari Portal SMMS (tanpa login ulang)
-- Status : ✅ Sudah dijalankan (30 Nov 2026)
--
-- Portal SMMS meminta TIKET sekali pakai dengan token sesi SMMS-nya (operational.fusion_sessions,
-- dicek server). Tiket berlaku 2 menit, hanya disimpan sebagai hash, dan langsung hangus setelah
-- dipakai. SmartFin menukar tiket itu menjadi sesi SmartFin dengan aturan yang SAMA dengan fin_login:
-- akun aktif, punya kode FIN — atau, tanpa kode FIN, terdaftar di sesi training (kode TRN saja).
-- Password dan token sesi SMMS tidak pernah dikirim ke SmartFin atau ditaruh di URL.
-- =====================================================================

create table if not exists finance.sso_ticket (
  ticket_hash  bytea primary key,
  employee_id  bigint not null,
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now()
);
alter table finance.sso_ticket enable row level security;

-- Dipanggil Portal SMMS dengan token sesinya sendiri.
create or replace function public.fin_sso_ticket(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_t text;
begin
  v_id := operational.fusion_sesi(p_token);
  if v_id is null then
    return jsonb_build_object('error', 'Sesi Portal SMMS berakhir. Login ulang di Portal SMMS.');
  end if;
  delete from finance.sso_ticket where expires_at < now();
  v_t := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into finance.sso_ticket (ticket_hash, employee_id, expires_at)
  values (sha256(convert_to(v_t, 'UTF8')), v_id, now() + interval '2 minutes');
  return jsonb_build_object('ticket', v_t, 'expiresAt', now() + interval '2 minutes');
end; $$;

-- Dipanggil SmartFin: tukar tiket (sekali pakai) menjadi sesi SmartFin. Hasilnya berbentuk sama dengan fin_login.
create or replace function public.fin_login_ticket(p_ticket text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_pics text[]; v_auth text[]; v_cred text; v_token text;
begin
  if p_ticket is null or p_ticket !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('error', 'Tautan masuk dari Portal SMMS tidak valid.');
  end if;
  delete from finance.sessions where expires_at < now();
  delete from finance.sso_ticket
   where ticket_hash = sha256(convert_to(p_ticket, 'UTF8')) and expires_at > now()
  returning employee_id into v_id;
  if v_id is null then
    return jsonb_build_object('error', 'Tautan masuk dari Portal SMMS sudah kedaluwarsa atau sudah dipakai.');
  end if;
  select finance.tokens(coalesce(nullif(btrim(p."PIC"),''), p.pic)), finance.tokens(p."Author"), p."PasswordHas"
    into v_pics, v_auth, v_cred
    from public."paswordTbl" p where p."Id" = v_id and p."IsActive" = true;
  if not found then
    return jsonb_build_object('error', 'Akun tidak aktif.');
  end if;
  if not (v_pics && array['fin','fin-ap','fin-ar','fin-pr','fin-tax','fin-jv','fin-bva','fin-ast','fin-pc','fin-rpt']) then
    if not exists (select 1 from finance.training_result r where r.employee_id = v_id) then
      return jsonb_build_object('error', 'Akun ini belum punya akses SmartFin dan belum terdaftar di sesi training. Minta admin menambahkan PIC FIN atau mendaftarkan Anda ke sesi training.');
    end if;
    v_pics := array['trn'];
  end if;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into finance.sessions (token_hash, employee_id, credential_hash, expires_at)
  values (sha256(convert_to(v_token, 'UTF8')), v_id, sha256(convert_to(coalesce(v_cred, ''), 'UTF8')), now() + interval '8 hours');
  return jsonb_build_object(
    'token', v_token, 'id', v_id, 'name', finance.employee_name(v_id),
    'pic', (select coalesce(array_agg(x), array[]::text[]) from unnest(v_pics) x where x like 'fin%' or x = 'trn'),
    'author', (select coalesce(array_agg(x), array[]::text[]) from unnest(v_auth) x where x ~ '^(ai|pj|ab|apy|apc)(-|$)'),
    'expiresAt', now() + interval '8 hours');
end; $$;

revoke execute on function public.fin_sso_ticket(text) from public;
grant execute on function public.fin_sso_ticket(text) to anon, authenticated;
revoke execute on function public.fin_login_ticket(text) from public;
grant execute on function public.fin_login_ticket(text) to anon, authenticated;
