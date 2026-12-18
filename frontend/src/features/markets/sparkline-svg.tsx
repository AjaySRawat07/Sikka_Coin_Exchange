"use client";

export function SparklineSvg({
  points,
  isPositive,
}: {
  points: number[];
  isPositive: boolean;
}) {
  if (points.length < 2) {
    return (
      <span className="inline-block h-[2px] w-16 rounded-full bg-border align-middle" />
    );
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const width = 84;
  const height = 26;

  const coords = points
    .map((value, idx) => {
      const x = (idx / (points.length - 1)) * width;
      const y = height - ((value - min) / range) * (height - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="inline-block overflow-visible align-middle"
      aria-hidden
    >
      <polyline
        fill="none"
        stroke={isPositive ? "var(--buy)" : "var(--sell)"}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}
