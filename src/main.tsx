import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
// theme.css is compiled separately to app.css (Tailwind CLI) and linked in index.html;
// importing it here makes bun emit a second bundle with the same output path.
const qc = new QueryClient();
createRoot(document.getElementById("root")!).render(
  <StrictMode><QueryClientProvider client={qc}><App /></QueryClientProvider></StrictMode>
);
