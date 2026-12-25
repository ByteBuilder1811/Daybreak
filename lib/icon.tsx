import { ImageResponse } from "next/og";

/** App icon: the sun half above the horizon, same mark as the logo. */
export function renderIcon(size: number, maskable = false) {
  const s = maskable ? size * 0.72 : size;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#113a2b" }}>
        <svg width={s} height={s} viewBox="0 0 28 28">
          <path d="M7.5 17a6.5 6.5 0 0 1 13 0Z" fill="#cbf562" />
          <path d="M5.5 20.25h17" stroke="#eef4ea" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
