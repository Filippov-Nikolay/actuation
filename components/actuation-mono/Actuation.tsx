"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { View } from "@react-three/drei";
import * as THREE from "three";
import { playPress, playRelease, setSoundEnabled } from "../switch/sound";
import { ACTUATION, TRAVEL, UNITS_PER_MM } from "../switch/model";
import { AdShot, CatalogShot, Driver, MacroShot, MainShot, Warmup } from "./Shots";
import { EXPAND_END, act, actFrame, actVersion, setPicked, subscribeAct, type CatalogKey } from "./store";
import s from "./actuation.module.css";

const useAct = () => {
    useSyncExternalStore(subscribeAct, actVersion, actVersion);
    return act;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** The canvas covers the whole viewport, so the pixel ratio is the main cost knob. */
const dpr: [number, number] = [1, 1.5];
const ease = (t: number) => t * t * (3 - 2 * t);

/** Which DOM overlays need per-frame updates; written by the scroll handler. */
const overlay = { callout: true, catalog: false };

const CATALOG: { key: CatalogKey; title: string; text: string }[] = [
    { key: "stem", title: "Шток", text: "Фиолетовая деталь, которая ходит вместе с клавишей. Её боковая ножка держит контактную пластину отведённой, пока клавиша наверху." },
    { key: "housing", title: "Корпус", text: "Графитовая крышка и фиолетовое основание. Защёлки держат их вместе, направляющие ведут шток строго по оси." },
    { key: "spring", title: "Пружина", text: "Сжимается при нажатии и возвращает шток. В боковом свете витки читаются как ряд серебряных дуг." },
    { key: "contacts", title: "Контактная группа", text: "Две позолоченные пластины. Когда шток проходит точку срабатывания, подвижная пластина ложится на неподвижную и замыкает цепь." },
];

/** Full travel and actuation point in millimetres, as modelled (MX standard). */
const TRAVEL_MM = TRAVEL / UNITS_PER_MM;
const ACTUATION_MM = TRAVEL_MM * ACTUATION;

/** Figures that come straight from the model, not from a spec sheet. */
const FIGURES = [
    { value: TRAVEL_MM.toFixed(1), unit: "мм", label: "Полный ход штока" },
    { value: ACTUATION_MM.toFixed(1), unit: "мм", label: "Точка срабатывания" },
    { value: "5", unit: "", label: "Деталей в корпусе" },
    { value: "≈0,2", unit: "мм", label: "Зазор между контактами в покое" },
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
    const adKeyRef = useRef<HTMLButtonElement>(null);
    const adRef = useRef<HTMLElement>(null);
    const gaugeRef = useRef<HTMLDivElement>(null);
    const readoutRef = useRef<HTMLSpanElement>(null);
    const catalogRef = useRef<HTMLElement>(null);
    const catalogViewRef = useRef<HTMLDivElement>(null);
    const markerRefs = useRef<Partial<Record<CatalogKey, HTMLButtonElement | null>>>({});
    const [expanded, setExpanded] = useState(false);
    const [scrolled, setScrolled] = useState(false);
    const [adActive, setAdActive] = useState(false);
    const [sound, setSound] = useState(false);
    const [presses, setPresses] = useState(0);

    const hold = useCallback((on: boolean) => {
        if (act.holding === on) return;
        // The press belongs to the first screen and to the final plate.
        if (on && act.hero > 0.05 && !act.adActive) return;
        act.holding = on;
        keyRef.current?.toggleAttribute("data-down", on);
        adKeyRef.current?.toggleAttribute("data-down", on);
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
            const ad = adRef.current?.getBoundingClientRect();
            act.ad = ad ? clamp01(-ad.top / Math.max(1, ad.height - vh)) : 0;
            act.adActive = !!ad && ad.top <= vh * 0.15 && ad.bottom >= vh * 0.85;
            const cat = catalogRef.current?.getBoundingClientRect();
            overlay.catalog = !!cat && cat.bottom > 0 && cat.top < vh;
            overlay.callout = act.hero < EXPAND_END * 0.4;
            if (act.hero > 0.05 && !act.adActive && act.holding) hold(false);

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
            setAdActive(act.adActive);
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
        let shownTravel = -1;
        let markersShown = true;
        const tick = () => {
            raf = requestAnimationFrame(tick);
            const line = lineRef.current;
            const m = macroRef.current;
            if (line && m && overlay.callout) {
                const box = m.getBoundingClientRect();
                line.setAttribute("x1", String(box.left));
                line.setAttribute("y1", String(box.top));
                line.setAttribute("x2", String(act.anchor.x));
                line.setAttribute("y2", String(act.anchor.y));
                line.style.opacity = act.anchor.ok ? String(1 - clamp01(act.hero / (EXPAND_END * 0.4))) : "0";
            } else if (line && line.style.opacity !== "0") line.style.opacity = "0";
            // Live travel readout under the SPACE key.
            if (act.travel !== shownTravel) {
                shownTravel = act.travel;
                gaugeRef.current?.style.setProperty("--travel", String(act.travel));
                if (readoutRef.current) readoutRef.current.textContent = (act.travel * TRAVEL_MM).toFixed(1);
            }
            // Numbered callouts on the catalog parts, only while the catalog is on screen.
            if (!overlay.catalog && !markersShown) return;
            markersShown = overlay.catalog;
            const view = overlay.catalog ? catalogViewRef.current?.getBoundingClientRect() : undefined;
            for (const [key, el] of Object.entries(markerRefs.current) as [CatalogKey, HTMLButtonElement | null][]) {
                if (!el) continue;
                const m = act.markers[key];
                if (view) el.style.transform = `translate(${view.left + m.x * view.width}px, ${view.top + m.y * view.height}px)`;
                el.style.opacity = overlay.catalog && m.ok ? "1" : "0";
            }
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);

    // ---- Keyboard -------------------------------------------------------------------------

    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.code !== "Space" || (act.hero > 0.05 && !act.adActive)) return;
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
                dpr={dpr}
                gl={{ alpha: true, antialias: true, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }}
                onCreated={({ gl }) => {
                    // Shadows are redrawn only when a shot asks for it (see AdShot).
                    gl.shadowMap.autoUpdate = false;
                }}
            >
                <FrameBridge />
                <ClearEachFrame />
                <Driver />
                <View.Port />
            </Canvas>

            {/* Hairline frame around the viewport, with small corner marks, like a catalog plate. */}
            <div className={s.frame} aria-hidden>
                <span className={s.mark}>N°01</span>
                <span className={s.mark}>Mechanical switch</span>
                <span className={s.mark}>Violet / Graphite</span>
            </div>
            <button type="button" className={s.sound} onClick={toggleSound} aria-pressed={sound}>
                {sound ? "Звук — вкл" : "Звук — выкл"}
            </button>

            <main className={s.main}>
                {/* 1. One press, from outside and inside at once */}
                <section ref={heroRef} className={s.hero}>
                    <div className={s.sticky}>
                        <View className={s.fill} visible={!expanded} index={1}>
                            <Suspense fallback={null}>
                                <MainShot />
                                <Warmup />
                            </Suspense>
                        </View>

                        <div className={`${s.heroText} ${scrolled ? s.fade : ""}`}>
                            <p className={s.eyebrow}>01 — Нажатие</p>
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
                            {/* Live stem travel, with the actuation point marked on the scale. */}
                            <div ref={gaugeRef} className={s.gauge} aria-hidden>
                                <div className={s.gaugeHead}>
                                    <span>Ход</span>
                                    <span>
                                        <span ref={readoutRef}>0.0</span> / {TRAVEL_MM.toFixed(1)} мм
                                    </span>
                                </div>
                                <div className={s.gaugeTrack}>
                                    <span className={s.gaugeFill} />
                                    <span className={s.gaugeTick} style={{ left: `${ACTUATION * 100}%` }} />
                                </div>
                                <div className={s.gaugeFoot}>
                                    <span>0</span>
                                    <span style={{ left: `${ACTUATION * 100}%` }}>срабатывание</span>
                                    <span>{TRAVEL_MM.toFixed(0)}</span>
                                </div>
                            </div>
                            {presses > 2 && <p className={s.rhythm}>{presses} нажатий</p>}
                        </div>

                        <svg className={s.callout} aria-hidden>
                            <line ref={lineRef} />
                        </svg>

                        {/* The macro window: lives in the corner, then grows to fill the screen. */}
                        <div ref={macroRef} className={s.macro}>
                            <p className={s.macroLabel}>Контакт · макро</p>
                            {/* Viewfinder corners instead of a full outline. */}
                            <span className={s.corner} />
                            <span className={s.corner} />
                            <span className={s.corner} />
                            <span className={s.corner} />
                            <View className={s.fill} index={2}>
                                <Suspense fallback={null}>
                                    <MacroShot />
                                    <Warmup />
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

                {/* Figures taken from the model itself */}
                <section className={s.figures}>
                    <p className={s.sectionLabel}>02 — В цифрах</p>
                    <dl className={s.figureGrid}>
                        {FIGURES.map((f) => (
                            <div key={f.label} className={s.figure}>
                                <dt>{f.label}</dt>
                                <dd>
                                    {f.value}
                                    {f.unit && <small>{f.unit}</small>}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </section>

                {/* 3. Engineering catalog */}
                <section ref={catalogRef} className={s.catalog}>
                    <p className={s.sectionLabel}>03 — Устройство</p>
                    {/* Numbered callouts riding on the parts, like a technical drawing. */}
                    <div className={s.markers} aria-hidden>
                        {CATALOG.map((row, i) => (
                            <button
                                key={row.key}
                                type="button"
                                tabIndex={-1}
                                ref={(el) => {
                                    markerRefs.current[row.key] = el;
                                }}
                                className={`${s.marker} ${picked === row.key ? s.markerOn : ""}`}
                                onPointerEnter={(e) => e.pointerType === "mouse" && pick(row.key)}
                                onClick={() => pick(picked === row.key ? null : row.key)}
                            >
                                0{i + 1}
                            </button>
                        ))}
                    </div>
                    <div ref={catalogViewRef} className={s.catalogView}>
                        <View className={s.fill}>
                            <Suspense fallback={null}>
                                <CatalogShot />
                                <Warmup />
                            </Suspense>
                        </View>
                    </div>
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

                {/* 4. Final plate: a turntable on scroll, and one last press */}
                <section ref={adRef} className={s.ad}>
                    <div className={s.sticky}>
                        <View className={s.fill}>
                            <Suspense fallback={null}>
                                <AdShot />
                                <Warmup />
                            </Suspense>
                        </View>
                        <div className={s.adText}>
                            <p className={s.sectionLabel}>04 — Целиком</p>
                            <p className={s.adTitle}>N°01</p>
                            <p className={s.adLine}>Вся механика одного нажатия.</p>
                            <dl className={s.adSpecs}>
                                <div>
                                    <dt>Ход</dt>
                                    <dd>{TRAVEL_MM.toFixed(1)} мм</dd>
                                </div>
                                <div>
                                    <dt>Срабатывание</dt>
                                    <dd>{ACTUATION_MM.toFixed(1)} мм</dd>
                                </div>
                                <div>
                                    <dt>Контакты</dt>
                                    <dd>Позолота</dd>
                                </div>
                            </dl>
                            <div className={`${s.adPress} ${adActive ? s.adPressOn : ""}`}>
                                <button
                                    ref={adKeyRef}
                                    type="button"
                                    className={s.adKey}
                                    onPointerDown={(e) => {
                                        e.currentTarget.setPointerCapture(e.pointerId);
                                        hold(true);
                                    }}
                                    onPointerUp={() => hold(false)}
                                    onPointerCancel={() => hold(false)}
                                    onContextMenu={(e) => e.preventDefault()}
                                    aria-label="Пробел: нажать ещё раз"
                                >
                                    SPACE
                                </button>
                                <p className={`${s.adStatus} ${closed ? s.statusOn : ""}`}>
                                    <span />
                                    {closed ? "Контакт замкнут" : "Нажми ещё раз"}
                                </p>
                            </div>
                        </div>
                        <p className={s.adCue} aria-hidden>
                            Прокрути — вид 360°
                        </p>
                    </div>
                </section>
            </main>
        </div>
    );
}
