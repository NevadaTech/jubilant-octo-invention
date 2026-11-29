import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/ui/components/select";

function rect(top: number, bottom: number): DOMRect {
  return {
    top,
    bottom,
    left: 10,
    right: 210,
    width: 200,
    height: bottom - top,
    x: 10,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function renderSelect(onValueChange = vi.fn()) {
  render(
    <Select onValueChange={onValueChange}>
      <SelectTrigger>
        <SelectValue placeholder="Pick one" />
      </SelectTrigger>
      <SelectContent>
        {Array.from({ length: 40 }, (_, i) => (
          <SelectItem key={i} value={`v${i}`}>
            {`Option ${i}`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>,
  );
  return onValueChange;
}

function openAt(top: number, bottom: number) {
  const trigger = screen.getByRole("combobox");
  vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(rect(top, bottom));
  fireEvent.click(trigger);
  return screen.getByRole("listbox");
}

describe("Select", () => {
  const originalHeight = window.innerHeight;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: originalHeight,
    });
  });

  function setViewportHeight(height: number) {
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: height,
    });
  }

  it("Given: a trigger near the bottom with more room below When: opening Then: the panel height is limited to the space below", () => {
    setViewportHeight(500);
    renderSelect();

    const panel = openAt(220, 260);

    // 500 - 260 - 4 (gap) - 4 (viewport margin) = 232
    expect(panel.style.maxHeight).toBe("232px");
    expect(
      panel.style.getPropertyValue("--select-content-available-height"),
    ).toBe("232px");
    expect(panel.style.top).toBe("264px");
  });

  it("Given: a trigger at the bottom of the viewport When: opening Then: it opens above, limited to the space above", () => {
    setViewportHeight(500);
    renderSelect();

    const panel = openAt(300, 340);

    // above: 300 - 4 - 4 = 292 < 384
    expect(panel.style.maxHeight).toBe("292px");
    expect(
      panel.style.getPropertyValue("--select-content-available-height"),
    ).toBe("292px");
  });

  it("Given: a tall viewport When: opening Then: the panel keeps the 384px cap", () => {
    setViewportHeight(2000);
    renderSelect();

    const panel = openAt(100, 140);

    expect(panel.style.maxHeight).toBe("384px");
  });

  it("Given: an open panel When: the window is resized Then: the available height is recalculated", () => {
    setViewportHeight(2000);
    renderSelect();
    const panel = openAt(220, 260);
    expect(panel.style.maxHeight).toBe("384px");

    act(() => {
      setViewportHeight(500);
      window.dispatchEvent(new Event("resize"));
    });

    expect(screen.getByRole("listbox").style.maxHeight).toBe("232px");
  });

  it("Given: an open panel When: the page scrolls Then: the position is recalculated", () => {
    setViewportHeight(2000);
    renderSelect();
    const trigger = screen.getByRole("combobox");
    const spy = vi
      .spyOn(trigger, "getBoundingClientRect")
      .mockReturnValue(rect(100, 140));
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox").style.top).toBe("144px");

    spy.mockReturnValue(rect(50, 90));
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    expect(screen.getByRole("listbox").style.top).toBe("94px");
  });

  it("Given: fixed options When: choosing one Then: it still selects and closes", () => {
    setViewportHeight(800);
    const onValueChange = renderSelect();
    openAt(100, 140);

    fireEvent.click(screen.getByText("Option 39"));

    expect(onValueChange).toHaveBeenCalledWith("v39");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveTextContent("Option 39");
  });
});
