import type { ColorValue } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

// Line icons for the tab bar, drawn with react-native-svg so the app needs no icon font.
export type TabIconName = "today" | "customers" | "sell" | "stock" | "me";

export function TabIcon({ name, color, size = 24 }: { name: TabIconName; color: ColorValue; size?: number }) {
  const p = { stroke: color, strokeWidth: 1.8, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "today" && (
        <>
          <Rect x={3.5} y={5} width={17} height={15} rx={2.5} {...p} />
          <Path d="M3.5 9.5h17M8 3v4M16 3v4M8.5 14l2.2 2.2L15.5 12" {...p} />
        </>
      )}
      {name === "customers" && (
        <>
          <Circle cx={9} cy={8.5} r={3.5} {...p} />
          <Path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 5.2a3.4 3.4 0 0 1 0 6.6M18 14.8c1.9.7 3.1 2.4 3.5 5.2" {...p} />
        </>
      )}
      {name === "sell" && (
        <>
          <Path d="M4 12.5V5a1 1 0 0 1 1-1h7.5L21 12.5 12.5 21z" {...p} />
          <Circle cx={8.5} cy={8.5} r={1.6} {...p} />
        </>
      )}
      {name === "stock" && (
        <>
          <Path d="M3.5 15.5l1.6-5.2A2 2 0 0 1 7 9h10a2 2 0 0 1 1.9 1.3l1.6 5.2v3a1 1 0 0 1-1 1h-1.5a1 1 0 0 1-1-1v-1H7v1a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1z" {...p} />
          <Path d="M3.5 15.5h17M7 13h.01M17 13h.01" {...p} />
        </>
      )}
      {name === "me" && (
        <>
          <Circle cx={12} cy={8} r={4} {...p} />
          <Path d="M4 21c.8-4.2 4-6.5 8-6.5s7.2 2.3 8 6.5" {...p} />
        </>
      )}
    </Svg>
  );
}
