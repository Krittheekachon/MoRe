"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ImageIcon, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import "./exercise-media.css";

const ZOOM_STEPS = [1, 1.5, 2, 2.5] as const;

export function resolveExerciseMediaSrc(mediaKey?: string | null): string | null {
  const value = mediaKey?.trim();
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.toString();
  } catch {
    return null;
  }
  return null;
}

export function ExerciseMedia({
  mediaKey,
  name,
  variant = "card",
  zoomable = false,
}: {
  mediaKey?: string | null;
  name: string;
  variant?: "card" | "compact" | "hero" | "guide";
  zoomable?: boolean;
}) {
  const src = resolveExerciseMediaSrc(mediaKey);
  const [failed, setFailed] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();

  const showImage = Boolean(src) && !failed;
  const showLabel = variant === "card" || variant === "guide";
  const canZoom = zoomable && showImage;
  const isDefaultPreview = Boolean(src && src.startsWith("/images/exercises/"));
  const zoom = ZOOM_STEPS[zoomIndex];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      setZoomIndex(0);
      dialog.returnValue = "";
    };
    dialog.addEventListener("close", onClose);
    return () => dialog.removeEventListener("close", onClose);
  }, []);

  function openLightbox() {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    setZoomIndex(0);
    dialog.showModal();
  }

  function isOutsideDialog(e: React.PointerEvent<HTMLDialogElement>) {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDialogElement>) {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    pressedOutsideRef.current = isOutsideDialog(e);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDialogElement>) {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    if (pressedOutsideRef.current && isOutsideDialog(e)) {
      dialogRef.current?.close();
    }
    pressedOutsideRef.current = false;
  }

  return (
    <>
      <div className="ex-media" data-variant={variant} data-empty={!showImage} data-zoomable={canZoom || undefined}>
        {showImage ? (
          canZoom ? (
            <button
              type="button"
              className="ex-media-zoom-trigger"
              onClick={openLightbox}
              aria-label={`ขยายดูภาพท่าฝึก ${name}`}
              title="กดเพื่อขยายดูภาพ"
            >
              <img
                src={src!}
                alt={`ภาพประกอบท่าฝึก ${name}`}
                className="ex-media-img"
                loading={variant === "hero" || variant === "guide" ? "eager" : "lazy"}
                decoding="async"
                onError={() => setFailed(true)}
              />
              <span className="ex-media-zoom-chip" aria-hidden="true">
                <ZoomIn size={variant === "hero" ? 13 : 15} strokeWidth={2.2} />
                {variant === "guide" && <span>ขยายภาพ</span>}
              </span>
            </button>
          ) : (
            <img
              src={src!}
              alt={`ภาพประกอบท่าฝึก ${name}`}
              className="ex-media-img"
              loading={variant === "hero" || variant === "guide" ? "eager" : "lazy"}
              decoding="async"
              onError={() => setFailed(true)}
            />
          )
        ) : (
          <div className="ex-media-placeholder" aria-hidden="true">
            <ImageIcon size={variant === "compact" ? 18 : 26} strokeWidth={1.75} />
            {showLabel && <span>รอภาพประกอบจากทีมรักษา</span>}
          </div>
        )}
      </div>

      {canZoom && (
        <dialog
          ref={dialogRef}
          className="ex-lightbox"
          aria-labelledby={titleId}
          {...({ closedby: "any" } as Record<string, string>)}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
        >
          <div className="ex-lightbox-bar">
            <div className="ex-lightbox-heading">
              <h1 id={titleId}>{name}</h1>
              {isDefaultPreview && (
                <span className="ex-lightbox-preview-tag">ภาพตัวอย่างเริ่มต้น</span>
              )}
            </div>

            <div className="ex-lightbox-controls">
              <div className="ex-lightbox-zoom-group" role="group" aria-label="ปรับขนาดภาพ">
                <button
                  type="button"
                  className="ex-lightbox-btn"
                  aria-label="ซูมออก"
                  title="ซูมออก"
                  disabled={zoomIndex === 0}
                  onClick={() => setZoomIndex(i => Math.max(0, i - 1))}
                >
                  <ZoomOut size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ex-lightbox-pct"
                  aria-label={`ขนาดภาพปัจจุบัน ${Math.round(zoom * 100)} เปอร์เซ็นต์ กดเพื่อรีเซ็ต`}
                  title="รีเซ็ตขนาด 100%"
                  onClick={() => setZoomIndex(0)}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  className="ex-lightbox-btn"
                  aria-label="ซูมเข้า"
                  title="ซูมเข้า"
                  disabled={zoomIndex === ZOOM_STEPS.length - 1}
                  onClick={() => setZoomIndex(i => Math.min(ZOOM_STEPS.length - 1, i + 1))}
                >
                  <ZoomIn size={17} aria-hidden="true" />
                </button>
                {zoomIndex > 0 && (
                  <button
                    type="button"
                    className="ex-lightbox-btn"
                    aria-label="รีเซ็ตขนาดภาพ"
                    title="รีเซ็ต 100%"
                    onClick={() => setZoomIndex(0)}
                  >
                    <RotateCcw size={16} aria-hidden="true" />
                  </button>
                )}
              </div>

              <form method="dialog">
                <button
                  type="submit"
                  className="ex-lightbox-close"
                  aria-label="ปิดหน้าต่างขยายภาพ"
                  autoFocus
                >
                  <X size={18} aria-hidden="true" />
                  <span>ปิด</span>
                </button>
              </form>
            </div>
          </div>

          <div className="ex-lightbox-stage" data-zoomed={zoom > 1 || undefined}>
            <img
              src={src!}
              alt={`ภาพขยายท่าฝึก ${name}`}
              className="ex-lightbox-img"
              style={zoom > 1 ? { width: `${Math.round(zoom * 100)}%` } : undefined}
              onClick={() => setZoomIndex(i => (i === 0 ? 1 : 0))}
            />
          </div>

          <p className="ex-lightbox-hint">
            {zoom > 1
              ? "เลื่อนดูรายละเอียดภาพ หรือกดที่ภาพเพื่อกลับขนาดปกติ"
              : "กดที่ภาพหรือปุ่ม + เพื่อซูมเข้า · กด Esc หรือพื้นที่นอกกรอบเพื่อปิด"}
          </p>
        </dialog>
      )}
    </>
  );
}
