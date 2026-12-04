"use client";

import { Mountain, CircleArrowRight, WavesHorizontal } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { createExperience } from "@/lib/api";
import type { Environment } from "@/lib/types";
import "./home.css";

export default function Home() {
  const router = useRouter();
  const isSubmitting = useRef(false);

  // 環境を選択して体験を開始する
  const handleEnvironmentSelect = async (
    environment: Environment
  ) => {
    // APIの重複実行を防止
    if (isSubmitting.current) return;

    isSubmitting.current = true;

    try {
      // 環境情報を送信して体験IDを取得
      const experience = await createExperience(environment);

      // 環境と体験IDをSETTING画面へ渡す
      router.push(
        `/setting?environment=${environment}&experience_id=${encodeURIComponent(experience.id)}`
      );
    } catch (error) {
      console.error("体験開始エラー:", error);
      isSubmitting.current = false;
      router.push("/error");
    }
  };

  return (
    <main className="top-page">

      <div className="rogo">
        <Image
          src="/images/rogo.png"
          alt="ロゴ"
          width={150}
          height={118}
        />
      </div>

      <div className="top-title">
        <h1>未来の生態系を、<br />つくろう。</h1>
      </div>

      <div className="environment-selection">
        <button
          type="button"
          className="environment-card land"
          onClick={() => handleEnvironmentSelect("land")}
        >
          <Mountain size={32} className="environment-icon"/>
          <p>地上</p>
          <span>land</span>
          <CircleArrowRight size={32} className="environment-icon"/>
        </button>

        <button
          type="button"
          className="environment-card ocean"
          onClick={() => handleEnvironmentSelect("ocean")}
        >
          <WavesHorizontal size={32} className="environment-icon"/>
          <p>海底</p>
          <span>ocean</span>
          <CircleArrowRight size={32} className="environment-icon"/>
        </button>

        <button
          type="button"
          className="environment-card cave"
          onClick={() => handleEnvironmentSelect("cave")}
        >
          <Image
            src="/images/cave.svg"
            alt="洞窟"
            width={38}
            height={38}
          />
          <p>洞窟</p>
          <span>cave</span>
          <CircleArrowRight size={32} className="environment-icon"/>
        </button>
      </div>

    </main>
  );
}