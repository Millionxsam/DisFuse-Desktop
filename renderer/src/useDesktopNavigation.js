import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

/** Lets the main process (tray, menu, notifications) open a page in this window. */
export default function useDesktopNavigation() {
  const navigate = useNavigate();
  useEffect(() => window.disfuse?.onNavigate((route) => typeof route === "string" && route.startsWith("/") && navigate(route)), [navigate]);
}
