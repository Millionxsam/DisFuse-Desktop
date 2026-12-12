import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";

import "@site/components/fontawesome/css/all.css";
import { applyStoredSiteTheme } from "@site/functions/siteTheme.js";

import App from "./App.jsx";
import "./desktop.css";

/* Before the first render, so the page never flashes the default colours. */
applyStoredSiteTheme();

document.documentElement.classList.add("df-desktop", `df-desktop--${window.disfuse?.platform ?? "web"}`);

ReactDOM.createRoot(document.getElementById("root")).render(
  <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <HelmetProvider>
      <App />
    </HelmetProvider>
  </BrowserRouter>,
);
