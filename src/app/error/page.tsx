
"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { abortExperience, ApiRequestError, getCurrentExperience } from "@/lib/api";
import { clearExperienceSession } from "@/lib/experienceSession";
import Image from "next/image";
import styles from "./error.module.css";


export default function ErrorPage() {
  const router = useRouter();

  const lock = useRef(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");

  // Clear the active experience only on an explicit reset.
  const handleReset = async () => {
    if (lock.current) return;
    lock.current = true;
    setResetting(true);
    setError("");
    try {
      const current = await getCurrentExperience();
      if (current) await abortExperience(current.id);
      clearExperienceSession(sessionStorage);
      router.replace("/");
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.status === 401) router.replace("/register");
      else setError(cause instanceof Error ? cause.message : "体験をリセットできませんでした");
      lock.current = false;
      setResetting(false);
    }
  };

  return (
    <main className={styles.errorPage}>

      {/* ヘッダー */}
      <header className={styles.header}>
        <h1 className={styles.logo}>
          <Image
            src="/images/rogo.png"
            alt="ロゴ"
            width={100}
            height={79}
          />
        </h1>

        <span className={styles.headerLabel}>
          未来生物生成端末
        </span>
      </header>


      {/* エラー内容 */}
      <section className={styles.errorCard}>
        <div className={styles.errorIcon}>
          <span>!</span>
        </div>

        <h2 className={styles.errorTitle}>
          体験を続けられませんでした
        </h2>

        <p className={styles.errorMessage}>
          生成結果が確認できないため、自動で再送していません。
          <br />
          スタッフにお知らせ下さい。
        </p>

        <div className={styles.errorBadge}>
          生成エラー
        </div>
      </section>


      {/* スタッフ用リセット */}
      <div className={styles.resetArea}>
        <button
          type="button"
          className={styles.resetButton}
            onClick={() => void handleReset()}
            disabled={resetting}
        >
            {resetting ? "リセット中…" : "スタッフ用リセット"}
        </button>

        {error && <p role="alert">{error}</p>}
        <p className={styles.resetNote}>
          ※ 来場者による再生成はできません
        </p>
      </div>

    </main>
  );
}
