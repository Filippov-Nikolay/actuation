"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ACTUATION } from "../switch/model";
import Finale from "./Finale";
import { playPress, playRelease, setSoundEnabled } from "../switch/sound";
import Stage from "./Stage";
import { clamp01, emit, frame, story, travelFromScroll, type PickKey } from "./story";
import { useStory } from "./useStory";
import s from "./landing.module.css";

const DEFAULT_LETTER = "К";
// Letters typed by the on-screen key on touch devices, in a loop.
const TOUCH_WORD = "ПРИВЕТ";

const PART_CAPTIONS: Record<PickKey, { title: string; text: string }> = {
    stem: {
        title: "Шток",
        text: "Эта фиолетовая деталь движется вместе с клавишей. Посмотри на боковые выступы — при нажатии они уходят внутрь корпуса.",
    },
    spring: {
        title: "Пружина",
        text: "Ты сжимаешь её при нажатии. Когда палец поднимается, она возвращает шток вверх.",
    },
    contacts: {
        title: "Контактная группа",
        text: "Две металлические поверхности замыкают электрический контакт. На общем виде их легко пропустить — поверни модель чуть вправо.",
    },
    housing: {
        title: "Корпус",
        text: "Попробуй посмотреть сверху. Видно, как мало места остаётся между направляющими, пружиной и контактами после сборки.",
    },
};

/** Captions of the press scene, picked by the current stem travel. */
function pressCaption(t: number) {
    if (t <= 0) return { tag: "Покой", text: "Пружина держит шток наверху. Прокручивай медленно." };
    if (t < ACTUATION) return { tag: "Ход", text: "Палец уже движется. Буквы ещё нет." };
    if (t < 0.64) return { tag: "Срабатывание", text: "Вот здесь появляется сигнал." };
    if (t < 1) return { tag: "Ход после срабатывания", text: "Клавиша ещё движется. Буква уже здесь." };
    return { tag: "Полный ход", text: "Срабатывание и дно — два разных момента." };
}
const pressStage = (t: number) => (t <= 0 ? 0 : t < ACTUATION ? 1 : t < 0.64 ? 2 : t < 1 ? 3 : 4);

// Page background: warm paper for the story, graphite for the teardown scene.
const LIGHT = [242, 240, 236];
const DARK = [28, 27, 32];
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;

// Free rotation is offered only with a precise pointer; on touch it would hijack scrolling.
const FINE_POINTER = "(pointer: fine)";
const subscribeFinePointer = (fn: () => void) => {
    const mq = window.matchMedia(FINE_POINTER);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
};
const useFinePointer = () =>
    useSyncExternalStore(
        subscribeFinePointer,
        () => window.matchMedia(FINE_POINTER).matches,
        () => false,
    );

const isTextField = (el: EventTarget | null) => el instanceof HTMLElement && !!el.closest("input, textarea");

