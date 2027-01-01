// A single family of contour lines for the sign-in and search panels.
export function Contours() {
  return (
    <svg aria-hidden="true" className="contours" viewBox="0 0 540 280" fill="none" preserveAspectRatio="none">
      {Array.from({ length: 32 }, (_, i) => (
        <path
          key={i}
          stroke="currentColor"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
          d={`M -10 ${290 - i * 5} C 155 ${250 - i * 8} 193 ${390 - i * 6} 298 ${195 - i * 4} S 435 ${208 - i * 9} 560 ${67 - i * 5}`}
        />
      ))}
    </svg>
  );
}
