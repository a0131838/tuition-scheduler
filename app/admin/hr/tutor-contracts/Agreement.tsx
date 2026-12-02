import { CONSENT, type Snapshot } from "@/lib/tutor-contracts/terms";
import styles from "./contract.module.css";

export function Notice({
  error,
  message,
}: {
  error?: string;
  message?: string;
}) {
  if (error)
    return (
      <div className={styles.error} role="alert">
        {error}
      </div>
    );
  if (message)
    return (
      <div className={styles.message} role="status">
        {message}
      </div>
    );
  return null;
}

export function Agreement({
  snapshot,
  open = false,
}: {
  snapshot: Snapshot;
  open?: boolean;
}) {
  return (
    <details open={open} className={styles.panel}>
      <summary>
        Full agreement and Schedule 1 / 完整合同及费率附表 · {snapshot.version}
      </summary>
      <div className={styles.agreement} lang="en">
        {snapshot.paragraphs.map((line, index) =>
          /^\d+\.\s|^Schedule 1:|^Signatures$/.test(line) || index === 0 ? (
            <h3 key={index}>{line}</h3>
          ) : (
            <p key={index}>{line}</p>
          ),
        )}
      </div>
    </details>
  );
}

export function SignatureForm({
  action,
  expectedName,
  revision,
  hash,
  company = false,
}: {
  action: (form: FormData) => Promise<void>;
  expectedName: string;
  revision: number;
  hash: string;
  company?: boolean;
}) {
  return (
    <form
      action={action}
      id={company ? undefined : "tutor-signature"}
      className={`${styles.panel} ${styles.stack}`}
    >
      <h2>
        {company
          ? "Company countersignature / 公司签署"
          : "Tutor signature / 导师签署"}
      </h2>
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="hash" value={hash} />
      <label>
        Type your full name as shown / 输入合同所示姓名（{expectedName}）
        <input name="signature" required maxLength={200} autoComplete="off" />
      </label>
      <label>
        <input type="checkbox" name="consent" value="yes" required />
        {CONSENT} / 我已阅读并同意以输入姓名的方式电子签署此版本。
      </label>
      <button>
        {company
          ? "Countersign agreement / 完成公司签署"
          : "Sign agreement / 签署合同"}
      </button>
    </form>
  );
}