export default function Landing() {
    const [typed, setTyped] = useState("");
    const [stage, setStage] = useState(0);
    const [sound, setSound] = useState(false);
    const allowOrbit = useFinePointer();
    const [touchIndex, setTouchIndex] = useState(0);
    const explore = useStory((st) => st.explore);
    const picked = useStory((st) => st.picked);

    const pressRef = useRef<HTMLElement>(null);
    const explodeRef = useRef<HTMLElement>(null);
    const finaleRef = useRef<HTMLElement>(null);
    const indicatorRef = useRef<HTMLDivElement>(null);
    const heldKeys = useRef(new Set<string>());

    // ---- Key press plumbing shared by the keyboard, the on-screen key and the finale ----

    const press = useCallback((id: string) => {
        if (heldKeys.current.has(id)) return;
        heldKeys.current.add(id);
        story.keyHeld = true;
        playPress();
        frame.request();
    }, []);

    const release = useCallback((id: string) => {
        if (!heldKeys.current.delete(id)) return;
        story.keyHeld = heldKeys.current.size > 0;
        playRelease();
        frame.request();
    }, []);

    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            const printable = e.key.length === 1;
            if (!printable && e.key !== "Backspace") return;
            if (printable) press(e.code || e.key);
            // The finale's text field records its own text and rhythm.
            if (isTextField(e.target)) return;
            if (e.key === " ") e.preventDefault(); // space would otherwise scroll the page
            if (e.repeat) return;
            setTyped((t) => (e.key === "Backspace" ? t.slice(0, -1) : (t + e.key).slice(-24)));
        };
        const up = (e: KeyboardEvent) => release(e.code || e.key);
        // Losing focus mid-press (alt-tab) would otherwise leave the stem stuck down.
        const releaseAll = () => [...heldKeys.current].forEach(release);
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("blur", releaseAll);
        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
            window.removeEventListener("blur", releaseAll);
        };
    }, [press, release]);

    // ---- Scroll and layout -----------------------------------------------------------

    useEffect(() => {
        const sectionProgress = (el: HTMLElement | null, vh: number) => {
            if (!el) return 0;
            const r = el.getBoundingClientRect();
            return clamp01(-r.top / Math.max(1, r.height - vh));
        };

        let raf = 0;
        const update = () => {
            raf = 0;
            const vh = window.innerHeight;
            story.portrait = vh > window.innerWidth * 1.05;
            story.hero = clamp01(window.scrollY / vh);
            story.press = sectionProgress(pressRef.current, vh);
            story.explode = sectionProgress(explodeRef.current, vh);
            const fin = finaleRef.current?.getBoundingClientRect();
            story.finale = fin ? clamp01(1 - fin.top / vh) : 0;

            const dark = clamp01((story.explode - 0.02) / 0.2) * (1 - clamp01(story.finale / 0.6));
            const root = document.documentElement.style;
            root.setProperty("--bg", mix(LIGHT, DARK, dark));
            root.setProperty("--fg", mix([23, 22, 26], [242, 240, 236], dark));

            const travel = travelFromScroll(story.press);
            if (indicatorRef.current) indicatorRef.current.style.transform = `translateY(${travel * 100}%)`;
            setStage(pressStage(travel));

            const explore = story.explode > 0.9 && story.finale < 0.05;
            if (explore !== story.explore) {
                story.explore = explore;
                if (!explore) story.picked = null;
                emit();
            }
            frame.request();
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
    }, []);

    const toggleSound = () => {
        setSoundEnabled(!sound);
        setSound(!sound);
    };

    // On-screen key for touch devices: holding it holds the stem down.
    const touchLetter = TOUCH_WORD[touchIndex % TOUCH_WORD.length];
    const touchDown = (e: React.PointerEvent<HTMLButtonElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press("touch");
        setTyped((t) => (t + touchLetter).slice(-24));
        setTouchIndex((i) => i + 1);
    };
    const touchUp = () => release("touch");

    const interacted = typed.length > 0;
    const heroLetter = [...typed].reverse().find((c) => c.trim()) ?? "";
    const signalLetter = (typed.trim()[0] ?? DEFAULT_LETTER).toUpperCase();
    const caption = pressCaption([0, 0.25, 0.55, 0.8, 1][stage]);
    const pickedCaption = picked ? PART_CAPTIONS[picked] : null;

    return (
        <div className={s.page}>
            <div className={s.bg} aria-hidden />

            {/* The visitor's own letter, behind the model so its stroke is partly covered. */}
            <div className={s.letterLayer} aria-hidden>
                <span key={heroLetter} className={s.bigLetter}>
                    {heroLetter.toUpperCase()}
                </span>
            </div>

            <div className={s.canvas}>
                <Stage allowOrbit={allowOrbit} />
            </div>

            <button type="button" className={s.sound} onClick={toggleSound} aria-pressed={sound}>
                {sound ? "Звук: вкл" : "Звук: выкл"}
            </button>

            <main className={s.content}>
                {/* 1. One letter, one switch */}
                <section className={s.hero}>
                    <div className={s.heroText}>
                        <p className={s.kicker}>Механический переключатель · 1 нажатие</p>
                        <h1 className={s.title}>До первой буквы.</h1>
                        <p className={s.lead}>Что происходит внутри клавиши, когда ты печатаешь?</p>

                        <div className={s.typedLine} aria-live="polite">
                            {interacted ? (
                                <span className={s.typed}>{typed}</span>
                            ) : (
                                <span className={s.prompt}>Нажми любую букву</span>
                            )}
                            <span className={s.caret} aria-hidden />
                        </div>

                        <button
                            type="button"
                            className={s.touchKey}
                            onPointerDown={touchDown}
                            onPointerUp={touchUp}
                            onPointerCancel={touchUp}
                            onContextMenu={(e) => e.preventDefault()}
                        >
                            {touchLetter}
                            <small>удерживай</small>
                        </button>

                        <p className={`${s.scrollHint} ${interacted ? s.visible : ""}`}>Теперь медленно прокрути вниз ↓</p>
                    </div>
                </section>

                {/* 2. Freeze one press half-way: scroll drives the stem */}
                <section ref={pressRef} className={s.press}>
                    <div className={s.sticky}>
                        <div className={s.pressText}>
                            <p className={s.kicker}>{caption.tag}</p>
                            <p key={stage} className={s.pressCaption}>
                                {caption.text}
                            </p>
                            <div className={s.signal}>
                                <span className={`${s.signalLetter} ${stage >= 2 ? s.visible : ""}`}>{signalLetter}</span>
                                <span className={s.caret} aria-hidden />
                            </div>
                        </div>

                        <div className={s.scale} aria-hidden>
                            <div className={s.scaleTrack}>
                                <div ref={indicatorRef} className={s.scaleIndicator}>
                                    <span />
                                </div>
                            </div>
                            <span className={s.mark} style={{ top: "0%" }}>
                                Покой
                            </span>
                            <span className={`${s.mark} ${s.markAccent}`} style={{ top: `${ACTUATION * 100}%` }}>
                                Срабатывание
                            </span>
                            <span className={s.mark} style={{ top: "100%" }}>
                                Полный ход
                            </span>
                        </div>
                    </div>
                </section>

                {/* 3. Teardown, then free exploration */}
                <section ref={explodeRef} className={s.explode}>
                    <div className={s.sticky}>
                        <div className={s.explodeText}>
                            <p className={s.kicker}>Разборка</p>
                            <h2 className={s.h2}>Пять деталей и одна пружина.</h2>
                            <p className={`${s.exploreHint} ${explore ? s.visible : ""}`}>
                                {allowOrbit ? "Наведи на деталь · тяни, чтобы вращать" : "Коснись детали, чтобы рассмотреть её"}
                            </p>
                        </div>

                        <div className={`${s.partCard} ${explore && pickedCaption ? s.visible : ""}`} aria-live="polite">
                            {pickedCaption && (
                                <>
                                    <p className={s.partTitle}>{pickedCaption.title}</p>
                                    <p className={s.partText}>{pickedCaption.text}</p>
                                </>
                            )}
                        </div>

                        <button
                            type="button"
                            className={`${s.resetView} ${explore ? s.visible : ""}`}
                            onClick={() => {
                                story.picked = null;
                                story.resetViewToken++;
                                emit();
                                frame.request();
                            }}
                        >
                            Вернуть исходный ракурс
                        </button>
                    </div>
                </section>

                {/* 4. Type a phrase, see and replay its rhythm */}
                <section ref={finaleRef} className={s.finale}>
                    <Finale press={press} release={release} />
                </section>
            </main>
        </div>
    );
}
