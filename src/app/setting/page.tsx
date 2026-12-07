"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import styles from "./setting.module.css";
import type { CSSProperties } from "react";

import type { Parameters } from "@/lib/types";
import { environmentStyles, defaultValues, parameters } from "@/lib/constants";
import { getEnvironment } from "@/lib/params";
import { abortExperience, ApiRequestError, getCurrentExperience } from "@/lib/api";
import { clearExperienceSession, experienceDestination, getParameterDraft, saveParameterDraft } from "@/lib/experienceSession";


function SettingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const environment = getEnvironment(searchParams);

  // 選択した環境のデザイン情報
  const style = environmentStyles[environment];

  // 5つのパラメータを管理
  const [values, setValues] = useState<Parameters>(defaultValues);
  const [experienceId, setExperienceId] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);

  useEffect(() => {
    let live = true;
    void getCurrentExperience().then(current => {
      if (!live) return;
      if (!current || current.environment !== environment) {
        router.replace("/");
        return;
      }
      const destination = experienceDestination(sessionStorage, current);
      if (!destination.startsWith("/setting?")) {
        router.replace(destination);
        return;
      }
      setValues(getParameterDraft(sessionStorage, current.id) ?? defaultValues);
      setExperienceId(current.id);
    }).catch(cause => {
      if (!live) return;
      if (cause instanceof ApiRequestError && cause.status === 401) router.replace("/register");
      else setError(cause instanceof Error ? cause.message : "体験を確認できませんでした");
    });
    return () => { live = false; };
  }, [environment, router]);

  // 進化するボタン
  const handleEvolve = () => {
    if (!experienceId || lock.current) return;
    lock.current = true;
    setLeaving(true);
    const query = new URLSearchParams({
      environment: environment,
      temperature: String(values.temperature),
      space: String(values.space),
      brightness: String(values.brightness),
      food: String(values.food),
      predators: String(values.predators),
    });

    router.push(`/loading?${query.toString()}`);
  };

  // 戻るボタン
  const handleBack = async () => {
    if (lock.current) return;
    if (!experienceId) {
      router.replace("/");
      return;
    }
    lock.current = true;
    setLeaving(true);
    setError("");
    try {
      await abortExperience(experienceId);
      clearExperienceSession(sessionStorage);
      router.replace("/");
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.status === 401) router.replace("/register");
      else setError(cause instanceof Error ? cause.message : "体験を中断できませんでした");
      lock.current = false;
      setLeaving(false);
    }
  };


  return (
    <main
      className={styles.settingpage}
      style={
        {
          "--secondary": style.secondary,
          "--page-background": style.background,
        } as CSSProperties
      }
    >
      <section className={styles.settingcontent}>
        {/* 左側：進化前の生物カード */}
        <div className={styles.creaturecard}>
          <div className={styles.creatureheading}>
            <span>進化前生物</span>
            <strong>{style.creatureName}</strong>
          </div>

          <div className={styles.creatureimage}>
            <Image
              src={style.image}
              alt={style.creatureName}
              width={160}
              height={160}
              priority
              className={styles.animalimage}
            />
          </div>
        </div>

        {/* 右側：パラメータ設定 */}
        <div className={styles.settingcontrols}>
          <div className={styles.parameterlist}>
            {parameters.map(({ key, label, Icon }) => (
              <div className={styles.parameterrow} key={key}>
                <Icon
                  className={styles.parametericon}
                  size={17}
                  strokeWidth={2}
                  aria-hidden="true"
                />

                <label htmlFor={key}>{label}</label>

                <output htmlFor={key} className={styles.parametervalue}>
                  {values[key]}
                </output>

                <input
                  id={key}
                  className={styles.parameterslider}
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={values[key]}
                  aria-label={label}
                  disabled={!experienceId || leaving}
                  onChange={(event) => {
                    const updated = { ...values, [key]: Number(event.target.value) };
                    setValues(updated);
                    saveParameterDraft(sessionStorage, experienceId, updated);
                  }}
                />
              </div>
            ))}
          </div>

          {error && <p role="alert">{error}</p>}
          <div className={styles.settingbuttons}>
            <button
              type="button"
              className={styles.backbutton}
              onClick={() => void handleBack()}
              disabled={leaving}
            >
              戻る
            </button>

            <button
              type="button"
              className={styles.evolvebutton}
              onClick={handleEvolve}
              disabled={!experienceId || leaving}
            >
              進化させる
            </button>
          </div>
        </div>
      </section>

    </main>
  );
}

export default function SettingPage() {
  return (
    <Suspense fallback={<p>読み込み中...</p>}>
      <SettingContent />
    </Suspense>
  );
}
