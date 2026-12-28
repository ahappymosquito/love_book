// 在真实书页上绘制卷起的纸背、弧面光照和投影。只裁切原有正文，不复制文字、照片或交互控件。
import { curlProfile } from "./paper-curl";

type Profile = ReturnType<typeof curlProfile>;
type Row = Profile[number];

/** 在各截面的相同位置连线，让投影和高光沿着弯曲的纸边分布。 */
function contour(rows: Profile, x: (row: Row) => number) {
  const path = new Path2D();
  for (const r of rows) path.lineTo(x(r), r.y);
  return path;
}

function flap(rows: Profile) {
  const top = rows[0];
  const bottom = rows[rows.length - 1];
  const path = contour(rows, r => r.ridge);
  path.quadraticCurveTo(bottom.tip, bottom.y, bottom.tip, bottom.tipY);
  for (let i = rows.length - 2; i >= 0; i--) path.lineTo(rows[i].tip, rows[i].tipY);
  path.quadraticCurveTo(top.tip, top.y, top.ridge, top.y);
  path.closePath();
  return path;
}

export function createCurlPainter(canvas: HTMLCanvasElement, front: HTMLElement, left: boolean) {
  const ctx = canvas.getContext("2d");
  const width = front.offsetWidth;
  const height = front.offsetHeight;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const paper = getComputedStyle(front).backgroundColor;
  const ink = getComputedStyle(canvas).color;
  if (ctx) {
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    ctx.setTransform(left ? -scale : scale, 0, 0, scale, left ? width * scale : 0, 0);
  }

  return (progress: number, grip: number) => {
    const rows = curlProfile(progress, grip, width, height);
    const spine = left ? "100%" : "0";
    const edge = rows.map(r => `${left ? width - r.ridge : r.ridge}px ${r.y}px`);
    front.style.clipPath = `polygon(${spine} 0,${edge.join(",")},${spine} 100%)`;
    if (!ctx) return;
    canvas.hidden = false;
    ctx.clearRect(0, 0, width, height);
    const ridge = contour(rows, r => r.ridge);
    const back = flap(rows);
    const strength = Math.min(1, progress * 12, (1 - progress) * 12);

    // 卷边在下一页上投下渐淡的阴影，半径越大，投影越宽。
    ctx.fillStyle = ink;
    const shadow = new Path2D(ridge);
    shadow.lineTo(width, height);
    shadow.lineTo(width, 0);
    ctx.save();
    ctx.clip(shadow);
    for (let i = 1; i <= 28; i++) {
      const shade = contour(rows, r => r.ridge + (4 + r.radius * 1.3) * (i / 28) ** 1.65);
      shade.lineTo(0, height);
      shade.lineTo(0, 0);
      ctx.globalAlpha = 0.012 * strength;
      ctx.fill(shade);
    }
    ctx.restore();

    const face = new Path2D(ridge);
    face.lineTo(0, height);
    face.lineTo(0, 0);
    ctx.save();
    ctx.clip(face);
    ctx.shadowColor = "rgba(45, 24, 17, 0.28)";
    ctx.shadowOffsetX = (left ? 1 : -1) * 5 * scale * strength;
    ctx.shadowBlur = 16 * scale * strength;
    ctx.fillStyle = paper;
    ctx.fill(back);
    ctx.restore();

    ctx.save();
    ctx.clip(back);
    // 透过纸背隐约可见的横纹随纸面弯曲。
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.085;
    ctx.lineWidth = 0.8;
    for (const r of rows.slice(1, -1)) {
      ctx.beginPath();
      ctx.moveTo(r.ridge, r.y);
      ctx.quadraticCurveTo(r.tip, r.y, r.tip, r.tipY);
      ctx.stroke();
    }
    ctx.restore();

    // 受光面靠内，掠射角处最暗。曲面上的每条等光线跟随截面变化。
    ctx.save();
    ctx.clip(face);
    for (let i = 1; i <= 20; i++) {
      const u = i / 20;
      const band = contour(rows, r => r.ridge - r.radius * u * u * 1.25);
      band.lineTo(width, height);
      band.lineTo(width, 0);
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.022 * strength;
      ctx.fill(band);
    }
    ctx.clip(back);
    ctx.globalAlpha = 0.045 * strength;
    ctx.strokeStyle = "white";
    for (let i = 1; i <= 6; i++) {
      ctx.lineWidth = i * width * 0.017;
      ctx.stroke(contour(rows, r => r.ridge - r.radius * 1.38));
    }
    ctx.globalAlpha = 0.25 * strength;
    ctx.lineWidth = 1.5;
    ctx.stroke(back);
    ctx.restore();
  };
}
