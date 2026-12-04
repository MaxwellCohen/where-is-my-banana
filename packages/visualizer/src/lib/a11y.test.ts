import type { KeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { buttonProps } from "./a11y";

const key = (k: string) => ({ key: k, preventDefault: vi.fn() }) as unknown as KeyboardEvent;

describe("buttonProps", () => {
  it("activates on Enter and Space", () => {
    const onActivate = vi.fn();
    const props = buttonProps("Zoom", onActivate);
    expect(props).toMatchObject({ tabIndex: 0, role: "button", "aria-label": "Zoom" });
    props.onKeyDown(key("Enter"));
    props.onKeyDown(key(" "));
    props.onKeyDown(key("Tab"));
    expect(onActivate).toHaveBeenCalledTimes(2);
  });
});
