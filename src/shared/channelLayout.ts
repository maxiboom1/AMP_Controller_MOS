import { FACTORY_STYLE_VALUES, sanitizeUiStyles, type UiStyleValues } from "./uiStyles.js";

// Keep all four cards visible. Preserve chosen sizes when possible and compress
// whitespace before scaling content at unusually dense settings/small windows.
export function channelFitVariables(values: UiStyleValues, slotHeight: number): Record<string, string> {
  if (!Number.isFinite(slotHeight) || slotHeight <= 0) return {};
  const resolved = { ...FACTORY_STYLE_VALUES, ...sanitizeUiStyles(values) };
  const n = (key: string) => Number(resolved[key]);
  const status = Math.max(n("status-height"), n("status-size") * 1.2 + n("status-border-width") * 2);
  const head = Math.max(n("channel-head-height"), status, n("channel-letter-size"));
  const clip = n("clip-size") * 1.25;
  const time = Math.max(n("time-size") * 1.2, n("time-label-size") * 1.4) + n("time-padding-y") * 2 + 2;
  const railMin = Math.max(n("slider-height"), n("slider-thumb-size")) + 2;
  const rail = Math.max(railMin, n("slider-area-height"));
  const fixed = head + clip + time + railMin + n("button-height");
  const pad = n("channel-padding"),
    gap = n("channel-gap");
  const minPad = Math.min(2, pad),
    minGap = Math.min(2, gap);
  const minSpace = minPad * 2 + minGap * 4;
  const fullSpace = pad * 2 + gap * 4 + rail - railMin;
  const available = Math.max(1, slotHeight - n("channel-border-width") - 1);
  const scale = Math.min(1, available / (fixed + minSpace));
  const space = fullSpace === minSpace ? 1 : Math.max(0, Math.min(1, (available - fixed - minSpace) / (fullSpace - minSpace)));
  const px = (value: number) => `${value * scale}px`;
  return {
    "--fit-channel-padding": px(minPad + (pad - minPad) * space),
    "--fit-channel-gap": px(minGap + (gap - minGap) * space),
    "--fit-head-height": px(head),
    "--fit-letter-size": px(n("channel-letter-size")),
    "--fit-status-height": px(status),
    "--fit-status-size": px(n("status-size")),
    "--fit-clip-size": px(n("clip-size")),
    "--fit-time-size": px(n("time-size")),
    "--fit-time-label-size": px(n("time-label-size")),
    "--fit-time-padding-y": px(n("time-padding-y")),
    "--fit-time-border-width": px(1),
    "--fit-slider-area-height": px(railMin + (rail - railMin) * space),
    "--fit-slider-height": px(n("slider-height")),
    "--fit-slider-thumb-size": px(n("slider-thumb-size")),
    "--fit-button-height": px(n("button-height")),
    "--fit-button-icon-size": px(17)
  };
}
