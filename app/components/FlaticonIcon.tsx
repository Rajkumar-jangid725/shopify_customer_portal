import React from "react";
import { normalizeFlaticonIcon, DEFAULT_FLATICON_ICON } from "../utils/flaticon";

export interface FlaticonIconProps {
  name?: string | null;
  fallback?: string;
  size?: number | string;
  color?: string;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}

/**
 * Renders a Flaticon UIcons (`fi fi-rr-*`) icon with crisp vertical alignment.
 * Automatically converts any legacy emoji value into its Flaticon equivalent.
 */
export function FlaticonIcon({
  name,
  fallback = DEFAULT_FLATICON_ICON,
  size,
  color,
  className,
  style,
  title,
}: FlaticonIconProps) {
  const iconClass = normalizeFlaticonIcon(name, fallback);
  const mergedStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    lineHeight: 1,
    verticalAlign: "middle",
    fontStyle: "normal",
    fontWeight: 400,
    ...(size !== undefined ? { fontSize: typeof size === "number" ? `${size}px` : size } : {}),
    ...(color ? { color } : {}),
    ...style,
  };

  return (
    <i
      className={`fi ${iconClass}${className ? ` ${className}` : ""}`}
      style={mergedStyle}
      aria-hidden={title ? undefined : true}
      title={title}
    />
  );
}
