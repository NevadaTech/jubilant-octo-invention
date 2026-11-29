import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

const useProductImageSpy = vi.fn();
let mockImageData: { kind: "remote"; src: string } | undefined;

vi.mock("@/modules/inventory/presentation/hooks/use-products", () => ({
  useProductImage: (productId: string, enabled: boolean) => {
    useProductImageSpy(productId, enabled);
    return { data: enabled ? mockImageData : undefined };
  },
}));

import { ProductImageHoverPreview } from "@/modules/inventory/presentation/components/products/product-image-hover-preview";

function renderPreview(imageUrl: string | null) {
  render(
    <ProductImageHoverPreview
      productId="p-1"
      productName="Casco SMK"
      imageUrl={imageUrl}
    >
      <a href="/dashboard/inventory/products/p-1">Casco SMK</a>
    </ProductImageHoverPreview>,
  );
  return screen.getByRole("link", { name: "Casco SMK" });
}

describe("ProductImageHoverPreview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockImageData = { kind: "remote", src: "https://cdn.test/p-1.jpg" };
  });

  it("Given: a product with image When: rendering without hover Then: the image is not requested", () => {
    renderPreview("/products/p-1/image");

    expect(useProductImageSpy).toHaveBeenCalled();
    expect(useProductImageSpy).not.toHaveBeenCalledWith("p-1", true);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("Given: a product with image When: hovering its name Then: the image is requested and shown with alt text", () => {
    const link = renderPreview("/products/p-1/image");

    fireEvent.mouseEnter(link);

    expect(useProductImageSpy).toHaveBeenLastCalledWith("p-1", true);
    const img = screen.getByRole("img");
    expect(img).toHaveAttribute("src", "https://cdn.test/p-1.jpg");
    expect(img).toHaveAttribute("alt", 'alt:{"name":"Casco SMK"}');
  });

  it("Given: an open preview When: the pointer leaves Then: the preview closes", () => {
    const link = renderPreview("/products/p-1/image");
    fireEvent.mouseEnter(link);

    fireEvent.mouseLeave(link);

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("Given: keyboard navigation When: the name gets focus Then: the preview opens, and closes on blur", () => {
    const link = renderPreview("/products/p-1/image");

    fireEvent.focus(link);
    expect(screen.getByRole("img")).toBeInTheDocument();

    fireEvent.blur(link);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("Given: the image is still loading When: hovering Then: a skeleton is shown", () => {
    mockImageData = undefined;
    const link = renderPreview("/products/p-1/image");

    fireEvent.mouseEnter(link);

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(
      screen.getByTestId("product-image-preview-skeleton"),
    ).toBeInTheDocument();
  });

  it("Given: a product without image When: hovering Then: no preview opens and nothing is requested", () => {
    const link = renderPreview(null);

    fireEvent.mouseEnter(link);

    expect(useProductImageSpy).not.toHaveBeenCalledWith("p-1", true);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("product-image-preview-skeleton"),
    ).not.toBeInTheDocument();
  });
});
