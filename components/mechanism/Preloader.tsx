"use client";

import { useEffect, useState, type CSSProperties } from "react";
import s from "./preloader.module.css";

export default function Preloader({ completed, onComplete }: { completed: number; onComplete: () => void }) {
    const [settled, setSettled] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const progress = Math.min(100, Math.round((completed / 7) * 100));

    useEffect(() => {
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const timer = window.setTimeout(() => setSettled(true), 900);
        return () => {
            window.clearTimeout(timer);
            document.body.style.overflow = overflow;
        };
    }, []);

    useEffect(() => {
        if (progress < 100 || !settled) return;
        const reveal = window.setTimeout(() => setLeaving(true), 180);
        const finish = window.setTimeout(onComplete, 1000);
        return () => {
            window.clearTimeout(reveal);
            window.clearTimeout(finish);
        };
    }, [progress, settled, onComplete]);

    return (
        <div className={s.loader} data-leaving={leaving}>
            <div className={s.frame} aria-hidden="true" />
            <div className={s.top}><span>N°01 — Mechanism</span><span>An interactive exploration</span></div>
            <div className={s.center}>
                <div className={s.drawing} aria-hidden="true">
                    <span className={s.axis} />
                    <svg viewBox="0 0 180 180" fill="none">
                        <g className={s.stem}>
                            <path d="M70 31h14V17h12v14h14v12H96v14H84V43H70Z" />
                            <path d="m58 54 32-17 32 17v22L90 94 58 76Z" />
                            <path d="m58 54 32 18 32-18M90 72v22" />
                        </g>
                        <g className={s.spring}>
                            <path d="m76 94 28 7-28 7 28 7-28 7 28 7-28 7" />
                        </g>
                        <path className={s.base} d="m44 123 46-25 46 25v20l-46 25-46-25Zm0 0 46 25 46-25m-46 25v20" />
                        <path className={s.guides} d="M26 54h14m-7-7v14m107 62h14m-7-7v14M64 161v12m52-12v12" />
                    </svg>
                    <span className={s.figure}>FIG. 01 / MX</span>
                </div>
                <p className={s.eyebrow}>It all begins with contact</p>
                <p className={s.title}>A single press<span>.</span></p>
                <div className={s.progress} role="progressbar" aria-label="Preparing 3D scenes" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                    <div className={s.readout}><span>{progress === 100 ? "Mechanism ready" : "Assembling the mechanism"}</span><span className={s.number}>{String(progress).padStart(2, "0")}<small>%</small></span></div>
                    <div className={s.track}><span style={{ "--progress": `${progress}%` } as CSSProperties} /></div>
                    <div className={s.steps} aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <span key={i} data-ready={i < completed} />)}</div>
                </div>
                <span className={s.srOnly} role="status">{progress === 100 ? "Mechanism ready" : "Preparing the interactive model"}</span>
            </div>
            <div className={s.bottom}><span>Mechanical switch</span><span className={s.signal}><i />{progress === 100 ? "Contact established" : "Preparing scenes"}</span><span>Violet / Graphite</span></div>
        </div>
    );
}
