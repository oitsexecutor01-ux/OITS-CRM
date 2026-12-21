/// <reference types="vite/client" />
import React, { Suspense } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ConnectionBoundary } from "@/components/ConnectionBoundary";
import { ReloadAnimation } from "@/components/ReloadAnimation";
import { RegisterServiceWorker } from "@/components/Pwa";
import { LogoLoader } from "@/components/LogoLoader";
import { installApiTransport } from "./api";
import { Routes } from "./routes";
import "@/app/globals.css";
import "@/app/color-themes.css";
import "../../public/offline.css";
import "./fonts.css";
installApiTransport();
createRoot(document.getElementById("root")!).render(<><RegisterServiceWorker /><ThemeProvider><ConnectionBoundary><ReloadAnimation><Suspense fallback={<LogoLoader fullScreen />}><Routes /></Suspense></ReloadAnimation></ConnectionBoundary></ThemeProvider></>);
