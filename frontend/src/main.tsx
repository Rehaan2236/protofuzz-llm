import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { ToastProvider } from "./components/feedback";
import { AppProvider } from "./lib/AppContext";
import "./index.css";
import Overview from "./pages/Overview";
import Control from "./pages/Control";
import Monitor from "./pages/Monitor";
import Pipeline from "./pages/Pipeline";
import GrammarPage from "./pages/Grammar";
import Mutations from "./pages/Mutations";
import Evaluation from "./pages/Evaluation";
import Triage from "./pages/Triage";
import Reports from "./pages/Reports";
import NotFound from "./pages/NotFound";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AppProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Overview />} />
              <Route path="control" element={<Control />} />
              <Route path="monitor" element={<Monitor />} />
              <Route path="monitor/:runId" element={<Monitor />} />
              <Route path="pipeline" element={<Pipeline />} />
              <Route path="grammar" element={<GrammarPage />} />
              <Route path="mutations" element={<Mutations />} />
              <Route path="evaluation" element={<Evaluation />} />
              <Route path="triage" element={<Triage />} />
              <Route path="triage/:crashId" element={<Triage />} />
              <Route path="reports" element={<Reports />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </AppProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
