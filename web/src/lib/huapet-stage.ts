// Demand-rendered, orthographic HuaPet turntable. Release GPU resources and pointer listeners on switch or unmount.
import * as T from "three";
import { disposePet, makePet, stageSize, type Pet } from "./huapet-model";

export function mountPet(canvas: HTMLCanvasElement, pet: Pet, onLost: () => void) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-2, 2, 2.65, -2.65, .1, 50);
  camera.position.set(0, 3.04, 10);
  camera.lookAt(0, 2.48, 0);
  const model = makePet(pet);
  model.rotation.y = pet === "lulu" ? -.24 : .14;
  const key = new T.DirectionalLight(0xfff3e0, 1.85);
  key.position.set(-4, 6, 5);
  const rim = new T.DirectionalLight(0xffebde, 2.35);
  rim.position.set(3, 4, -4);
  scene.add(model, new T.HemisphereLight(0xfff9f2, 0xffd9bd, 1.62), key, rim);
  const render = () => renderer.render(scene, camera);
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const { width, height } = stageSize(w, h);
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.bottom = -height / 2;
    camera.top = height / 2;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    render();
  }
  function rotate(angle: number) {
    model.rotation.y += angle;
    render();
  }
  let drag: { pointer: number; x: number } | null = null;
  function start(e: PointerEvent) {
    if (drag || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { pointer: e.pointerId, x: e.clientX };
  }
  function move(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    rotate((e.clientX - drag.x) * Math.PI * 2 / canvas.clientWidth);
    drag.x = e.clientX;
  }
  function stop() { drag = null; }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  canvas.addEventListener("pointerdown", start);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("lostpointercapture", stop);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", resize);
  resize();
  return {
    rotate,
    dispose() {
      observer.disconnect();
      canvas.removeEventListener("pointerdown", start);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("lostpointercapture", stop);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", resize);
      disposePet(model);
      renderer.dispose();
    },
  };
}
