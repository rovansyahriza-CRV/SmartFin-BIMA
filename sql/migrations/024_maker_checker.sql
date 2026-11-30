-- =====================================================================
-- SmartFin BIMA — Migration 024: Aturan maker-checker (penginput ≠ penyetuju)
-- Status : ✅ Sudah dijalankan (29 Nov 2026)
--
-- Sebelumnya server tidak menolak bila orang yang sama menginput lalu menyetujui transaksinya sendiri.
-- Dengan formasi ramping (Finance Manager memegang FIN-AP + AI, FIN-JV + PJ), celah itu harus ditutup.
--
-- Cara kerja:
--   1. finance.check_session() mencatat pelaku di setelan transaksi: finance.who (Id) dan finance.super
--      (1 bila FIN-SUPER). Setiap RPC SmartFin memanggil check_session lebih dulu, jadi nilai ini selalu
--      milik orang yang sedang klik.
--   2. Trigger BEFORE UPDATE di tiap tabel transaksi: bila status berubah ke status "disetujui/diposting"
--      dan pelaku = pembuat data (Id pembuat, atau nama pembuat untuk tabel lama yang hanya menyimpan nama),
--      perubahan DITOLAK. Menolak/membatalkan data sendiri tetap boleh.
--   3. Pengecualian: akun FIN-SUPER (cadangan darurat), dan proses sistem/otomatis (tanpa sesi, atau
--      pembuat "auto").
--   4. Kasbon: pegawai penerima kasbon juga tidak boleh menyetujui kasbonnya sendiri.
--      Pembayaran vendor: penginput invoice tidak boleh menyetujui pembayaran invoice itu.
--   5. project_budget diberi kolom created_by_id yang terisi otomatis saat budget dibuat.
-- =====================================================================

-- ---------- 1. check_session mencatat pelaku ----------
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
  perform set_config('finance.who', who::text, true);
  perform set_config('finance.super', case when 'all' = any(pics) then '1' else '0' end, true);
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

-- ---------- 2. trigger umum ----------
-- TG_ARGV: [0] status persetujuan dipisah koma | [1] kolom Id pembuat ('' = tidak ada)
--          [2] kolom nama pembuat ('' = tidak ada) | [3] kolom Id lain yang juga tidak boleh menyetujui ('' = tidak ada)
create or replace function finance.trg_maker_checker()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_who bigint; v_new jsonb; v_old jsonb; v_name text; v_maker_name text;
begin
  v_who := nullif(current_setting('finance.who', true), '')::bigint;
  if v_who is null or current_setting('finance.super', true) = '1' then return new; end if;
  v_new := to_jsonb(new); v_old := to_jsonb(old);
  if (v_new ->> 'status') is not distinct from (v_old ->> 'status') then return new; end if;
  if not ((v_new ->> 'status') = any(string_to_array(tg_argv[0], ','))) then return new; end if;
  if (tg_argv[1] <> '' and (v_new ->> tg_argv[1])::bigint = v_who)
     or (tg_argv[3] <> '' and (v_new ->> tg_argv[3])::bigint = v_who) then
    raise exception 'Transaksi ini Anda input atau ajukan sendiri. Persetujuan harus oleh orang lain (aturan maker-checker).'
      using errcode = '42501';
  end if;
  if tg_argv[2] <> '' then
    v_maker_name := btrim(v_new ->> tg_argv[2]);
    if v_maker_name is not null and v_maker_name <> '' and lower(v_maker_name) <> 'auto' then
      v_name := finance.employee_name(v_who);
      if lower(v_maker_name) = lower(btrim(v_name)) then
        raise exception 'Transaksi ini Anda input atau ajukan sendiri. Persetujuan harus oleh orang lain (aturan maker-checker).'
          using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end; $$;

-- Pembayaran vendor: penginput invoice tidak boleh menyetujui pembayarannya
create or replace function finance.trg_maker_checker_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_who bigint; v_inv bigint; v_maker text;
begin
  v_who := nullif(current_setting('finance.who', true), '')::bigint;
  if v_who is null or current_setting('finance.super', true) = '1' then return new; end if;
  if new.status is not distinct from old.status or new.status <> 'APPROVED' then return new; end if;
  v_inv := coalesce(new.invoice_id, new.applied_invoice_id);
  if v_inv is null then return new; end if;
  select created_by into v_maker from finance.vendor_invoice where invoice_id = v_inv;
  if v_maker is not null and lower(btrim(v_maker)) <> 'auto'
     and lower(btrim(v_maker)) = lower(btrim(finance.employee_name(v_who))) then
    raise exception 'Invoice untuk pembayaran ini Anda input sendiri. Persetujuan pembayaran harus oleh orang lain (aturan maker-checker).'
      using errcode = '42501';
  end if;
  return new;
