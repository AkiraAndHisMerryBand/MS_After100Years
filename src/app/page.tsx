"use client";

import { Mountain, CircleArrowRight, WavesHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiRequestError, createExperience, getCurrentExperience, getDevice } from "@/lib/api";
import { clearExperienceSession, experienceDestination, saveProgress } from "@/lib/experienceSession";
import type { Environment } from "@/lib/types";
import Image from "next/image";
import "./home.css";
export default function Home() {
  const router = useRouter();
  const lock = useRef(false);
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    async function check() {
      try {
        await getDevice();
        const current = await getCurrentExperience();
        if (!live) return;
        if (current) {
          router.replace(experienceDestination(sessionStorage, current));
        } else {
          clearExperienceSession(sessionStorage);
          setReady(true);
        }
      } catch (cause) {
        if (!live) return;
        if (cause instanceof ApiRequestError && cause.status === 401) {
          router.replace("/register");
          return;
        }
        setError(cause instanceof Error ? cause.message : "端末を確認できませんでした");
      }
    }
    void check();
    return () => { live = false; };
  }, [attempt, router]);

  async function choose(environment: Environment) {
    if (lock.current) return;
    lock.current = true;
    setStarting(true);
    setError("");
    try {
      const { experience, created } = await createExperience(environment);
      if (created) {
        clearExperienceSession(sessionStorage);
        saveProgress(sessionStorage, { experienceId: experience.id, stage: "setting" });
      }
      router.push(experienceDestination(sessionStorage, experience));
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.status === 401) {
        router.replace("/register");
        return;
      }
      if (cause instanceof ApiRequestError && cause.status === 409) {
        setReady(false);
        setAttempt(value => value + 1);
      } else {
        setError(cause instanceof Error ? cause.message : "体験を開始できませんでした");
      }
      lock.current = false;
      setStarting(false);
    }
  }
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

      {error && <p role="alert">{error}</p>}
      {!ready && !error && <p role="status">端末と体験を確認しています…</p>}
      {!ready && error && (
        <button type="button" onClick={() => { setError(""); setAttempt(value => value + 1); }}>再確認</button>
      )}
      {starting && <p role="status">体験を開始しています…</p>}
      {ready && <div className="environment-selection">
        <button type="button" disabled={starting} onClick={() => void choose("land")} className="environment-card land">
          <Mountain size={32} className="environment-icon"/>
          <p>地上</p>
          <span>land</span>
          <CircleArrowRight size={32} className="environment-icon"/>
        </button>

        <button type="button" disabled={starting} onClick={() => void choose("ocean")} className="environment-card ocean">
          <WavesHorizontal size={32} className="environment-icon"/>
          <p>海底</p>
          <span>ocean</span>
          <CircleArrowRight size={32} className="environment-icon"/>
        </button>

        <button type="button" disabled={starting} onClick={() => void choose("cave")} className="environment-card cave">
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
      </div>}

    </main>
  );
}
