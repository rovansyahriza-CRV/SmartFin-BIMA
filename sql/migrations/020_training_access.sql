-- =====================================================================
-- SmartFin BIMA — Migration 020: Beri akses dari sertifikat training
-- Status : ✅ Sudah dijalankan (29 Nov 2026)
--
-- Lulus training TIDAK otomatis memberi kode akses. Migration ini menambah jalan pintas yang tetap
-- diputuskan admin: daftar "Lulus, belum punya kode" di menu Training, dengan tombol "Beri akses"
-- (hanya ALL). Server:
--   - mewajibkan sertifikat AKTIF modul itu untuk karyawan tersebut;
--   - hanya menerima kode yang memang milik modul itu (finance.training_module.access_pic/_author),
--     Author boleh bersuffix proyek (mis. APY-014);
--   - MENAMBAHKAN kode ke kolom PIC/pic/Author paswordTbl tanpa mengubah kode lain (SMMS/Fusion4 aman);
--   - mencatat setiap pemberian di finance.training_access_log (nilai lama & baru, siapa, kapan).
-- =====================================================================

alter table finance.training_module add column if not exists access_pic text[] not null default '{}';
alter table finance.training_module add column if not exists access_author text[] not null default '{}';
update finance.training_module m set access_pic = v.p, access_author = v.a
  from (values (1, array['fin-pc','fin-ap'], array['apc','apy']),
               (2, array['fin-ap'], array['ai']),
               (3, array['fin-ap'], array['apy']),
               (4, array['fin-ap','fin-jv'], array['pj']),
               (5, array['fin-pr','fin-ap'], array['apy']),
               (6, array['fin-ap','fin-jv'], array['pj','apy']),
               (7, array['fin-ar','fin-jv'], array['pj'])) v(no, p, a)
 where m.module_no = v.no and m.access_pic = '{}' and m.access_author = '{}';

create table if not exists finance.training_access_log (
  log_id         bigserial primary key,
  employee_id    bigint not null,
  employee_name  text not null,
  module_no      smallint not null references finance.training_module(module_no),
  cert_id        bigint not null references finance.training_cert(cert_id),
  added_pic      text[] not null default '{}',
  added_author   text[] not null default '{}',
  old_pic        text,
  new_pic        text,
  old_author     text,
  new_author     text,
  granted_by     text not null,
  granted_at     timestamptz not null default now()
);
alter table finance.training_access_log enable row level security;
create index if not exists training_access_log_emp on finance.training_access_log (employee_id);

-- Tambahkan kode ke daftar "A, B, C" bila belum ada (tanpa memperhatikan huruf besar/kecil). Urutan & kode lama tetap.
create or replace function finance.append_codes(p_old text, p_add text[])
returns text language plpgsql immutable set search_path = '' as $$
declare v_items text[]; v_low text[]; c text;
begin
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into v_items
    from regexp_split_to_table(coalesce(p_old, ''), '[,;\n\r]+') x;
  select coalesce(array_agg(lower(i)), '{}') into v_low from unnest(v_items) i;
  foreach c in array coalesce(p_add, '{}') loop
    if btrim(c) <> '' and not (lower(btrim(c)) = any(v_low)) then
      v_items := v_items || upper(btrim(c)); v_low := v_low || lower(btrim(c));
    end if;
  end loop;
  if v_items = '{}' then return p_old; end if;
  return array_to_string(v_items, ', ');
end; $$;