end; $$;

-- Budget: catat pembuat otomatis, dan tolak persetujuan oleh pembuatnya
alter table finance.project_budget add column if not exists created_by_id bigint;
create or replace function finance.trg_budget_maker()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_who bigint;
begin
  v_who := nullif(current_setting('finance.who', true), '')::bigint;
  if tg_op = 'INSERT' then
    if new.created_by_id is null then new.created_by_id := v_who; end if;
    return new;
  end if;
  if v_who is null or current_setting('finance.super', true) = '1' then return new; end if;
  if old.approved_at is null and new.approved_at is not null and new.created_by_id = v_who then
    raise exception 'Budget ini Anda input sendiri. Persetujuan harus oleh orang lain (aturan maker-checker).'
      using errcode = '42501';
  end if;
  return new;
end; $$;

revoke execute on function finance.trg_maker_checker() from public, anon, authenticated;
revoke execute on function finance.trg_maker_checker_payment() from public, anon, authenticated;
revoke execute on function finance.trg_budget_maker() from public, anon, authenticated;

-- ---------- 3. pasang di tabel transaksi ----------
drop trigger if exists trg_mc on finance.vendor_invoice;
create trigger trg_mc before update of status on finance.vendor_invoice for each row
  execute function finance.trg_maker_checker('APPROVED', '', 'created_by', '');
drop trigger if exists trg_mc on finance.payment_schedule;
create trigger trg_mc before update of status on finance.payment_schedule for each row
  execute function finance.trg_maker_checker_payment();
drop trigger if exists trg_mc on finance.cash_request;
create trigger trg_mc before update of status on finance.cash_request for each row
  execute function finance.trg_maker_checker('APPROVED', 'requested_by_id', 'requested_by', 'employee_id');
drop trigger if exists trg_mc on finance.cash_expense;
create trigger trg_mc before update of status on finance.cash_expense for each row
  execute function finance.trg_maker_checker('APPROVED', 'submitted_by_id', 'submitted_by', '');
drop trigger if exists trg_mc on finance.bank_txn;
create trigger trg_mc before update of status on finance.bank_txn for each row
  execute function finance.trg_maker_checker('APPROVED', 'requested_by_id', 'requested_by', '');
drop trigger if exists trg_mc on finance.bank_recon;
create trigger trg_mc before update of status on finance.bank_recon for each row
  execute function finance.trg_maker_checker('APPROVED', '', 'created_by', '');
drop trigger if exists trg_mc on finance.payroll_payment;
create trigger trg_mc before update of status on finance.payroll_payment for each row
  execute function finance.trg_maker_checker('APPROVED', 'requested_by_id', 'requested_by', '');
drop trigger if exists trg_mc on finance.loan;
create trigger trg_mc before update of status on finance.loan for each row
  execute function finance.trg_maker_checker('ACTIVE', 'created_by_id', 'created_by', '');
drop trigger if exists trg_mc on finance.loan_txn;
create trigger trg_mc before update of status on finance.loan_txn for each row
  execute function finance.trg_maker_checker('APPROVED', 'requested_by_id', 'requested_by', '');
drop trigger if exists trg_mc on finance.ar_invoice;
create trigger trg_mc before update of status on finance.ar_invoice for each row
  execute function finance.trg_maker_checker('APPROVED', 'created_by_id', 'created_by', '');
drop trigger if exists trg_mc on finance.ar_receipt;
create trigger trg_mc before update of status on finance.ar_receipt for each row
  execute function finance.trg_maker_checker('APPROVED', 'requested_by_id', 'requested_by', '');
drop trigger if exists trg_mc on finance.asset_disposal;
create trigger trg_mc before update of status on finance.asset_disposal for each row
  execute function finance.trg_maker_checker('APPROVED', 'requested_by_id', 'requested_by', '');
drop trigger if exists trg_mc on finance.journal;
create trigger trg_mc before update of status on finance.journal for each row
  execute function finance.trg_maker_checker('POSTED', '', 'created_by', '');
drop trigger if exists trg_mc on finance.project_budget;
create trigger trg_mc before insert or update of approved_at on finance.project_budget for each row
  execute function finance.trg_budget_maker();
