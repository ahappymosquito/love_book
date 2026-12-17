// 验证三种手账导出共用的缺图提示与分卷、文件大小提示可同时显示。
import { expect, it } from "vitest";
import { exportWarning } from "./journal-export";

it("reports missing photos without losing other export warnings", () => {
  expect(exportWarning(0)).toBeUndefined();
  expect(exportWarning(0, "文件较大")).toBe("文件较大");
  expect(exportWarning(2)).toContain("2 张照片");
  expect(exportWarning(1, "分为两张")).toMatch(/1 张照片.*分为两张/);
});
