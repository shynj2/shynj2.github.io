import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Request optional web fonts only after the app starts; a stalled font connection
// must never delay execution of the portfolio bundle.
const fonts = document.createElement("link");
fonts.rel = "stylesheet";
fonts.href = "https://fonts.googleapis.com/css2?family=Cinzel:wght@400..900&family=Cinzel+Decorative:wght@400;700;900&family=Inter:wght@300..800&family=JetBrains+Mono:wght@300..600&family=Noto+Sans+Runic&family=Share+Tech+Mono&family=Silkscreen&family=Vazirmatn:wght@300..900&family=Zen+Antique&display=swap";
document.head.appendChild(fonts);
