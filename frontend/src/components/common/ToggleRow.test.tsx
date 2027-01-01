// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ToggleRow } from "./ToggleRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("switches once per tap, on its name as well as on the switch", () => {
  const onChange = vi.fn();
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  act(() => root.render(<ToggleRow label="Ik rijd ook terug" checked={false} onChange={onChange} />));
  const name = [...box.querySelectorAll("span")].find((s) => s.id)!;
  act(() => name.click());
  expect(onChange).toHaveBeenCalledTimes(1);
  act(() => box.querySelector("button")!.click());
  expect(onChange).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
});
