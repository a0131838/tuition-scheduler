"use client";
import { useState } from "react";
import type { Draft, Rate } from "@/lib/tutor-contracts/terms";
import styles from "./contract.module.css";

const blank: Rate = {
  course: "",
  subject: "",
  level: "",
  mode: "One-to-one",
  currency: "SGD",
  amount: "",
};
const fields = [
  ["tutor", "Tutor legal name / 导师合同姓名"],
  ["tutorEmail", "Tutor email / 导师邮箱"],
  ["tutorMobile", "Tutor mobile / 导师电话"],
  ["tutorAddress", "Tutor address / 导师地址"],
  ["identityReference", "Approved identity reference / 经核对的身份识别资料"],
  ["company", "Company legal name / 公司注册名称"],
  ["registration", "UEN / 注册编号"],
  ["address", "Registered address / 注册地址"],
  ["companyEmail", "Company notice email / 公司通知邮箱"],
  ["signerEmail", "Jasmine signing account email / Jasmine 签署账号"],
] as const;
const rateFields = [
  ["course", "Programme / 课程"],
  ["subject", "Subject / 科目"],
  ["level", "Level / 级别"],
  ["mode", "Teaching mode / 授课模式"],
  ["currency", "Currency / 币种"],
  ["amount", "Hourly fee / 每小时费率"],
] as const;

export default function DraftEditor({
  draft,
  revision,
  action,
}: {
  draft: Draft;
  revision: number;
  action: (form: FormData) => Promise<void>;
}) {
  const [rows, setRows] = useState(() =>
    (draft.rates.length ? draft.rates : [blank]).map((r, i) => ({
      ...r,
      key: i,
    })),
  );
  const [next, setNext] = useState(rows.length);
  return (
    <form action={action} className={styles.stack}>
      <input type="hidden" name="revision" value={revision} />
      <div className={styles.fields}>
        {fields.map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              name={key}
              defaultValue={draft[key]}
              autoComplete="off"
              maxLength={
                key === "address" || key === "tutorAddress" ? 400 : 200
              }
            />
          </label>
        ))}
      </div>
      <h2>Contract rate schedule / 本次合同费率</h2>
      {rows.map((row, index) => (
        <div className={styles.rate} key={row.key}>
          {rateFields.map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                name={key}
                aria-label={`${label} ${index + 1}`}
                maxLength={key === "currency" ? 3 : 120}
                value={row[key]}
                inputMode={key === "amount" ? "decimal" : undefined}
                onChange={(e) => {
                  const value = e.target.value;
                  setRows((current) =>
                    current.map((item) =>
                      item.key === row.key ? { ...item, [key]: value } : item,
                    ),
                  );
                }}
              />
            </label>
          ))}
          <button
            type="button"
            className={styles.secondary}
            onClick={() =>
              setRows((current) =>
                current.filter((item) => item.key !== row.key),
              )
            }
          >
            Remove / 移除
          </button>
        </div>
      ))}
      <button
        type="button"
        className={styles.secondary}
        disabled={rows.length >= 60}
        onClick={() => {
          setRows([...rows, { ...blank, key: next }]);
          setNext(next + 1);
        }}
      >
        Add rate / 手填一条费率
      </button>
      <label>
        Reason for rate changes or manual entries / 手填或调整的依据
        <textarea
          name="overrideNote"
          rows={3}
          maxLength={1000}
          defaultValue={draft.overrideNote}
        />
      </label>
      <button>Save draft / 保存草稿</button>
    </form>
  );
}
