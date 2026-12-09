import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { PickingLinePhoto } from "@/modules/sales/presentation/components/picking-line-photo";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

const mockUseProductImage = vi.fn();

vi.mock("@/modules/inventory/presentation/hooks/use-products", () => ({
  useProductImage: (...args: unknown[]) => mockUseProductImage(...args),
}));

const { createObjectURL, revokeObjectURL } = URL;

describe("PickingLinePhoto", () => {
  beforeEach(() => {
    mockUseProductImage.mockReset();
  });

  afterEach(() => {
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  });

  it("Given: no image When: rendering Then: shows the noPhoto fallback and no img", () => {
    mockUseProductImage.mockReturnValue({ data: null });

    const { container } = render(
      <PickingLinePhoto productId="p-1" productName="Widget" size="thumb" />,
    );

    expect(screen.getByText("noPhoto")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("Given: a signed remote url When: rendering Then: renders a plain img with that exact src", () => {
    const signed = "https://ik.imagekit.io/acme/p-1.jpg?ik-s=abc&ik-t=1";
    mockUseProductImage.mockReturnValue({
      data: { kind: "remote", src: signed },
    });

    render(
      <PickingLinePhoto
        productId="p-1"
        productName="Widget"
        size="reference"
      />,
    );

    const img = screen.getByRole("img");
    expect(img.getAttribute("src")).toBe(signed);
    expect(img.getAttribute("alt")).toBe('alt:{"name":"Widget"}');
    expect(img.getAttribute("loading")).toBeNull();
    expect(screen.queryByText("noPhoto")).toBeNull();
  });

  it("Given: inline bytes When: rendering Then: renders the object URL and revokes it on unmount", () => {
    const blob = new Blob(["x"], { type: "image/png" });
    const create = vi.fn(() => "blob:picking-1");
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    mockUseProductImage.mockReturnValue({ data: { kind: "inline", blob } });

    const { unmount } = render(
      <PickingLinePhoto productId="p-1" productName="Widget" size="thumb" />,
    );

    expect(screen.getByRole("img").getAttribute("src")).toBe("blob:picking-1");
    expect(create).toHaveBeenCalledWith(blob);

    unmount();
    expect(revoke).toHaveBeenCalledWith("blob:picking-1");
  });
});
