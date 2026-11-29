"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Preload, View } from "@react-three/drei";
import * as THREE from "three";
import { setSoundEnabled } from "../switch/sound";
import { ContactShot, DROP_MS, HeroShot, HousingShot, PosterShot, SpringShot } from "./Shots";
import { emit, lightAngles, resetTake, subscribeViolet, violet, violetFrame, violetVersion } from "./state";
import s from "./violet.module.css";

/** Re-renders on every discrete state change (poster opened, light captured, ...). */
const useVioletState = () => {
    useSyncExternalStore(subscribeViolet, violetVersion, violetVersion);
    return violet;
};

const SECTIONS = [
    { id: "hero", label: "Кадр 01 · Студия" },
    { id: "spring", label: "Кадр 02 · Пружина" },
    { id: "contact", label: "Кадр 03 · Контакт" },
    { id: "housing", label: "Кадр 04 · Корпус" },
    { id: "sheet", label: "Контактный лист" },
] as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function FrameBridge() {
    const invalidate = useThree((st) => st.invalidate);
    const gl = useThree((st) => st.gl);
    useEffect(() => {
        // Two frames: a View measures its element during a frame, so the first frame after
        // a scroll would still draw with the previous rectangle.
        violetFrame.request = () => invalidate(2);
        violetFrame.canvas = gl.domElement;
        return () => {
            violetFrame.request = () => {};
            violetFrame.canvas = null;
        };
    }, [invalidate, gl]);
    return null;
}

/**
 * Clears the whole canvas at the start of every frame. Views only draw inside their own
 * rectangles, and with preserveDrawingBuffer (needed to save the poster) the browser no
 * longer clears between frames, so stale shots would linger outside the active views.
 * Priority 0 runs before the views (which render at priority >= 1).
 */
function ClearEachFrame() {
    useFrame(({ gl }) => {
        gl.setScissorTest(false);
        gl.setClearColor(0x000000, 0);
        gl.clear(true, true, true);
    }, 0);
    return null;
}

