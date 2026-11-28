// Read chart colours from the CSS design tokens so charts follow the theme.
export function themeColor(varName, fallback = '#5eead4') {
    try {
        const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
        return v || fallback;
    } catch (e) {
        return fallback;
    }
}

/** Same colour with an alpha channel (hex input only; others returned as-is). */
export function withAlpha(color, alpha) {
    const m = /^#([0-9a-f]{6})$/i.exec(color);
    if (!m) return color;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
