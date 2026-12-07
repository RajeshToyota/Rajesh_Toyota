import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ADMIN_BASE, isAdminPath } from "./base";
import "./index.css";

// One build serves two apps (as on techwheels.in):
//   rajeshmotors.in/          the customer-facing website (src/site)
//   rajeshmotors.in/admin/…   the staff app (src/App.tsx), whose routes are written without /admin
// Each is a separate bundle, so customers never download the staff app and vice versa.
const StaffApp = lazy(() => import("./App"));
const PublicSite = lazy(() => import("./site/PublicSite"));

const admin = isAdminPath(window.location.pathname);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter basename={admin ? ADMIN_BASE : undefined}>
      <Suspense fallback={null}>{admin ? <StaffApp /> : <PublicSite />}</Suspense>
    </BrowserRouter>
  </StrictMode>,
);
