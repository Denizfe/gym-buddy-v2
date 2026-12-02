import React from 'react';
import type { RecipeCategory } from '../../lib/recipes/types';

// Original, code-drawn cover art (no photos are bundled yet; see
// docs/RECIPE_DATA_SOURCES.md). One palette and motif per category, with a
// small per-recipe variation so neighbouring cards do not look identical.

const PALETTE: Record<RecipeCategory, [string, string, string]> = {
    breakfast: ['#f59e0b', '#b45309', '#fde68a'],
    lunch: ['#10b981', '#047857', '#a7f3d0'],
    dinner: ['#6366f1', '#3730a3', '#c7d2fe'],
    snack: ['#ec4899', '#9d174d', '#fbcfe8'],
    quick: ['#0ea5e9', '#0369a1', '#bae6fd'],
};

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

interface Props {
    id: string;
    category: RecipeCategory;
    className?: string;
}

export const RecipeArt: React.FC<Props> = ({ id, category, className = '' }) => {
    const [a, b, light] = PALETTE[category];
    const h = hash(id);
    const gid = `ra-${id}`;
    const dots = Array.from({ length: 5 }, (_, k) => ({
        cx: 40 + ((h >> (k * 3)) % 220),
        cy: 20 + ((h >> (k * 2 + 1)) % 60),
        r: 3 + ((h >> k) % 5),
    }));
    return (
        <svg viewBox="0 0 300 150" preserveAspectRatio="xMidYMid slice" className={className} role="presentation" aria-hidden="true">
            <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor={a} />
                    <stop offset="1" stopColor={b} />
                </linearGradient>
            </defs>
            <rect width="300" height="150" fill={`url(#${gid})`} />
            {dots.map((d, k) => (
                <circle key={k} cx={d.cx} cy={d.cy} r={d.r} fill={light} opacity="0.35" />
            ))}
            {/* plate */}
            <ellipse cx="150" cy="112" rx="96" ry="22" fill="#000" opacity="0.18" />
            <ellipse cx="150" cy="104" rx="92" ry="24" fill="#f8fafc" opacity="0.92" />
            <ellipse cx="150" cy="102" rx="66" ry="15" fill={light} opacity="0.9" />
            {category === 'breakfast' && (
                <g>
                    <ellipse cx="135" cy="99" rx="26" ry="10" fill="#fff" />
                    <circle cx="135" cy="98" r="7" fill="#f59e0b" />
                    <ellipse cx="172" cy="100" rx="16" ry="7" fill="#fff" />
                    <circle cx="172" cy="99" r="5" fill="#f59e0b" />
                </g>
            )}
            {category === 'lunch' && (
                <g>
                    <ellipse cx="150" cy="100" rx="44" ry="10" fill="#d6b16a" />
                    <rect x="128" y="90" width="18" height="9" rx="3" fill="#b45309" />
                    <rect x="152" y="92" width="16" height="8" rx="3" fill="#92400e" />
                    <circle cx="178" cy="96" r="5" fill="#16a34a" />
                </g>
            )}
            {category === 'dinner' && (
                <g>
                    <path d="M112 102 q38 -22 76 0 q-38 12 -76 0z" fill="#fb923c" />
                    <path d="M120 101 q30 -12 60 0" stroke="#fde68a" strokeWidth="3" fill="none" opacity="0.8" />
                    <circle cx="196" cy="98" r="6" fill="#16a34a" />
                    <circle cx="105" cy="99" r="5" fill="#ef4444" />
                </g>
            )}
            {category === 'snack' && (
                <g>
                    <path d="M124 92 h52 l-6 18 h-40z" fill="#fff" />
                    <circle cx="140" cy="91" r="5" fill="#ef4444" />
                    <circle cx="153" cy="89" r="4" fill="#a16207" />
                    <circle cx="164" cy="91" r="5" fill="#ef4444" />
                </g>
            )}
            {category === 'quick' && (
                <g>
                    <circle cx="150" cy="98" r="16" fill="#fff" />
                    <path d="M150 88 v10 l7 5" stroke={b} strokeWidth="3" fill="none" strokeLinecap="round" />
                    <path d="M108 96 h18 M104 102 h16" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.8" />
                </g>
            )}
        </svg>
    );
};

export default RecipeArt;
