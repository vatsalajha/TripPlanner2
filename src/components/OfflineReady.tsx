"use client";
import { useEffect } from "react";

/** Registers the worker that keeps the last trips readable without a signal. */
export function OfflineReady() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
