
"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Image from "next/image";
import styles from "./loading.module.css";

import { environmentStyles } from "@/lib/constants";
import { getEnvironment } from "@/lib/params";
import { getGenerationJob } from "@/lib/api";


function LoadingContent(){
  const searchParams = useSearchParams();
  const router = useRouter();

  const queryString = searchParams.toString();

  const environment = getEnvironment(searchParams);

  // SETTING画面から渡されたIDを取得
  const experienceId = searchParams.get("experience_id");
  const jobId = searchParams.get("job_id");

  // 環境ごとの表示情報を取得
  const data = environmentStyles[environment];

  useEffect(() => {
    // 画面を離れたかどうかを管理
    let cancelled = false;

    // 次回のPollingを管理
    let timer: ReturnType<typeof setTimeout> | undefined;

    // エラー画面へ遷移する
    const moveToError = () => {
      const query = new URLSearchParams(queryString);
      router.replace(`/error?${query.toString()}`);
    };

    // 必要なIDが存在するか確認
    if (!experienceId || !jobId) {
      console.error("体験IDまたはジョブIDが取得できませんでした");
      moveToError();
      return;
    }

    // 生成状況を確認する
    const pollGenerationJob = async () => {
      if (cancelled) return;

      try {
        // 生成状況取得APIを実行
        const job = await getGenerationJob(jobId);

        // 通信中に画面を離れた場合は処理を終了
        if (cancelled) return;

        console.log("現在の生成状況:", job.status);

        // 画像が利用可能になった場合
        if (job.creature_id && job.image_asset_id) {
          const query = new URLSearchParams(queryString);

          query.set("creature_id", job.creature_id);
          query.set("image_asset_id", job.image_asset_id);

          // RESULT画面へ遷移
          router.replace(`/result?${query.toString()}`);
          return;
        }

        // 生成に失敗した場合
        if (job.status === "FAILED") {
          throw new Error("生物の生成に失敗しました");
        }

        // 5秒後に再度生成状況を確認
        timer = setTimeout(pollGenerationJob, 5000);

      } catch (error) {
        if (cancelled) return;

        console.error("生成状況取得エラー:", error);
        moveToError();
      }
    };

    // 最初の生成状況確認を実行
    void pollGenerationJob();

    // 画面を離れた場合にPollingを停止
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };

  }, [experienceId, jobId, queryString, router]);


  return (
    <main
      className={styles.loadingPage}
      style={{ background: data.background }}
    >
      <div className={styles.loadingCircle}>
        <div className={`${styles.circle} ${styles.circleOuter}`}></div>
        <div className={`${styles.circle} ${styles.circleMiddle}`}></div>
        <div className={`${styles.circle} ${styles.circleInner}`}></div>

        <div className={`${styles.dot} ${styles.dotPurple}`}></div>
        <div className={`${styles.dot} ${styles.dotBlue}`}></div>
        <div className={`${styles.dot} ${styles.dotGreen}`}></div>

        <Image
          className={styles.loadingAnimal}
          src={data.loadingImage}
          alt="進化する生き物のシルエット"
          width={data.loadingWidth}
          height={data.loadingHeight}
        />
      </div>

      <div className={styles.loadingText}>
        <h2>未来の姿へ進化しています...</h2>
        <p>設定した環境に適応した姿を生成しています</p>
      </div>
    </main>
  );
}

// loadingページ本体
export default function LoadingPage() {
  return (
    <Suspense fallback={<p>読み込み中...</p>}>
      <LoadingContent />
    </Suspense>
  );
}
