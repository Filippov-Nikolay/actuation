import type { Metadata } from "next";
import s from "./index.module.css";

export const metadata: Metadata = {
    title: "Switch Model — варианты",
    description: "Все варианты лендинга о механическом переключателе.",
};

const VARIANTS = [
    { href: "/mechanism", title: "Механизм", note: "Сборник лучшего из трёх в ч/б стиле: нажатие, ход, пружина, устройство, корпус." },
    { href: "/actuation-mono", title: "Точка срабатывания", note: "Графит и бумага, строгая ч/б версия." },
    { href: "/violet", title: "VIOLET / 01", note: "Продуктовая кампания: постер из одного нажатия." },
    { href: "/switch", title: "До первой буквы", note: "Скролл-история одного нажатия." },
];

export default function Home() {
    return (
        <main className={s.page}>
            <header className={s.head}>
                <p className={s.eyebrow}>Switch Model</p>
                <h1 className={s.title}>Варианты</h1>
            </header>
            <ol className={s.list}>
                {VARIANTS.map((v, i) => (
                    <li key={v.href}>
                        {/* A plain link: every variant owns a WebGL canvas, so each opens from a clean page. */}
                        <a className={s.row} href={v.href}>
                            <span className={s.index}>{String(i + 1).padStart(2, "0")}</span>
                            <span className={s.name}>{v.title}</span>
                            <span className={s.note}>{v.note}</span>
                            <span className={s.path}>{v.href}</span>
                        </a>
                    </li>
                ))}
            </ol>
        </main>
    );
}
