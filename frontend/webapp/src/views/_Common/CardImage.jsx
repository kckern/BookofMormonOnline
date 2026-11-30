import { useEffect } from "react";
import useCardImage from "./useCardImage";
import "./CardImage.css";

/**
 * The picture area of an index card (People / Places / Matters). Holds a
 * neutral placeholder tone until its artwork is near the screen and decoded,
 * then shows the finished picture (see useCardImage). `onFail` lets a caller
 * swap in its own fallback. `bodyClass` defaults to reactstrap CardBody's
 * class so the existing card CSS keeps applying.
 */
export default function CardImage({ src, className = "", bodyClass = "card-body", onFail, children, style }) {
  const { ref, loaded, failed, style: bg } = useCardImage(src);
  useEffect(() => {
    if (failed && onFail) onFail();
  }, [failed]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      ref={ref}
      className={`${bodyClass} ${className} cardImage${loaded ? " is-loaded" : ""}`.trim()}
      style={bg ? { ...style, ...bg } : style}
    >
      {children}
    </div>
  );
}
