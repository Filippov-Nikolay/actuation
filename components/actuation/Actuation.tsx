"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Preload, View } from "@react-three/drei";
import * as THREE from "three";
import { playPress, playRelease, setSoundEnabled } from "../switch/sound";
import { AdShot, CatalogShot, Driver, MacroShot, MainShot } from "./Shots";
import { EXPAND_END, act, actFrame, actVersion, setPicked, subscribeAct, type CatalogKey } from "./store";
import s from "./actuation.module.css";

const useAct = () => {
    useSyncExternalStore(subscribeAct, actVersion, actVersion);
    return act;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (t: number) => t * t * (3 - 2 * t);

const CATALOG: { key: CatalogKey; title: string; text: string }[] = [
    { key: "stem", title: "Шток", text: "Фиолетовая деталь, которая ходит вместе с клавишей. Её боковая ножка держит контактную пластину отведённой, пока клавиша наверху." },
    { key: "housing", title: "Корпус", text: "Графитовая крышка и фиолетовое основание. Защёлки держат их вместе, направляющие ведут шток строго по оси." },
    { key: "spring", title: "Пружина", text: "Сжимается при нажатии и возвращает шток. В боковом свете витки читаются как ряд серебряных дуг." },
    { key: "contacts", title: "Контактная группа", text: "Две позолоченные пластины. Когда шток проходит точку срабатывания, подвижная пластина ложится на неподвижную и замыкает цепь." },
];

function FrameBridge() {
    const invalidate = useThree((st) => st.invalidate);
    useEffect(() => {
        // Two frames: a View measures its element during a frame, so a single frame after
        // a scroll would still draw at the previous rectangle.
        actFrame.request = () => invalidate(2);
        return () => {
            actFrame.request = () => {};
        };
    }, [invalidate]);
    return null;
}

/** Clears the canvas before the views draw, so nothing lingers outside them. */
function ClearEachFrame() {
    useFrame(({ gl }) => {
        gl.setScissorTest(false);
        gl.setClearColor(0x000000, 0);
        gl.clear(true, true, true);
    }, 0);
    return null;
}

export default function Actuation() {
    const state = useAct();
    const rootRef = useRef<HTMLDivElement>(null);
    const heroRef = useRef<HTMLElement>(null);
    const macroRef = useRef<HTMLDivElement>(null);
    const lineRef = useRef<SVGLineElement>(null);
    const keyRef = useRef<HTMLButtonElement>(null);
    const [expanded, setExpanded] = useState(false);
    const [scrolled, setScrolled] = useState(false);
    const [sound, setSound] = useState(false);
    const [presses, setPresses] = useState(0);

    const hold = useCallback((on: boolean) => {
        if (act.holding === on) return;
        if (on && act.hero > 0.05) return; // the press belongs to the first screen
        act.holding = on;
        keyRef.current?.toggleAttribute("data-down", on);
        if (on) {
            playPress();
            setPresses((n) => n + 1);
        } else playRelease();
        actFrame.request();
    }, []);

    // ---- Scroll: the macro window grows to fill the screen, then the camera backs out ----

    useEffect(() => {
        let raf = 0;
        const update = () => {
            raf = 0;
            const vh = window.innerHeight;
            act.portrait = vh > window.innerWidth * 1.05;
            const r = heroRef.current?.getBoundingClientRect();
            act.hero = r ? clamp01(-r.top / Math.max(1, r.height - vh)) : 0;
            if (act.hero > 0.05 && act.holding) hold(false);

            // Interpolate the window's box from its corner slot to the full viewport.
            const grow = ease(clamp01(act.hero / EXPAND_END));
            const m = macroRef.current;
            if (m) {
                const slot = act.portrait
                    ? { right: 0.05, bottom: 0.05, w: 0.46, h: 0.2 }
                    : { right: 0.045, bottom: 0.07, w: 0.24, h: 0.28 };
                const w = slot.w + (1 - slot.w) * grow;
                const h = slot.h + (1 - slot.h) * grow;
                const right = slot.right * (1 - grow);
                const bottom = slot.bottom * (1 - grow);
                m.style.width = `${w * 100}vw`;
                m.style.height = `${h * 100}svh`;
                m.style.right = `${right * 100}vw`;
                m.style.bottom = `${bottom * 100}svh`;
                m.style.setProperty("--frame", String(1 - grow));
            }
            setExpanded(act.hero >= EXPAND_END * 0.98);
            setScrolled(act.hero > 0.02);
            actFrame.request();
        };
        const schedule = () => {
            if (!raf) raf = requestAnimationFrame(update);
        };
        update();
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
        };
    }, [hold]);

    // ---- Callout line from the macro window to the contact on the housing ----------------

    useEffect(() => {
        let raf = 0;
        const tick = () => {
            const line = lineRef.current;
            const m = macroRef.current;
            if (line && m) {
                const box = m.getBoundingClientRect();
                line.setAttribute("x1", String(box.left));
                line.setAttribute("y1", String(box.top));
                line.setAttribute("x2", String(act.anchor.x));
                line.setAttribute("y2", String(act.anchor.y));
                line.style.opacity = act.anchor.ok ? String(1 - clamp01(act.hero / (EXPAND_END * 0.4))) : "0";
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);

    // ---- Keyboard -------------------------------------------------------------------------

    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.code !== "Space" || act.hero > 0.05) return;
            e.preventDefault();
            if (!e.repeat) hold(true);
        };
        const up = (e: KeyboardEvent) => {
            if (e.code === "Space") hold(false);
        };
        const blur = () => hold(false);
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("blur", blur);
        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
            window.removeEventListener("blur", blur);
        };
    }, [hold]);

    const pick = setPicked;

    const toggleSound = () => {
        setSoundEnabled(!sound);
        setSound(!sound);
    };

    const closed = state.closed;
    const picked = state.picked;

    return (
        <div ref={rootRef} className={s.page}>
            <Canvas
                className={s.canvas}
                eventSource={rootRef as React.RefObject<HTMLElement>}
                eventPrefix="client"
                frameloop="demand"
                shadows="percentage"
                dpr={[1, 1.5]}
                gl={{ alpha: true, antialias: true, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }}
            >
                <FrameBridge />
                <ClearEachFrame />
                <Driver />
                <View.Port />
                <Preload all />
            </Canvas>

            <button type="button" className={s.sound} onClick={toggleSound} aria-pressed={sound}>
                {sound ? "Звук вкл" : "Звук выкл"}
            </button>

            <main className={s.main}>
                {/* 1. One press, from outside and inside at once */}
                <section ref={heroRef} className={s.hero}>
                    <div className={s.sticky}>
                        <View className={s.fill} visible={!expanded} index={1}>
                            <Suspense fallback={null}>
                                <MainShot />
                            </Suspense>
                        </View>

                        <div className={`${s.heroText} ${scrolled ? s.fade : ""}`}>
                            <p className={s.eyebrow}>VIOLET 01 / MECHANICAL SWITCH</p>
                            <h1 className={s.title}>
                                Точка
                                <br />
                                срабатывания.
                            </h1>
                            <p className={s.lead}>Нажми пробел и посмотри, что происходит внутри.</p>
                            <button
                                ref={keyRef}
                                type="button"
                                className={s.spaceKey}
                                onPointerDown={(e) => {
                                    e.currentTarget.setPointerCapture(e.pointerId);
                                    hold(true);
                                }}
                                onPointerUp={() => hold(false)}
                                onPointerCancel={() => hold(false)}
                                onContextMenu={(e) => e.preventDefault()}
                                aria-label="Пробел: удерживай, чтобы нажать"
                            >
                                SPACE
                            </button>
                            {presses > 2 && <p className={s.rhythm}>{presses} нажатий</p>}
                        </div>

                        <svg className={s.callout} aria-hidden>
                            <line ref={lineRef} />
                        </svg>

                        {/* The macro window: lives in the corner, then grows to fill the screen. */}
                        <div ref={macroRef} className={s.macro}>
                            <p className={s.macroLabel}>Контакт · макро</p>
                            <View className={s.fill} index={2}>
                                <Suspense fallback={null}>
                                    <MacroShot />
                                </Suspense>
                            </View>
                            <p className={`${s.status} ${closed ? s.statusOn : ""}`}>
                                <span />
                                {closed ? "Контакт замкнут" : "Контакт разомкнут"}
                            </p>
                        </div>

                        <p className={`${s.scrollCue} ${scrolled ? s.fade : ""}`}>Прокрути, чтобы войти внутрь ↓</p>
                    </div>
                </section>

                {/* 2. Engineering catalog */}
                <section className={s.catalog}>
                    <View className={s.catalogView}>
                        <Suspense fallback={null}>
                            <CatalogShot />
                        </Suspense>
                    </View>
                    <ul className={s.rows} onPointerLeave={() => pick(null)}>
                        {CATALOG.map((row, i) => (
                            <li key={row.key}>
                                <button
                                    type="button"
                                    className={`${s.row} ${picked === row.key ? s.rowOn : ""}`}
                                    onPointerEnter={(e) => e.pointerType === "mouse" && pick(row.key)}
                                    onClick={() => pick(picked === row.key ? null : row.key)}
                                    aria-expanded={picked === row.key}
                                >
                                    <span className={s.rowIndex}>0{i + 1}</span>
                                    {row.title}
                                </button>
                                <p className={`${s.rowText} ${picked === row.key ? s.rowTextOn : ""}`}>{row.text}</p>
                            </li>
                        ))}
                    </ul>
                </section>

                {/* 3. The wide ad frame */}
                <section className={s.ad}>
                    <View className={s.fill}>
                        <Suspense fallback={null}>
                            <AdShot />
                        </Suspense>
                    </View>
                    <div className={s.adText}>
                        <p className={s.adTitle}>VIOLET 01</p>
                        <p className={s.adLine}>Вся механика одного нажатия.</p>
                    </div>
                </section>
            </main>
        </div>
    );
}
