// 将一张纸沿高度分成横截面，按平面、圆弧、切线三段投影。所有长度都以页宽为单位。
export function curlSection(progress: number, grip: number, y: number) {
  const p = Math.max(0, Math.min(1, progress));
  const distance = y - Math.max(0, Math.min(1, grip));
  // 靠近手指的一侧先卷起。两端收敛到同一平面，垂直拖动不会移动书脊。
  const pull = p - p * (1 - p) * distance * distance * 0.88;
  const flat = 1 - pull;
  const angle = Math.min(1, Math.sqrt(pull / 0.18)) * Math.PI * 0.89;
  const radius = Math.min(pull / (angle || 1), 0.115 * Math.sin(Math.PI * pull));
  const tail = Math.max(0, pull - radius * angle);
  const tip = flat + radius * Math.sin(angle) + tail * Math.cos(angle);
  const height = radius * (1 - Math.cos(angle)) + tail * Math.sin(angle);
  const ridge = angle < Math.PI / 2 ? tip : flat + radius;
  return { flat, radius, angle, tail, ridge, tip, height };
}

/** 纸边朝手指收拢，投影的自由边沿切线伸出。回翻使用相同曲面逆向展开。 */
export function curlProfile(progress: number, grip: number, width: number, height: number) {
  const rows = 20;
  return Array.from({ length: rows + 1 }, (_, index) => {
    const y = index / rows;
    const section = curlSection(progress, grip, y);
    const lift = section.height * width;
    return {
      y: y * height,
      ridge: section.ridge * width,
      radius: section.radius * width,
      tip: section.tip * width,
      tipY: y * height + (grip - y) * lift * 0.55,
    };
  });
}

/** 当前纸面先卷到书脊，对开另一面再展开。单页向后翻时直接展开前一张纸。 */
export function curlPhase(side: "single" | "left" | "right", incoming: boolean, progress: number) {
  const p = side === "single" ? progress : Math.min(1, Math.max(0, progress * 2 - (incoming ? 1 : 0)));
  return incoming ? 1 - p : p;
}
