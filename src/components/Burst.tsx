/** A short, happy burst of confetti when something gets done. */
const COLORS = ["#37ece0", "#f17933", "#c56fcb", "#73c9dd", "#ffffff"];

export function Burst() {
  const bits = Array.from({ length: 18 }, (_, i) => {
    const a = (i / 18) * Math.PI * 2;
    const r = 90 + (i % 3) * 30;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r - 30, c: COLORS[i % COLORS.length], d: (i % 4) * 40 };
  });
  return (
    <div className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center" aria-hidden data-testid="burst">
      {bits.map((b, i) => (
        <span
          key={i}
          className="burst-bit absolute h-2.5 w-2.5 rounded-sm"
          style={{ background: b.c, animationDelay: `${b.d}ms`, ["--bx" as string]: `${b.x}px`, ["--by" as string]: `${b.y}px` }}
        />
      ))}
    </div>
  );
}
