"use client";

import { cn } from "@/lib/utils";
import { motion } from "motion/react";
import type { CSSProperties } from "react";
import { memo, useMemo } from "react";

// Motion components are created once at module level (react-hooks/static-components).
const MOTION_ELEMENTS = {
  p: motion.p,
  span: motion.span,
  div: motion.div,
} as const;

export interface TextShimmerProps {
  children: string;
  as?: keyof typeof MOTION_ELEMENTS;
  className?: string;
  duration?: number;
  spread?: number;
}

const ShimmerComponent = ({
  children,
  as = "p",
  className,
  duration = 2,
  spread = 2,
}: TextShimmerProps) => {
  const dynamicSpread = useMemo(
    () => (children?.length ?? 0) * spread,
    [children, spread]
  );

  const props = {
    animate: { backgroundPosition: "0% center" },
    className: cn(
      "relative inline-block bg-[length:250%_100%,auto] bg-clip-text text-transparent",
      "[--bg:linear-gradient(90deg,#0000_calc(50%-var(--spread)),var(--color-background),#0000_calc(50%+var(--spread)))] [background-repeat:no-repeat,padding-box]",
      className
    ),
    initial: { backgroundPosition: "100% center" },
    style: {
      "--spread": `${dynamicSpread}px`,
      backgroundImage:
        "var(--bg), linear-gradient(var(--color-muted-foreground), var(--color-muted-foreground))",
    } as CSSProperties,
    transition: {
      duration,
      ease: "linear" as const,
      repeat: Number.POSITIVE_INFINITY,
    },
  };

  if (as === "span") return <MOTION_ELEMENTS.span {...props}>{children}</MOTION_ELEMENTS.span>;
  if (as === "div") return <MOTION_ELEMENTS.div {...props}>{children}</MOTION_ELEMENTS.div>;
  return <MOTION_ELEMENTS.p {...props}>{children}</MOTION_ELEMENTS.p>;
};

export const Shimmer = memo(ShimmerComponent);
