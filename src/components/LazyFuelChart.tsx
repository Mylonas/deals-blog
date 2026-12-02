"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";

// recharts is heavy: only load it once the chart area nears the viewport.
const FuelChart = dynamic(() => import("./FuelChart"), { ssr: false });

export default function LazyFuelChart(props: { history: any[]; lang?: "en" | "el" | "ru" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setShow(true); return; }
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { setShow(true); io.disconnect(); }
    }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return <div ref={ref} style={show ? undefined : { minHeight: 480 }}>{show && <FuelChart {...props} />}</div>;
}
