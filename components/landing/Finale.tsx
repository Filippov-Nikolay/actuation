"use client";

import { useEffect, useRef, useState } from "react";
import s from "./landing.module.css";

/** One keystroke: when it went down and how long it was held, in ms from the first stroke. */
type Stroke = { at: number; hold: number; key: string };

const BACKSPACE = "\b";
// Minimum time span of the strip, so a short word does not stretch across the full width.
const MIN_SPAN_MS = 4000;
// Hold duration for strokes that arrive without key events (touch keyboards).
const SYNTHETIC_HOLD_MS = 90;

type Props = {
    press: (id: string) => void;
    release: (id: string) => void;
};

/** Applies a sequence of strokes to an empty string, honoring backspaces. */
const textOf = (strokes: Stroke[]) =>
    strokes.reduce((t, st) => (st.key === BACKSPACE ? t.slice(0, -1) : t + st.key), "");

export default function Finale({ press, release }: Props) {
    const [strokes, setStrokes] = useState<Stroke[]>([]);
    const [replayText, setReplayText] = useState<string | null>(null);
    const [playhead, setPlayhead] = useState<number | null>(null);

    const origin = useRef<number | null>(null);
    const open = useRef(new Map<string, number>()); // key code -> stroke index awaiting keyup
    const lastKeyDown = useRef(0);
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
    const raf = useRef(0);

    const replaying = replayText !== null;
    const now = () => performance.now();

    const record = (key: string, code: string) => {
        const t = now();
        origin.current ??= t;
        setStrokes((list) => {
            open.current.set(code, list.length);
            return [...list, { at: t - origin.current!, hold: 0, key }];
        });
    };

    const finish = (code: string) => {
        const index = open.current.get(code);
        if (index === undefined) return;
        open.current.delete(code);
        const t = now() - (origin.current ?? now());
        setStrokes((list) => list.map((st, i) => (i === index ? { ...st, hold: Math.max(16, t - st.at) } : st)));
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (replaying || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
        const key = e.key === "Backspace" ? BACKSPACE : e.key.length === 1 ? e.key : null;
        if (!key) return;
        lastKeyDown.current = now();
        record(key, e.code || e.key);
    };

    const onKeyUp = (e: React.KeyboardEvent<HTMLInputElement>) => finish(e.code || e.key);

    // Touch keyboards often report "Unidentified" keys (or none), so text that arrives
    // without a recent keydown is recorded as a short synthetic stroke.
    const onBeforeInput = (e: React.FormEvent<HTMLInputElement>) => {
        if (replaying) return;
        const data = (e.nativeEvent as InputEvent).data;
        if (!data || now() - lastKeyDown.current < 60) return;
        for (const ch of data) {
            const id = `synthetic-${now()}-${ch}`;
            record(ch, id);
            press(id);
            setTimeout(() => {
                finish(id);
                release(id);
            }, SYNTHETIC_HOLD_MS);
        }
    };

    const stopReplay = () => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        cancelAnimationFrame(raf.current);
        release("replay");
        setReplayText(null);
        setPlayhead(null);
    };

    // Replays the exact rhythm: every press, hold and pause, driving the 3D stem and sound.
    const replay = () => {
        if (!strokes.length) return;
        stopReplay();
        setReplayText("");
        const start = now() + 250;
        const end = strokes[strokes.length - 1].at + strokes[strokes.length - 1].hold;
        strokes.forEach((st, i) => {
            const prefix = textOf(strokes.slice(0, i + 1));
            timers.current.push(
                setTimeout(() => {
                    press("replay");
                    setReplayText(prefix);
                }, 250 + st.at),
                setTimeout(() => release("replay"), 250 + st.at + st.hold),
            );
        });
        timers.current.push(setTimeout(stopReplay, 250 + end + 600));
        const tick = () => {
            setPlayhead(Math.max(0, now() - start));
            raf.current = requestAnimationFrame(tick);
        };
        raf.current = requestAnimationFrame(tick);
    };

    const restart = () => {
        stopReplay();
        setStrokes([]);
        origin.current = null;
        open.current.clear();
    };

    useEffect(() => () => stopReplay(), []); // eslint-disable-line react-hooks/exhaustive-deps

    const text = replaying ? replayText : textOf(strokes);
    const last = strokes[strokes.length - 1];
    const span = Math.max(MIN_SPAN_MS, last ? last.at + last.hold : 0);
    const pct = (ms: number) => `${(ms / span) * 100}%`;

    return (
        <div className={s.finaleInner}>
            <p className={s.kicker}>Твой ритм</p>
            <h2 className={s.h2}>Напечатай что‑нибудь.</h2>

            <input
                className={s.field}
                value={text}
                readOnly={replaying}
                onChange={() => {}}
                onKeyDown={onKeyDown}
                onKeyUp={onKeyUp}
                onBeforeInput={onBeforeInput}
                placeholder="Привет…"
                aria-label="Напечатай фразу"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
            />

            {/* One bar per keystroke: width is the hold time, the gap before it is the pause. */}
            <div className={s.strip} aria-hidden>
                {strokes.map((st, i) => (
                    <span
                        key={i}
                        className={`${s.stroke} ${st.key === BACKSPACE ? s.strokeErase : ""}`}
                        style={{ left: pct(st.at), width: `max(2px, ${pct(st.hold)})` }}
                    />
                ))}
                {playhead !== null && <span className={s.playhead} style={{ left: pct(Math.min(playhead, span)) }} />}
            </div>

            <div className={s.actions}>
                <button type="button" className={s.primary} onClick={replay} disabled={!strokes.length || replaying}>
                    Воспроизвести
                </button>
                <button type="button" className={s.secondary} onClick={restart} disabled={!strokes.length}>
                    Начать заново
                </button>
            </div>

            <p className={`${s.outro} ${strokes.length >= 3 ? s.visible : ""}`}>
                У каждой фразы свой ритм. <strong>Это — твой.</strong>
            </p>
        </div>
    );
}