/** Composes the rendered poster with its typography and downloads it as a PNG. */
async function savePoster(light: { x: number; y: number }) {
    violetFrame.request();
    // Two frames: one to render the poster with the overlay hidden, one to be safe.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const source = violetFrame.canvas;
    if (!source) return;
    const out = document.createElement("canvas");
    out.width = source.width;
    out.height = source.height;
    const ctx = out.getContext("2d")!;
    ctx.drawImage(source, 0, 0);

    const root = getComputedStyle(document.querySelector(`.${s.page}`)!);
    const sans = root.getPropertyValue("--font-manrope") || "system-ui";
    const mono = root.getPropertyValue("--font-plex-mono") || "monospace";
    const unit = out.height / 100;
    const pad = unit * 6;
    ctx.fillStyle = "#f4f1ff";
    ctx.font = `800 ${unit * 6.5}px ${sans}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText("VIOLET / 01", pad, out.height - pad - unit * 4.5);
    ctx.font = `500 ${unit * 3}px ${sans}`;
    ctx.fillText("Поймано на нажатии.", pad, out.height - pad);
    const { azimuth, elevation } = lightAngles(light);
    ctx.font = `500 ${unit * 1.6}px ${mono}`;
    ctx.textAlign = "right";
    ctx.fillText(`СВЕТ ${Math.round(azimuth)}° / ${Math.round(elevation)}°`, out.width - pad, out.height - pad);

    const link = document.createElement("a");
    link.download = "violet-01-poster.png";
    link.href = out.toDataURL("image/png");
    link.click();
}

export default function Violet() {
    const state = useVioletState();
    const rootRef = useRef<HTMLDivElement>(null);
    const springRef = useRef<HTMLElement>(null);
    const contactRef = useRef<HTMLElement>(null);
    const housingRef = useRef<HTMLElement>(null);
    const [section, setSection] = useState(0);
    const [wipe, setWipe] = useState<"off" | "in" | "out">("off");
    const [saving, setSaving] = useState(false);
    const [sound, setSound] = useState(false);
    const [captions, setCaptions] = useState({ spring: false, contact: false, housing: false });

    // ---- The press: camera drop, violet wipe, poster ----------------------------------

    useEffect(() => {
        if (!state.completed || state.posterOpen) return;
        const timers = [
            setTimeout(() => setWipe("in"), DROP_MS - 180),
            setTimeout(() => {
                violet.posterOpen = true;
                emit();
                setWipe("out");
            }, DROP_MS + 160),
            setTimeout(() => setWipe("off"), DROP_MS + 900),
        ];
        return () => timers.forEach(clearTimeout);
        // Re-run only when a new press completes.
    }, [state.completed, state.posterOpen]);

    // Scroll is locked while the poster covers the page.
    useEffect(() => {
        document.documentElement.style.overflow = state.posterOpen ? "hidden" : "";
        return () => {
            document.documentElement.style.overflow = "";
        };
    }, [state.posterOpen]);

    const hold = useCallback((on: boolean) => {
        if (violet.completed || violet.posterOpen) return;
        violet.holding = on;
        violetFrame.request();
    }, []);

    const newTake = () => {
        resetTake();
        window.scrollTo({ top: 0, behavior: "instant" });
    };

    const keepScrolling = () => {
        resetTake();
        springRef.current?.scrollIntoView({ behavior: "instant" });
    };

    const openPoster = () => {
        if (!violet.light) return;
        violet.posterOpen = true;
        emit();
    };

    // ---- Input and scroll ------------------------------------------------------------

    useEffect(() => {
        const heroInView = () => window.scrollY < window.innerHeight * 0.6;
        const down = (e: KeyboardEvent) => {
            if (e.code !== "Space" || violet.posterOpen || !heroInView()) return;
            e.preventDefault(); // otherwise the page scrolls
            if (!e.repeat) hold(true);
        };
        const up = (e: KeyboardEvent) => {
            if (e.code === "Space") hold(false);
        };
        const move = (e: PointerEvent) => {
            // The pointer before the press sets the light; it is frozen once the press completes.
            if (violet.completed) return;
            violet.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
            violet.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
            if (heroInView()) violetFrame.request();
        };
        const sectionProgress = (el: HTMLElement | null) => {
            if (!el) return 0;
            const r = el.getBoundingClientRect();
            return clamp01(-r.top / Math.max(1, r.height - window.innerHeight));
        };
        let raf = 0;
        const update = () => {
            raf = 0;
            violet.portrait = window.innerHeight > window.innerWidth * 1.05;
            const p = violet.progress;
            p.spring = sectionProgress(springRef.current);
            p.contact = sectionProgress(contactRef.current);
            p.housing = sectionProgress(housingRef.current);
            setCaptions({ spring: p.spring > 0.55, contact: p.contact > 0.5, housing: p.housing > 0.35 });
            const mid = window.innerHeight / 2;
            const idx = SECTIONS.findLastIndex(({ id }) => {
                const el = document.getElementById(`violet-${id}`);
                return el ? el.getBoundingClientRect().top <= mid : false;
            });
            setSection(Math.max(0, idx));
            violetFrame.request(); // views track their elements; redraw on every scroll
        };
        const schedule = () => {
            if (!raf) raf = requestAnimationFrame(update);
        };
        const blur = () => hold(false);
        update();
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("pointermove", move);
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule);
        window.addEventListener("blur", blur);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
            window.removeEventListener("pointermove", move);
            window.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
            window.removeEventListener("blur", blur);
        };
    }, [hold]);

    // Touch (or mouse) held on the hero scene: that spot sets the light, the hold assembles.
    const heroPointerDown = (e: React.PointerEvent) => {
        violet.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
        violet.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
        hold(true);
    };

    const toggleSound = () => {
        setSoundEnabled(!sound);
        setSound(!sound);
    };

    const light = state.light;
    const posterOpen = state.posterOpen;
    const lightLabel = light ? lightAngles(light) : null;

    return (
        // Fixed chrome turns light over the dark spring scene and the violet poster.
        <div ref={rootRef} className={`${s.page} ${posterOpen || SECTIONS[section].id === "spring" ? s.toneLight : ""}`}>
            <Canvas
                className={s.canvas}
                eventSource={rootRef as React.RefObject<HTMLElement>}
                eventPrefix="client"
                frameloop="demand"
                shadows="percentage"
                dpr={[1, 1.5]}
                gl={{
                    alpha: true,
                    antialias: true,
                    // Needed to read the rendered poster back for "Save poster".
                    preserveDrawingBuffer: true,
                    powerPreference: "high-performance",
                    toneMapping: THREE.NeutralToneMapping,
                }}
            >
                <FrameBridge />
                <ClearEachFrame />
                <View.Port />
                <Preload all />
            </Canvas>

            <p className={s.brand}>VIOLET / 01</p>
            <p className={s.edge} aria-hidden>
                {SECTIONS[section].label}
            </p>
            <button type="button" className={s.sound} onClick={toggleSound} aria-pressed={sound}>
                {sound ? "Звук вкл" : "Звук выкл"}
            </button>

            <main className={`${s.main} ${posterOpen ? s.hidden : ""}`}>
                {/* 1. The object and its impossible shadow */}
                <section id="violet-hero" className={s.hero}>
                    <div
                        className={s.heroView}
                        onPointerDown={heroPointerDown}
                        onPointerUp={() => hold(false)}
                        onPointerCancel={() => hold(false)}
                        onContextMenu={(e) => e.preventDefault()}
                    >
                        <View className={s.fill} visible={!posterOpen}>
                            <Suspense fallback={null}>
                                <HeroShot />
                            </Suspense>
                        </View>
                    </div>
                    <div className={s.heroText}>
                        <h1 className={s.title}>
                            Несколько
                            <br />
                            миллиметров
                            <br />
                            механики.
                        </h1>
                        <button
                            type="button"
                            className={s.holdButton}
                            onPointerDown={(e) => {
                                e.currentTarget.setPointerCapture(e.pointerId);
                                hold(true);
                            }}
                            onPointerUp={() => hold(false)}
                            onPointerCancel={() => hold(false)}
                        >
                            <span className={s.fine}>[ Удерживай пробел ]</span>
                            <span className={s.coarse}>[ Коснись сцены и удерживай ]</span>
                        </button>
                        <p className={s.hint}>
                            <span className={s.fine}>Курсор ставит свет для твоего кадра.</span>
                            <span className={s.coarse}>Место касания ставит свет для твоего кадра.</span>
                        </p>
                    </div>
                </section>

                {/* 2. Spring */}
                <section id="violet-spring" ref={springRef} className={s.pinned}>
                    <div className={s.sticky}>
                        <View className={s.fill} visible={!posterOpen}>
                            <Suspense fallback={null}>
                                <SpringShot />
                            </Suspense>
                        </View>
                        <p className={`${s.caption} ${s.captionLight} ${captions.spring ? s.on : ""}`}>Отпусти. Она вернёт.</p>
                    </div>
                </section>

                {/* 3. Contact: a narrow vertical frame, like a jewelry ad */}
                <section id="violet-contact" ref={contactRef} className={s.pinned}>
                    <div className={`${s.sticky} ${s.contactLayout}`}>
                        <div className={s.contactText}>
                            <p className={s.small}>Позолоченная контактная пластина</p>
                            <p className={`${s.caption} ${s.inline} ${captions.contact ? s.on : ""}`}>Момент контакта.</p>
                        </div>
                        <View className={s.contactFrame} visible={!posterOpen}>
                            <Suspense fallback={null}>
                                <ContactShot />
                            </Suspense>
                        </View>
                    </div>
                </section>

                {/* 4. Housing, from straight above */}
                <section id="violet-housing" ref={housingRef} className={s.pinned}>
                    <div className={s.sticky}>
                        <View className={s.fill} visible={!posterOpen}>
                            <Suspense fallback={null}>
                                <HousingShot />
                            </Suspense>
                        </View>
                        <p className={`${s.caption} ${captions.housing ? s.on : ""}`}>Всё на своём месте.</p>
                    </div>
                </section>

                {/* 5. Contact sheet */}
                <section id="violet-sheet" className={s.sheet}>
                    <p className={s.small}>Контактный лист · VIOLET / 01</p>
                    <div className={s.prints}>
                        <figure className={s.print}>
                            <View className={s.printView} visible={!posterOpen}>
                                <Suspense fallback={null}>
                                    <HeroShot still />
                                </Suspense>
                            </View>
                            <figcaption>01 · Общий вид</figcaption>
                        </figure>
                        <figure className={s.print}>
                            <View className={s.printView} visible={!posterOpen}>
                                <Suspense fallback={null}>
                                    <SpringShot still={0.12} />
                                </Suspense>
                            </View>
                            <figcaption>02 · Макро пружины</figcaption>
                        </figure>
                        <figure className={s.print}>
                            {light ? (
                                <button type="button" className={s.printButton} onClick={openPoster} aria-label="Открыть твой кадр">
                                    <View className={s.printView} visible={!posterOpen}>
                                        <Suspense fallback={null}>
                                            <PosterShot light={light} />
                                        </Suspense>
                                    </View>
                                </button>
                            ) : (
                                <div className={s.emptyPrint}>
                                    <p>Здесь будет твой кадр</p>
                                    <button type="button" onClick={newTake}>
                                        Поставить свет
                                    </button>
                                </div>
                            )}
                            <figcaption>03 · Твой кадр</figcaption>
                        </figure>
                    </div>
                </section>
            </main>

            {/* The poster: fills the screen, lit by where the pointer was at the press. */}
            {posterOpen && light && (
                <div className={`${s.poster} ${saving ? s.saving : ""}`}>
                    <View className={s.fill} index={10}>
                        <Suspense fallback={null}>
                            <PosterShot light={light} />
                        </Suspense>
                    </View>
                    <div className={s.posterType}>
                        <p className={s.posterTitle}>VIOLET / 01</p>
                        <p className={s.posterLine}>Поймано на нажатии.</p>
                    </div>
                    {lightLabel && (
                        <p className={s.posterMeta}>
                            Свет {Math.round(lightLabel.azimuth)}° / {Math.round(lightLabel.elevation)}°
                        </p>
                    )}
                    <div className={s.posterActions}>
                        <button
                            type="button"
                            className={s.primary}
                            onClick={async () => {
                                setSaving(true);
                                await savePoster(light);
                                setSaving(false);
                            }}
                        >
                            Сохранить постер
                        </button>
                        <button type="button" className={s.secondary} onClick={newTake}>
                            Снять ещё один
                        </button>
                        <button type="button" className={s.ghost} onClick={keepScrolling}>
                            Смотреть дальше ↓
                        </button>
                    </div>
                </div>
            )}

            <div className={`${s.wipe} ${s[`wipe_${wipe}`]}`} aria-hidden />
        </div>
    );
}
