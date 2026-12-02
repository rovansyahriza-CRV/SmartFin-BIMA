-- 028: Barang retur (dikembalikan end user ke gudang HO) boleh dikirim lagi ke site.
-- Sisa siap kirim per item PO = diterima dari vendor + diretur ke gudang HO - sudah dikirim.
-- Retur ditelusuri: materialReturn -> endUserReceiving -> siteReceiving -> delivery (PODetailID).
-- Hanya mengubah perhitungan v_sisa di public.kirim_barang; selebihnya sama persis dengan versi sebelumnya.

begin;

create or replace function operational.qty_retur_ho(p_podetail bigint)
returns numeric
language sql
stable
security definer
set search_path to ''
as $$
    select coalesce(sum(m."QtyReturned"), 0)
    from public."materialReturn" m
    join public."endUserReceiving" e on e."ConfirmationID" = m."ConfirmationID"
    join public."siteReceiving" s on s."ReceivingID" = e."ReceivingID"
    join public.delivery d on d."DeliveryID" = s."DeliveryID"
    where d."PODetailID" = p_podetail;
$$;
revoke all on function operational.qty_retur_ho(bigint) from public;

CREATE OR REPLACE FUNCTION public.kirim_barang(p_token text, p_poid bigint, p_tujuan text, p_notes text, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor bigint := operational.sesi_staf(p_token);
    v_it    record;
    v_sisa  numeric;
    v_sj    text;
    v_n     integer;
BEGIN
    IF v_actor IS NULL THEN
        RETURN jsonb_build_object('status', 'SESSION_EXPIRED', 'message', 'Sesi habis. Buka Badge dan masukkan PIN lagi.');
    END IF;
    IF NOT operational.s5_boleh(v_actor, 'kirim', p_poid) THEN
        RETURN jsonb_build_object('status', 'NO_ACCESS', 'message', 'Anda tidak terdaftar sebagai Pengirim barang untuk proyek PO ini.');
    END IF;
    IF btrim(COALESCE(p_tujuan, '')) = '' THEN
        RETURN jsonb_build_object('status', 'INVALID', 'message', 'Pilih tujuan site dulu.');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('s5-po:' || p_poid, 0));
    SELECT count(*) INTO v_n FROM operational.s5_items(p_items, 'podetailId');
    IF v_n = 0 THEN
        RETURN jsonb_build_object('status', 'INVALID', 'message', 'Isi minimal 1 qty yang dikirim.');
    END IF;
    FOR v_it IN SELECT * FROM operational.s5_items(p_items, 'podetailId') LOOP
        IF v_it.qty IS NULL OR v_it.qty <= 0 THEN
            RETURN jsonb_build_object('status', 'INVALID', 'message', 'Qty kirim harus lebih dari 0.');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public."purchaseOrderDetail" WHERE "PODetailID" = v_it.id AND "POID" = p_poid) THEN
            RETURN jsonb_build_object('status', 'INVALID', 'message', 'Item bukan bagian dari PO ini.');
        END IF;
        v_sisa := COALESCE((SELECT sum("QtyReceived") FROM public."vendorReceiving" WHERE "PODetailID" = v_it.id), 0)
                + operational.qty_retur_ho(v_it.id)
                - COALESCE((SELECT sum("QtyDelivered") FROM public.delivery WHERE "PODetailID" = v_it.id), 0);
        IF v_it.qty > v_sisa THEN
            RETURN jsonb_build_object('status', 'INVALID', 'message', 'Qty kirim melebihi sisa siap kirim (' || v_sisa || ').');
        END IF;
    END LOOP;

    v_sj := public.generate_surat_jalan_no();
    INSERT INTO public.delivery ("POID", "PODetailID", "QtyDelivered", "PengirimBy", "DeliveredBy", "DestinationSite", "SuratJalanNo", "Notes")
    SELECT p_poid, i.id, i.qty, v_actor, NULL, left(btrim(p_tujuan), 200), v_sj, NULLIF(left(btrim(COALESCE(p_notes, '')), 1000), '')
    FROM operational.s5_items(p_items, 'podetailId') i;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN jsonb_build_object('status', 'OK', 'suratJalanNo', v_sj, 'jumlah', v_n);
END;
$function$;

commit;
