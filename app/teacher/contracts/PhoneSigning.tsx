"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "@/app/admin/hr/tutor-contracts/contract.module.css";

export default function PhoneSigning({
  id,
  qr,
  phonePath,
}: {
  id: string;
  qr: string;
  phonePath: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();

    async function check() {
      try {
        if (document.visibilityState === "visible") {
          const response = await fetch(
            `/api/hr/tutor-contracts/${encodeURIComponent(id)}/status`,
            {
              cache: "no-store",
              signal: controller.signal,
            },
          );
          if (response.status === 401 || response.status === 404) {
            stopped = true;
            router.refresh();
            return;
          }
          if (response.ok && (await response.json()).status !== "SENT") {
            stopped = true;
            router.refresh();
          }
        }
      } catch {
        // A temporary network interruption can be retried on the next poll.
      } finally {
        if (!stopped) timer = setTimeout(check, 4000);
      }
    }

    void check();
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, open, router]);

  return (
    <details
      className={styles.panel}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Scan to sign on your phone / 扫码用手机签署</summary>
      <div className={styles.phoneSigning}>
        {/* The QR is generated locally and contains only the agreement route. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={qr}
          width={224}
          height={224}
          alt="QR code to open the agreement on your phone / 手机签署二维码"
        />
        <div>
          <p>
            Scan with your phone camera and open the SGT page in your browser.
            Sign in with your tutor account if prompted.
          </p>
          <p>
            用手机相机扫码，在浏览器登录老师账号并签署。保留此窗口打开，签署状态会自动更新。
          </p>
          <a href={phonePath}>Open mobile signing page / 打开手机签署页</a>
        </div>
      </div>
    </details>
  );
}