create or replace function public.fin_grant_training_access(p_token text, p_employee_id bigint, p_module_no smallint,
  p_pic text[], p_author text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare who bigint; m finance.training_module%rowtype; c finance.training_cert%rowtype; p public."paswordTbl"%rowtype;
        v_pic text[] := '{}'; v_auth text[] := '{}'; x text; v_base text; v_new_pic text; v_new_auth text;
        v_add_pic text[]; v_add_auth text[]; v_cur text[];
begin
  who := finance.check_session(p_token, array['all']);
  select * into m from finance.training_module where module_no = p_module_no;
  if m.module_no is null then raise exception 'Modul tidak ditemukan'; end if;
  select * into c from finance.training_cert where employee_id = p_employee_id and module_no = p_module_no and revoked_at is null
   order by issued_at desc limit 1;
  if c.cert_id is null then raise exception 'Karyawan ini belum punya sertifikat aktif Modul %. Akses hanya bisa diberikan setelah lulus.', p_module_no; end if;
  foreach x in array coalesce(p_pic, '{}') loop
    x := lower(btrim(x));
    if x = '' then continue; end if;
    if not (x = any(m.access_pic)) then raise exception 'Kode menu % bukan milik Modul %.', upper(x), p_module_no; end if;
    v_pic := v_pic || x;
  end loop;
  foreach x in array coalesce(p_author, '{}') loop
    x := lower(btrim(x));
    if x = '' then continue; end if;
    if x !~ '^[a-z]+(-[a-z0-9]{1,12})?$' then raise exception 'Format kode approval % tidak valid.', upper(x); end if;
    v_base := split_part(x, '-', 1);
    if not (v_base = any(m.access_author)) then raise exception 'Kode approval % bukan milik Modul %.', upper(x), p_module_no; end if;
    v_auth := v_auth || x;
  end loop;
  if cardinality(v_pic) + cardinality(v_auth) = 0 then raise exception 'Pilih minimal satu kode akses'; end if;

  select * into p from public."paswordTbl" where "Id" = p_employee_id for update;
  if p."Id" is null or not p."IsActive" then raise exception 'Akun karyawan tidak aktif'; end if;
  v_cur := finance.tokens(coalesce(nullif(btrim(p."PIC"),''), p.pic));
  select coalesce(array_agg(upper(t)), '{}') into v_add_pic from unnest(v_pic) t where not (t = any(v_cur));
  v_cur := finance.tokens(p."Author");
  select coalesce(array_agg(upper(t)), '{}') into v_add_auth from unnest(v_auth) t where not (t = any(v_cur));
  if cardinality(v_add_pic) + cardinality(v_add_auth) = 0 then raise exception 'Semua kode yang dipilih sudah dimiliki akun ini.'; end if;

  v_new_pic := finance.append_codes(coalesce(nullif(btrim(p."PIC"),''), p.pic), v_add_pic);
  v_new_auth := finance.append_codes(p."Author", v_add_auth);
  update public."paswordTbl" set "PIC" = v_new_pic, pic = v_new_pic, "Author" = v_new_auth where "Id" = p_employee_id;
  insert into finance.training_access_log (employee_id, employee_name, module_no, cert_id, added_pic, added_author,
                                           old_pic, new_pic, old_author, new_author, granted_by)
  values (p_employee_id, finance.employee_name(p_employee_id), p_module_no, c.cert_id, v_add_pic, v_add_auth,
          coalesce(nullif(btrim(p."PIC"),''), p.pic), v_new_pic, p."Author", v_new_auth, finance.employee_name(who));
  return jsonb_build_object('added_pic', v_add_pic, 'added_author', v_add_auth, 'pic', v_new_pic, 'author', v_new_auth);
end; $$;

create or replace function public.fin_training_access_log(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare who bigint;
begin
  who := finance.check_session(p_token, array['fin-trn','all']);
  return (select coalesce(jsonb_agg(jsonb_build_object('log_id', l.log_id, 'employee_name', l.employee_name, 'module_no', l.module_no,
            'added_pic', l.added_pic, 'added_author', l.added_author, 'granted_by', l.granted_by, 'granted_at', l.granted_at)
            order by l.granted_at desc), '[]'::jsonb)
            from (select * from finance.training_access_log order by granted_at desc limit 200) l);
end; $$;

-- ---------- hak eksekusi ----------
revoke execute on function finance.append_codes(text, text[]) from public, anon, authenticated;
revoke execute on function public.fin_grant_training_access(text, bigint, smallint, text[], text[]) from public;
grant execute on function public.fin_grant_training_access(text, bigint, smallint, text[], text[]) to anon, authenticated;
revoke execute on function public.fin_training_access_log(text) from public;
grant execute on function public.fin_training_access_log(text) to anon, authenticated;
