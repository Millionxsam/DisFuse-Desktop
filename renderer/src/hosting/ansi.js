/* Turns a line with ANSI colour codes (chalk, discord.js warnings, npm)
   into styled segments. Only SGR codes; anything else is dropped. */

const BASIC = ["#1e1f22", "#f2545b", "#35d0a0", "#f5c451", "#4fa8ff", "#c77dff", "#3dd6e0", "#dfe3ea"];
const BRIGHT = ["#6b7280", "#ff7b81", "#5ef0bd", "#ffe08a", "#7cc1ff", "#dba8ff", "#7ff0f6", "#ffffff"];

function color256(n) {
  if (n < 8) return BASIC[n];
  if (n < 16) return BRIGHT[n - 8];
  if (n >= 232) {
    const v = 8 + (n - 232) * 10;
    return `rgb(${v},${v},${v})`;
  }
  const i = n - 16;
  const c = (x) => (x ? 55 + x * 40 : 0);
  return `rgb(${c(Math.floor(i / 36))},${c(Math.floor((i % 36) / 6))},${c(i % 6)})`;
}

// eslint-disable-next-line no-control-regex
const PATTERN = /\x1b\[([0-9;]*)([A-Za-z])/g;

export function parseAnsi(text) {
  const segments = [];
  let style = {};
  let last = 0;
  let match;
  PATTERN.lastIndex = 0;

  while ((match = PATTERN.exec(text))) {
    if (match.index > last) segments.push({ text: text.slice(last, match.index), style });
    last = PATTERN.lastIndex;
    if (match[2] !== "m") continue;

    const codes = match[1] === "" ? [0] : match[1].split(";").map(Number);
    style = { ...style };
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0) style = {};
      else if (c === 1) style.fontWeight = 700;
      else if (c === 2) style.opacity = 0.7;
      else if (c === 3) style.fontStyle = "italic";
      else if (c === 4) style.textDecoration = "underline";
      else if (c === 22) delete style.fontWeight, delete style.opacity;
      else if (c === 23) delete style.fontStyle;
      else if (c === 24) delete style.textDecoration;
      else if (c >= 30 && c <= 37) style.color = BASIC[c - 30];
      else if (c >= 90 && c <= 97) style.color = BRIGHT[c - 90];
      else if (c === 39) delete style.color;
      else if (c >= 40 && c <= 47) style.background = BASIC[c - 40];
      else if (c >= 100 && c <= 107) style.background = BRIGHT[c - 100];
      else if (c === 49) delete style.background;
      else if ((c === 38 || c === 48) && codes[i + 1] === 5) {
        style[c === 38 ? "color" : "background"] = color256(codes[i + 2] ?? 0);
        i += 2;
      } else if ((c === 38 || c === 48) && codes[i + 1] === 2) {
        style[c === 38 ? "color" : "background"] = `rgb(${codes[i + 2] ?? 0},${codes[i + 3] ?? 0},${codes[i + 4] ?? 0})`;
        i += 4;
      }
    }
  }
  if (last < text.length) segments.push({ text: text.slice(last), style });
  return segments;
}

export const stripAnsi = (text) => text.replace(PATTERN, "");
