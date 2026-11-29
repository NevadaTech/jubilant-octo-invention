"use client";

import { useCallback, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { productImageViewSrc } from "@/modules/inventory/application/ports/product.repository.port";
import { useProductImage } from "@/modules/inventory/presentation/hooks/use-products";
import { useObjectUrl } from "./product-reference-photo";

/** Preview square (160 px) plus its padding and the gap to the trigger. */
const PREVIEW_SIZE = 160;
const PREVIEW_BOX = PREVIEW_SIZE + 10;
const GAP = 8;

interface ProductImageHoverPreviewProps {
  productId: string;
  productName: string;
  imageUrl?: string | null;
  children: ReactNode;
}

/**
 * Floating thumbnail of the product's reference image while the pointer is over
 * (or the keyboard focus is on) `children`. The image is requested only when
 * the preview opens, never when the list renders: one request per hovered
 * product, then served from the React Query cache.
 */
export function ProductImageHoverPreview({
  productId,
  productName,
  imageUrl,
  children,
}: ProductImageHoverPreviewProps) {
  const t = useTranslations("inventory.products.photo");
  const hasImage = Boolean(imageUrl);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const open = hasImage && anchor !== null;

  const image = useProductImage(productId, open);
  const blobUrl = useObjectUrl(
    image.data?.kind === "inline" ? image.data.blob : null,
  );
  const src = productImageViewSrc(image.data, blobUrl);

  const show = useCallback(
    (event: { currentTarget: Element }) => {
      if (hasImage) setAnchor(event.currentTarget.getBoundingClientRect());
    },
    [hasImage],
  );
  const hide = useCallback(() => setAnchor(null), []);

  return (
    <span
      className="inline-block"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {open &&
        createPortal(
          <div
            className="pointer-events-none fixed z-50 rounded-lg border border-border bg-popover p-1 shadow-md"
            style={previewPosition(anchor)}
          >
            {src ? (
              // The bytes may come from an authenticated blob URL, so the image optimizer cannot fetch them.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt={t("alt", { name: productName })}
                width={PREVIEW_SIZE}
                height={PREVIEW_SIZE}
                className="h-40 w-40 rounded-md object-cover"
              />
            ) : (
              <div
                data-testid="product-image-preview-skeleton"
                aria-hidden="true"
                className="h-40 w-40 animate-pulse rounded-md bg-muted"
              />
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}

/** Right of the trigger, kept inside the viewport (flips left, clamps top). */
function previewPosition(anchor: DOMRect): { top: number; left: number } {
  const fitsRight = anchor.right + GAP + PREVIEW_BOX <= window.innerWidth;
  const left = fitsRight
    ? anchor.right + GAP
    : Math.max(anchor.left - GAP - PREVIEW_BOX, GAP);
  const top = Math.min(
    Math.max(anchor.top, GAP),
    Math.max(window.innerHeight - PREVIEW_BOX - GAP, GAP),
  );
  return { top, left };
}
