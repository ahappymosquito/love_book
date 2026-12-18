// Validate each companion's real bounds across a full turn without creating a browser or graphics context.
import { Box3, Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { disposePet, makePet, stageSize } from "./huapet-model";

describe("HuaPet 选角舞台", () => {
  for (const pet of ["lulu", "lumei"] as const) {
    it(`${pet} has a solid, finite mesh and fits both mobile stages through a full rotation`, () => {
      const model = makePet(pet);
      expect(model.children).toHaveLength(2);
      for (const child of model.children) {
        expect(child).toBeInstanceOf(Mesh);
        const mesh = child as Mesh;
        expect(mesh.geometry.attributes.position.count).toBeGreaterThan(2000);
        expect(mesh.geometry.attributes.color.count).toBe(mesh.geometry.attributes.position.count);
      }
      const bounds = new Box3().setFromObject(model, true);
      const size = bounds.getSize(new Vector3());
      expect(size.x).toBeGreaterThan(2.9);
      expect(size.y).toBeGreaterThan(4.75);
      expect(size.z).toBeGreaterThan(2.4);
      for (let i = 0; i < 8; i++) {
        model.rotation.y = i * Math.PI / 4;
        const rotated = new Box3().setFromObject(model, true);
        for (const [w, h] of [[430, 932], [407, 885], [932, 430], [885, 407]]) {
          const stage = stageSize(w - 64, Math.min(480, Math.max(256, h * .4)));
          expect(Math.max(Math.abs(rotated.min.x), rotated.max.x) * 2).toBeLessThan(stage.width);
          expect(rotated.max.y - 2.48 + .1).toBeLessThan(stage.height / 2);
          expect(2.48 - rotated.min.y + .1).toBeLessThan(stage.height / 2);
        }
      }
      disposePet(model);
    });
  }
});
