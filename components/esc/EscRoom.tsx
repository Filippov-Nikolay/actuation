"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { playPress, playRelease, setSoundEnabled } from "../switch/sound";
import { fontFamily } from "./desktopTexture";
import EscStage from "./EscStage";
import { esc, escFrame, resetQuest, setPhase, subscribeEsc } from "./escState";
import s from "./esc.module.css";

const usePhase = () =>
    useSyncExternalStore(
        subscribeEsc,
        () => esc.phase,
        () => esc.phase,
    );

/** Time the first window takes to collapse before the camera starts to move. */
const COLLAPSE_MS = 380;
/** Time the whole page takes to close like a window at the end. */
const EXIT_MS = 520;

export default function EscRoom() {
    const phase = usePhase();
    const rootRef = useRef<HTMLDivElement>(null);
    const caretRef = useRef<HTMLSpanElement>(null);
    const ringRef = useRef<HTMLButtonElement>(null);
    const [fonts, setFonts] = useState<{ sans: string; mono: string } | null>(null);
    const [collapsing, setCollapsing] = useState(false);
    const [floatingCaret, setFloatingCaret] = useState<DOMRect | null>(null);
    const [exiting, setExiting] = useState(false);
    const [sound, setSound] = useState(false);

    // The canvas textures are drawn with the page fonts, so wait until they have loaded.
    useEffect(() => {
        let alive = true;
        void document.fonts.ready.then(() => {
            const el = rootRef.current;
            if (!alive || !el) return;
            setFonts({
                sans: fontFamily(el, "--font-manrope", "system-ui, sans-serif"),
                mono: fontFamily(el, "--font-plex-mono", "ui-monospace, monospace"),
            });
        });
        return () => {
            alive = false;
        };
    }, []);

    // ---- Act 1: close the window ------------------------------------------------------

    const closeWindow = useCallback(() => {
        if (esc.phase !== "window" || collapsing) return;
        // The caret stays behind, hanging in space while everything else moves.
        if (caretRef.current) setFloatingCaret(caretRef.current.getBoundingClientRect());
        setCollapsing(true);
        playRelease();
        setTimeout(() => {
            setCollapsing(false);
            setPhase("reveal");
        }, COLLAPSE_MS);
    }, [collapsing]);

    useEffect(() => {
        if (phase !== "reveal") return;
        const t = setTimeout(() => setFloatingCaret(null), 1700);
        return () => clearTimeout(t);
    }, [phase]);

    // ---- Act 3: press the real Esc, then exit ------------------------------------------

    const pressEsc = useCallback(() => {
        if (esc.phase !== "final" || esc.keyDown) return;
        esc.keyDown = true;
        playPress();
        escFrame.request();
    }, []);

    const releaseEsc = useCallback(() => {
        if (esc.phase !== "final" || !esc.keyDown) return;
        esc.keyDown = false;
        playRelease();
        escFrame.request();
        // Let the key come back up, then close the whole page like one window.
        setTimeout(() => setExiting(true), 160);
        setTimeout(() => {
            setPhase("home");
            setExiting(false);
        }, 160 + EXIT_MS);
    }, []);

    // ---- Act 2: hold to assemble ---------------------------------------------------------

    const hold = useCallback((on: boolean) => {
        if (esc.phase !== "assemble" || esc.snapped) return;
        esc.holding = on;
        escFrame.request();
    }, []);

    // Mirror assembly progress into the ring without re-rendering React.
    useEffect(() => {
        if (phase !== "assemble") return;
        let raf = 0;
        const tick = () => {
            ringRef.current?.style.setProperty("--progress", String(esc.assembly));
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [phase]);

    // ---- Keyboard, pointer, viewport ---------------------------------------------------

    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                if (esc.phase === "window") closeWindow();
                else if (esc.phase === "final") pressEsc();
            } else if ((e.key === " " || e.key === "Enter") && esc.phase === "assemble") {
                e.preventDefault();
                if (!e.repeat) hold(true);
            }
        };
        const up = (e: KeyboardEvent) => {
            if (e.key === "Escape") releaseEsc();
            else if (e.key === " " || e.key === "Enter") hold(false);
        };
        const move = (e: PointerEvent) => {
            if (esc.phase !== "assemble") return;
            esc.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
            esc.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
            escFrame.request();
        };
        const resize = () => {
            esc.portrait = window.innerHeight > window.innerWidth * 1.05;
            escFrame.request();
        };
        const blur = () => hold(false);
        resize();
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("pointermove", move);
        window.addEventListener("resize", resize);
        window.addEventListener("blur", blur);
        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
            window.removeEventListener("pointermove", move);
            window.removeEventListener("resize", resize);
            window.removeEventListener("blur", blur);
        };
    }, [closeWindow, pressEsc, releaseEsc, hold]);

    const toggleSound = () => {
        setSoundEnabled(!sound);
        setSound(!sound);
    };

    const reenter = () => {
        resetQuest();
    };

    if (phase === "home") return <Home onReenter={reenter} />;

    return (
        <div ref={rootRef} className={`${s.room} ${exiting ? s.closing : ""}`}>
            <div className={s.stage}>{fonts && <EscStage fonts={fonts} />}</div>

            {/* Portrait screens: the 2.4:1 opening only spans a band, so mask what is above
                and below it until the camera moves; otherwise the trick shows too early. */}
            {(phase === "window" || phase === "reveal") && (
                <div className={`${s.letterbox} ${phase === "reveal" ? s.letterboxOpen : ""}`} aria-hidden>
                    <span />
                    <span />
                </div>
            )}

            <button type="button" className={s.sound} onClick={toggleSound} aria-pressed={sound}>
                {sound ? "звук: вкл" : "звук: выкл"}
            </button>

            {phase === "window" && (
                <div className={s.windowLayer}>
                    <section className={`${s.window} ${collapsing ? s.collapse : ""}`} role="dialog" aria-label="esc.room">
                        <header className={s.titleBar}>
                            <span>esc.room</span>
                            <button type="button" className={s.closeBox} onClick={closeWindow} aria-label="Закрыть окно">
                                ×
                            </button>
                        </header>
                        <div className={s.windowBody}>
                            <p className={s.big}>
                                Чтобы выйти, нажми Esc.
                                <span ref={caretRef} className={s.caret} aria-hidden />
                            </p>
                            <p className={s.small}>Esc на клавиатуре · или крестик</p>
                        </div>
                    </section>
                    <button type="button" className={s.touchEsc} onClick={closeWindow}>
                        Esc
                    </button>
                </div>
            )}

            {floatingCaret && (
                <span
                    className={`${s.caret} ${s.floating} ${phase === "reveal" ? s.drift : ""}`}
                    style={{ left: floatingCaret.left, top: floatingCaret.top, height: floatingCaret.height }}
                    aria-hidden
                />
            )}

            {phase === "assemble" && (
                <div className={s.holdBar}>
                    <button
                        ref={ringRef}
                        type="button"
                        className={s.holdButton}
                        onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture(e.pointerId);
                            hold(true);
                        }}
                        onPointerUp={() => hold(false)}
                        onPointerCancel={() => hold(false)}
                        onContextMenu={(e) => e.preventDefault()}
                        aria-label="Удерживай, чтобы собрать"
                    >
                        <span />
                    </button>
                    <p className={s.holdText}>
                        Удерживай, чтобы собрать.
                        <small>кнопку или пробел</small>
                    </p>
                </div>
            )}

            {phase === "final" && (
                <div className={s.finalLayer}>
                    <p className={s.big}>
                        Чтобы выйти, нажми Esc.
                        <span className={s.caret} aria-hidden />
                    </p>
                    <button
                        type="button"
                        className={s.touchEsc}
                        onPointerDown={pressEsc}
                        onPointerUp={releaseEsc}
                        onPointerCancel={releaseEsc}
                    >
                        Esc
                    </button>
                </div>
            )}
        </div>
    );
}

/**
 * Where the visitor lands after pressing the real Esc. Stands in for the portfolio home
 * page; the small violet key in the corner leads back inside.
 */
function Home({ onReenter }: { onReenter: () => void }) {
    return (
        <div className={s.home}>
            <main className={s.homeInner}>
                <p className={s.homeKicker}>Ты вышел.</p>
                <h1 className={s.homeTitle}>Проекты</h1>
                <nav className={s.projects}>
                    <Link href="/switch">
                        <strong>До первой буквы</strong>
                        <span>Что происходит внутри клавиши, когда ты печатаешь</span>
                    </Link>
                    <Link href="/viewer">
                        <strong>Переключатель в 3D</strong>
                        <span>Модель: наведи, чтобы разобрать</span>
                    </Link>
                    <button type="button" onClick={onReenter}>
                        <strong>ESC ROOM</strong>
                        <span>Квест внутри одной клавиши</span>
                    </button>
                </nav>
            </main>
            <button type="button" className={s.cornerKey} onClick={onReenter} aria-label="Вернуться внутрь">
                Esc
            </button>
        </div>
    );
}
