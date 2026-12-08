"use client";
import { useEffect, useRef, useState } from "react";
export default function PostingPreview(p: {
  renewal: boolean;
  balance: number;
  total: number;
  invoices: {
    id: string;
    number: string;
    initial: boolean;
    used: boolean;
    amount: number;
  }[];
  manual: { id: string; minutes: number; date: string }[];
  selected?: string | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, set] = useState({ minutes: 0, add: 0, fee: 0, invoice: "", error: "" });
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    function compute() {
      const data = new FormData(form!);
      const minutes = Number(data.get("totalMinutes")),
        fee = Number(data.get("feeAmount"));
      const link = p.renewal
        ? data.get("invoiceChoiceMode") === "LINK_EXISTING"
        : p.invoices.length > 0;
      const invoice = link
        ? p.renewal
          ? p.invoices.find((i) => i.id === data.get("invoiceChoiceInvoiceId"))
          : p.invoices[0]
        : undefined;
      const manual = p.manual.find((t) => t.id === data.get("postedTxnId"));
      const add = p.renewal && !manual ? minutes : 0;
      const error =
        !Number.isSafeInteger(minutes) || minutes < 1
          ? "核对分钟 / Check minutes"
          : !p.renewal && (p.total !== minutes || p.invoices.length > 1)
            ? "首购数量或发票待核对 / Check initial sale"
            : link && !invoice
              ? "请选择发票 / Select invoice"
              : invoice &&
                  (invoice.used ||
                    (p.renewal && invoice.initial) ||
                    Math.round(fee * 100) !== Math.round(invoice.amount * 100))
                ? "发票已占用或金额不符 / Invoice used or amount differs"
                : p.manual.length &&
                    p.renewal &&
                    (!manual || manual.minutes !== minutes || !invoice)
                  ? "请匹配手工购入和原发票 / Match top-up and invoice"
                  : "";
      const field=form!.querySelector<HTMLInputElement>('input[name="totalMinutes"]');
      field?.setCustomValidity(error);
      set({
        minutes,
        fee,
        add,
        invoice: invoice?.number ?? (link ? "—" : "新开 / New"),
        error,
      });
    }
    compute();
    form.addEventListener("input", compute);
    form.addEventListener("change", compute);
    return () => {
      form.removeEventListener("input", compute);
      form.removeEventListener("change", compute);
    };
  }, [p]);
  return (
    <div
      ref={ref}
      style={{
        background: state.error ? "#fff4dd" : "#e8f6f1",
        borderRadius: 10,
        padding: 15,
        lineHeight: 1.65,
      }}
    >
      {p.renewal && p.manual.length > 0 && (
        <label>
          已入账购入 / Posted purchase{" "}
          <select
            name="postedTxnId"
            required
            defaultValue={p.selected ?? ""}
            style={{ maxWidth: "100%" }}
          >
            <option value="">核对原流水 / Select original top-up</option>
            {p.manual.map((t) => (
              <option key={t.id} value={t.id}>
                {t.date} · {t.minutes} min · {t.id}
              </option>
            ))}
          </select>
          <div>
            请关联原发票并填写确认备注 / Link the original invoice and record
            the reason.
          </div>
        </label>
      )}
      <strong>
        签署影响预览 / Signing preview ·{" "}
        {p.renewal ? "续费 / Renewal" : "首购 / First purchase"}
      </strong>
      <div>
        课包总量 / Total {p.total} min · 合同 / Contract {state.minutes} min ·
        发票 / Invoice {state.invoice} · 合同金额 / Fee SGD {Number.isFinite(state.fee) ? state.fee.toFixed(2) : "—"}
      </div>
      {state.error ? (
        <b role="alert">{state.error}</b>
      ) : (
        <div aria-live="polite">
          本笔已入账 / Credited {state.minutes - state.add} min ·{" "}
          <b>新增 / Add {state.add} min</b> · 余额 / Balance {p.balance} →{" "}
          {p.balance + state.add} min
        </div>
      )}
      <small>
        保存前核对，签署时重新校验 / Verify before saving. Checked again at
        signing.
      </small>
    </div>
  );
}
