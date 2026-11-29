"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { View } from "@react-three/drei";
import * as THREE from "three";
import { playPress, playRelease, playSnap, setSoundEnabled } from "../switch/sound";
import { ACTUATION, TRAVEL, UNITS_PER_MM } from "../switch/model";
import { AdShot, CatalogShot, Driver, HousingShot, MacroShot, MainShot, PressShot, SpringShot, Warmup } from "./Shots";
import { AD_ASSEMBLED, EXPAND_END, act, actFrame, actVersion, setPicked, subscribeAct, springPhase, travelFromScroll, type CatalogKey } from "./store";
import s from "./mechanism.module.css";
import Preloader from "./Preloader";

const useAct = () => {
    useSyncExternalStore(subscribeAct, actVersion, actVersion);
    return act;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** The canvas covers the whole viewport, so the pixel ratio is the main cost knob. */
const dpr: [number, number] = [1, 1.5];
const ease = (t: number) => t * t * (3 - 2 * t);

/** "нажатие / нажатия / нажатий" for a count. */
function pluralPresses(n: number) {
    const tens = n % 100;
    const ones = n % 10;
    if (tens >= 11 && tens <= 14) return "нажатий";
    if (ones === 1) return "нажатие";
    if (ones >= 2 && ones <= 4) return "нажатия";
    return "нажатий";
}

/** Hero scroll range over which the headline fades; Space works until it is gone. */
const HERO_TEXT_START = 0.07;
const HERO_TEXT_END = 0.2;

/** Which DOM overlays need per-frame updates; written by the scroll handler. */
const overlay = { callout: true, catalog: false, housing: false };

const CATALOG: { key: CatalogKey; title: string; text: string }[] = [
    { key: "stem", title: "Шток", text: "Фиолетовая деталь, которая ходит вместе с клавишей. Её боковая ножка держит контактную пластину отведённой, пока клавиша наверху." },
    { key: "housing", title: "Корпус", text: "Графитовая крышка и фиолетовое основание. Защёлки держат их вместе, направляющие ведут шток строго по оси." },
    { key: "spring", title: "Пружина", text: "Сжимается при нажатии и возвращает шток. В боковом свете витки читаются как ряд серебряных дуг." },
    { key: "contacts", title: "Контактная группа", text: "Две позолоченные пластины. Когда шток проходит точку срабатывания, подвижная пластина ложится на неподвижную и замыкает цепь." },
];

/** Full travel and actuation point in millimetres, as modelled (MX standard). */
const TRAVEL_MM = TRAVEL / UNITS_PER_MM;
const ACTUATION_MM = TRAVEL_MM * ACTUATION;

/** Captions of the press scene, one per stretch of stem travel. */
const PRESS_STAGES = [
    { tag: "Покой", text: "Пружина держит шток наверху. Прокручивай медленно." },
    { tag: "Ход", text: "Палец уже движется. Сигнала ещё нет." },
    { tag: "Срабатывание", text: "Вот здесь контакты замыкаются." },
    { tag: "Ход после срабатывания", text: "Клавиша ещё движется. Сигнал уже ушёл." },
    { tag: "Полный ход", text: "Срабатывание и дно — два разных момента." },
];
/**
 * Spring chart geometry (SVG units): force grows linearly with travel and does not start
 * at zero, as the spring is already slightly compressed in the housing.
 */
const CHART = { x0: 8, x1: 192, yRest: 78, yFull: 18, base: 100 };
const springPoint = (t: number): [number, number] => [
    CHART.x0 + (CHART.x1 - CHART.x0) * t,
    CHART.yRest + (CHART.yFull - CHART.yRest) * t,
];

const pressStage = (t: number) => (t <= 0 ? 0 : t < ACTUATION ? 1 : t < 0.64 ? 2 : t < 1 ? 3 : 4);

/** Scroll progress through a pinned section, 0..1. */
const sectionProgress = (el: HTMLElement | null, vh: number) => {
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return clamp01(-r.top / Math.max(1, r.height - vh));
};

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

export default function Mechanism() {
    const state = useAct();
    const [loading, setLoading] = useState(true);
    const [readyScenes, setReadyScenes] = useState<Set<number>>(() => new Set());
    const [sceneCallbacks] = useState(() => Array.from({ length: 7 }, (_, index) => () => {
        setReadyScenes((ready) => ready.has(index) ? ready : new Set([...ready, index]));
    }));
    const finishLoading = useCallback(() => setLoading(false), []);
    const rootRef = useRef<HTMLDivElement>(null);
    const heroRef = useRef<HTMLElement>(null);
    const macroRef = useRef<HTMLDivElement>(null);
    const mainViewRef = useRef<HTMLDivElement>(null);
    const lineRef = useRef<SVGLineElement>(null);
    const keyRef = useRef<HTMLButtonElement>(null);
    const adKeyRef = useRef<HTMLButtonElement>(null);
    const adRef = useRef<HTMLElement>(null);
    const gaugeRef = useRef<HTMLDivElement>(null);
    const readoutRef = useRef<HTMLSpanElement>(null);
    const catalogRef = useRef<HTMLElement>(null);
    const catalogViewRef = useRef<HTMLDivElement>(null);
    const markerRefs = useRef<Partial<Record<CatalogKey, HTMLButtonElement | null>>>({});
    const pressRef = useRef<HTMLElement>(null);
    const springRef = useRef<HTMLElement>(null);
    const housingRef = useRef<HTMLElement>(null);
    const indicatorRef = useRef<HTMLDivElement>(null);
    const pressReadoutRef = useRef<HTMLSpanElement>(null);
    const [stage, setStage] = useState(0);
    const springDotRef = useRef<HTMLSpanElement>(null);
    const springLineRef = useRef<SVGLineElement>(null);
    const springReadoutRef = useRef<HTMLSpanElement>(null);
    const [springInfo, setSpringInfo] = useState(false);
    const [housingInfo, setHousingInfo] = useState(false);
    const housingViewRef = useRef<HTMLDivElement>(null);
    const coverTagRef = useRef<HTMLSpanElement>(null);
    const baseTagRef = useRef<HTMLSpanElement>(null);
    const [captions, setCaptions] = useState({ spring: false, housing: false });
    const [expanded, setExpanded] = useState(false);
    const [scrolled, setScrolled] = useState(false);
    const heroTextRef = useRef<HTMLDivElement>(null);
    const [adActive, setAdActive] = useState(false);
    const [adStage, setAdStage] = useState(0);
    const [sound, setSound] = useState(false);
    const [presses, setPresses] = useState(0);

    const hold = useCallback((on: boolean) => {
        if (act.holding === on) return;
        // The press belongs to the first screen and to the final plate.
        if (on && act.hero > HERO_TEXT_END && !act.adActive) return;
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
            const wasAssembled = act.adActive;
            // The final plate takes the press only once its switch is assembled.
            act.adActive = !!ad && ad.top <= vh * 0.15 && ad.bottom >= vh * 0.85 && act.ad >= AD_ASSEMBLED;
            // The stem seats with the latch click.
            if (act.adActive && !wasAssembled && act.ad < AD_ASSEMBLED + 0.08) playSnap();
            // The studio backdrop behind the switch comes up with the spotlight.
            adRef.current?.style.setProperty("--light", String(ease(clamp01(act.ad / (AD_ASSEMBLED * 0.35)))));
            // Its type comes in step by step with the assembly: title, line, figures, key.
            setAdStage(act.ad <= 0 ? 0 : act.ad < 0.08 ? 1 : act.ad < 0.16 ? 2 : act.ad < AD_ASSEMBLED ? 3 : 4);
            const cat = catalogRef.current?.getBoundingClientRect();
            overlay.catalog = !!cat && cat.bottom > 0 && cat.top < vh;
            // The catalog walks through the parts on its own as it scrolls: one part per
            // quarter of the pinned stretch, the first one already as the section arrives.
            if (overlay.catalog) {
                const step = Math.min(CATALOG.length - 1, Math.floor(sectionProgress(catalogRef.current, vh) * CATALOG.length));
                setPicked(CATALOG[step].key);
            } else setPicked(null);
            overlay.callout = act.hero < EXPAND_END * 0.4;

            // Scenes borrowed from the other variants.
            const sc = act.scenes;
            sc.press = sectionProgress(pressRef.current, vh);
            const pr = pressRef.current?.getBoundingClientRect();
            act.pressVisible = !!pr && pr.bottom > 0 && pr.top < vh;
            sc.spring = sectionProgress(springRef.current, vh);
            sc.housing = sectionProgress(housingRef.current, vh);
            const travel = travelFromScroll(sc.press);
            if (indicatorRef.current) indicatorRef.current.style.transform = `translateY(${travel * 100}%)`;
            if (pressReadoutRef.current) pressReadoutRef.current.textContent = (travel * TRAVEL_MM).toFixed(1);
            setStage(pressStage(travel));
            // The spring chart: the dot rides the force line as the stem compresses it.
            const press = springPhase(sc.spring).press;
            const [x, y] = springPoint(press);
            // The SVG stretches to the column width, so the dot is HTML to stay round.
            if (springDotRef.current) {
                springDotRef.current.style.left = `${(x / 200) * 100}%`;
                springDotRef.current.style.top = `${y}%`;
            }
            springLineRef.current?.setAttribute("x2", String(x));
            springLineRef.current?.setAttribute("y2", String(y));
            if (springReadoutRef.current) springReadoutRef.current.textContent = (press * TRAVEL_MM).toFixed(1);
            setSpringInfo(sc.spring > 0.3);
            const hr = housingRef.current?.getBoundingClientRect();
            overlay.housing = !!hr && hr.bottom > 0 && hr.top < vh;
            setHousingInfo(sc.housing > 0.12);
            const springOn = sc.spring > 0.55;
            const housingOn = sc.housing > 0.35;
            setCaptions((c) => (c.spring === springOn && c.housing === housingOn ? c : { spring: springOn, housing: housingOn }));
            if (act.hero > HERO_TEXT_END && !act.adActive && act.holding) hold(false);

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
            // The headline gives way as the growing macro window reaches it, not on the
            // first pixel of scroll.
            const text = heroTextRef.current;
            if (text) {
                const fade = 1 - ease(clamp01((act.hero - HERO_TEXT_START) / (HERO_TEXT_END - HERO_TEXT_START)));
                text.style.opacity = String(fade);
                // Portrait pins the text to the top (no -50% centering), so lift from there.
                const lift = (1 - fade) * 24;
                text.style.transform = act.portrait ? `translateY(${-lift}px)` : `translateY(calc(-50% - ${lift}px))`;
                text.style.pointerEvents = fade > 0.5 ? "" : "none";
            }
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
                const view = mainViewRef.current?.getBoundingClientRect();
                if (view) {
                    line.setAttribute("x2", String(view.left + act.anchor.x * view.width));
                    line.setAttribute("y2", String(view.top + act.anchor.y * view.height));
                }
                line.style.opacity = act.anchor.ok ? String(1 - clamp01(act.hero / (EXPAND_END * 0.4))) : "0";
            } else if (line && line.style.opacity !== "0") line.style.opacity = "0";
            // Live travel readout under the SPACE key.
            if (act.travel !== shownTravel) {
                shownTravel = act.travel;
                gaugeRef.current?.style.setProperty("--travel", String(act.travel));
                if (readoutRef.current) readoutRef.current.textContent = (act.travel * TRAVEL_MM).toFixed(1);
            }
            // Tags riding on the two housing halves as they part.
            if (overlay.housing) {
                const box = housingViewRef.current?.getBoundingClientRect();
                const parted = act.scenes.housing > 0.12;
                const tags: [HTMLSpanElement | null, { x: number; y: number; ok: boolean }][] = [
                    [coverTagRef.current, act.housingTags.cover],
                    [baseTagRef.current, act.housingTags.base],
                ];
                for (const [el, tag] of tags) {
                    if (!el || !box) continue;
                    el.style.transform = `translate(${box.left + tag.x * box.width}px, ${box.top + tag.y * box.height}px)`;
                    el.style.opacity = parted && tag.ok ? "1" : "0";
                }
            } else {
                if (coverTagRef.current) coverTagRef.current.style.opacity = "0";
                if (baseTagRef.current) baseTagRef.current.style.opacity = "0";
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
            if (e.code !== "Space" || (act.hero > HERO_TEXT_END && !act.adActive)) return;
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

    // A click jumps the scroll to that part's stretch instead of overriding the scroll.
    const pick = (key: CatalogKey) => {
        const el = catalogRef.current;
        if (!el) return;
        const i = CATALOG.findIndex((row) => row.key === key);
        const range = Math.max(1, el.offsetHeight - window.innerHeight);
        const top = el.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top + ((i + 0.5) / CATALOG.length) * range, behavior: "smooth" });
    };

    const toggleSound = () => {
        setSoundEnabled(!sound);
        setSound(!sound);
    };

    const closed = state.closed;
    const caption = PRESS_STAGES[stage];
    const picked = state.picked;

    return (
        <div ref={rootRef} className={s.page}>
            {loading && <Preloader completed={readyScenes.size} onComplete={finishLoading} />}
            <div inert={loading}>
            <Canvas
                className={s.canvas}
                eventSource={rootRef as React.RefObject<HTMLElement>}
                eventPrefix="client"
                frameloop="demand"
                shadows="percentage"
                dpr={dpr}
                gl={{ alpha: true, antialias: true, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }}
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
                        <div ref={mainViewRef} className={s.fill} aria-hidden />
                        <View className={s.fill} visible={!expanded} index={1}>
                            <Suspense fallback={null}>
                                <MainShot />
                                <Warmup onReady={sceneCallbacks[0]} />
                            </Suspense>
                        </View>

                        <div ref={heroTextRef} className={s.heroText}>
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
                            {/* Always in the layout (the centred text would jump otherwise); it fades in from the third press. */}
                            <p className={`${s.rhythm} ${presses > 2 ? s.rhythmOn : ""}`} aria-hidden={presses <= 2}>
                                {presses} {pluralPresses(presses)}
                            </p>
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
                                    <Warmup onReady={sceneCallbacks[1]} />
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

                {/* 2. One press frozen by the scroll (from "До первой буквы") */}
                <section ref={pressRef} className={s.press}>
                    <div className={s.sticky}>
                        <View className={s.fill}>
                            <Suspense fallback={null}>
                                <PressShot />
                                <Warmup onReady={sceneCallbacks[2]} />
                            </Suspense>
                        </View>
                        <div className={s.pressText}>
                            <p className={s.sectionLabel}>02 — Ход</p>
                            <p className={s.pressTag}>{caption.tag}</p>
                            <p key={stage} className={s.pressCaption}>
                                {caption.text}
                            </p>
                            <p className={`${s.signal} ${stage >= 2 ? s.signalOn : ""}`}>
                                <span />
                                {stage >= 2 ? "Сигнал отправлен" : "Сигнала нет"}
                            </p>
                        </div>
                        {/* Vertical travel scale: rest at the top, bottom-out at the bottom. */}
                        <div className={s.scale} aria-hidden>
                            <p className={s.scaleReadout}>
                                <span ref={pressReadoutRef}>0.0</span> мм
                            </p>
                            <div className={s.scaleTrack}>
                                <div ref={indicatorRef} className={s.scaleIndicator}>
                                    <span />
                                </div>
                            </div>
                            <span className={s.scaleMark} style={{ top: "0%" }}>
                                Покой · 0
                            </span>
                            <span className={`${s.scaleMark} ${s.scaleMarkOn}`} style={{ top: `${ACTUATION * 100}%` }}>
                                Срабатывание · {ACTUATION_MM.toFixed(1)}
                            </span>
                            <span className={s.scaleMark} style={{ top: "100%" }}>
                                Полный ход · {TRAVEL_MM.toFixed(1)}
                            </span>
                        </div>
                    </div>
                </section>

                {/* 3. Spring macro (from VIOLET / 01) */}
                <section ref={springRef} className={s.pinned}>
                    <div className={s.sticky}>
                        <View className={s.fill}>
                            <Suspense fallback={null}>
                                <SpringShot />
                                <Warmup onReady={sceneCallbacks[3]} />
                            </Suspense>
                        </View>
                        <p className={`${s.sectionLabel} ${s.sceneLabel}`}>03 — Пружина</p>
                        {/* Beside the spring: what it does, its force line and the figures. */}
                        <div className={`${s.springPanel} ${springInfo ? s.on : ""}`}>
                            <p className={s.springLead}>Стальная пружина возвращает шток после каждого нажатия. Чем глубже ход, тем сильнее она отвечает.</p>
                            <figure className={s.chart}>
                                <figcaption className={s.chartHead}>
                                    <span>Усилие</span>
                                    <span>
                                        Сжатие <span ref={springReadoutRef}>0.0</span> мм
                                    </span>
                                </figcaption>
                                <div className={s.chartPlot}>
                                <svg viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden>
                                    <line className={s.chartAxis} x1={CHART.x0} y1={CHART.base} x2={CHART.x1} y2={CHART.base} />
                                    <line className={s.chartAxis} x1={CHART.x0} y1={CHART.base} x2={CHART.x0} y2={4} />
                                    {/* Actuation point, half way. */}
                                    <line
                                        className={s.chartMark}
                                        x1={springPoint(ACTUATION)[0]}
                                        y1={CHART.base}
                                        x2={springPoint(ACTUATION)[0]}
                                        y2={4}
                                    />
                                    <line className={s.chartTrack} x1={CHART.x0} y1={CHART.yRest} x2={CHART.x1} y2={CHART.yFull} />
                                    <line ref={springLineRef} className={s.chartFill} x1={CHART.x0} y1={CHART.yRest} x2={CHART.x0} y2={CHART.yRest} />
                                </svg>
                                <span ref={springDotRef} className={s.chartDot} style={{ left: `${(CHART.x0 / 200) * 100}%`, top: `${CHART.yRest}%` }} />
                                </div>
                                <div className={s.chartFoot}>
                                    <span>0</span>
                                    <span style={{ left: `${ACTUATION * 100}%` }}>срабатывание</span>
                                    <span>{TRAVEL_MM.toFixed(1)} мм</span>
                                </div>
                            </figure>
                            <dl className={s.springSpecs}>
                                <div>
                                    <dt>Высота в корпусе</dt>
                                    <dd>{state.springMm ? `${state.springMm.toFixed(1)} мм` : "—"}</dd>
                                </div>
                                <div>
                                    <dt>Сжатие на ходе</dt>
                                    <dd>{TRAVEL_MM.toFixed(1)} мм</dd>
                                </div>
                                <div>
                                    <dt>Материал</dt>
                                    <dd>Сталь</dd>
                                </div>
                            </dl>
                        </div>
                        <p className={`${s.caption} ${captions.spring ? s.on : ""}`}>Отпусти. Она вернёт.</p>
                    </div>
                </section>

                {/* 4. Engineering catalog: pinned, it steps through the parts on scroll */}
                <section ref={catalogRef} className={`${s.catalog} ${s.onPaper}`}>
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
                                onClick={() => pick(row.key)}
                            >
                                0{i + 1}
                            </button>
                        ))}
                    </div>
                    <div className={`${s.sticky} ${s.catalogStage}`}>
                        <p className={s.sectionLabel}>04 — Устройство</p>
                        <div ref={catalogViewRef} className={s.catalogView}>
                            <View className={s.fill}>
                                <Suspense fallback={null}>
                                    <CatalogShot />
                                    <Warmup onReady={sceneCallbacks[4]} />
                                </Suspense>
                            </View>
                        </div>
                        <div className={s.rowsWrap}>
                            <ul className={s.rows}>
                                {CATALOG.map((row, i) => (
                                    <li key={row.key}>
                                        <button
                                            type="button"
                                            className={`${s.row} ${picked === row.key ? s.rowOn : ""}`}
                                            onClick={() => pick(row.key)}
                                            aria-current={picked === row.key}
                                        >
                                            <span className={s.rowIndex}>0{i + 1}</span>
                                            {row.title}
                                        </button>
                                        <p className={`${s.rowText} ${picked === row.key ? s.rowTextOn : ""}`}>{row.text}</p>
                                    </li>
                                ))}
                            </ul>
                            {/* Which part of four is on. */}
                            <p className={s.catalogCount}>
                                <span>{String(Math.max(0, CATALOG.findIndex((row) => row.key === picked)) + 1).padStart(2, "0")}</span> /{" "}
                                {String(CATALOG.length).padStart(2, "0")}
                            </p>
                        </div>
                    </div>
                </section>

                {/* 5. Housing from straight above (from VIOLET / 01) */}
                <section ref={housingRef} className={`${s.pinned} ${s.onPaper}`}>
                    <div className={s.sticky}>
                        <div ref={housingViewRef} className={s.fill}>
                            <View className={s.fill}>
                                <Suspense fallback={null}>
                                    <HousingShot />
                                    <Warmup onReady={sceneCallbacks[5]} />
                                </Suspense>
                            </View>
                        </div>
                        <p className={`${s.sectionLabel} ${s.sceneLabel}`}>05 — Корпус</p>
                        {/* What the two halves do, with figures measured from the model. */}
                        <div className={`${s.housingPanel} ${housingInfo ? s.on : ""}`}>
                            <p className={s.housingLead}>Крышка и основание сходятся на защёлках и держат всё внутри: шток, пружину и контакты.</p>
                            <dl className={s.housingSpecs}>
                                <div>
                                    <dt>Габарит</dt>
                                    <dd>{state.housingMm.w ? `${state.housingMm.w.toFixed(1)} × ${state.housingMm.d.toFixed(1)} мм` : "—"}</dd>
                                </div>
                                <div>
                                    <dt>Высота</dt>
                                    <dd>{state.housingMm.h ? `${state.housingMm.h.toFixed(1)} мм` : "—"}</dd>
                                </div>
                                <div>
                                    <dt>Материал</dt>
                                    <dd>Нейлон · ПК</dd>
                                </div>
                            </dl>
                        </div>
                        <p className={`${s.caption} ${captions.housing ? s.on : ""}`}>Всё на своём месте.</p>
                    </div>
                </section>

                {/* Tags on the housing halves: a fixed layer positioned from the 3D projection. */}
                <div className={s.partTags} aria-hidden>
                    <span ref={coverTagRef} className={s.partTag}>
                        Крышка
                    </span>
                    <span ref={baseTagRef} className={s.partTag}>
                        Основание
                    </span>
                </div>

                {/* 6. Final plate: a turntable on scroll, and one last press */}
                <section ref={adRef} className={s.ad}>
                    <div className={s.sticky}>
                        <View className={s.fill}>
                            <Suspense fallback={null}>
                                <AdShot />
                                <Warmup onReady={sceneCallbacks[6]} />
                            </Suspense>
                        </View>
                        <div className={s.adText} data-stage={adStage}>
                            <p className={s.sectionLabel}>06 — Целиком</p>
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
                        <p className={`${s.adCue} ${adStage >= 4 ? s.on : ""}`} aria-hidden>
                            Прокрути — вид 360°
                        </p>
                    </div>
                </section>
            </main>
            </div>
        </div>
    );
}
