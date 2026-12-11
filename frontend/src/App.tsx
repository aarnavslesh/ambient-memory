import { BrowserRouter, Routes, Route } from "react-router";
import { useEffect } from "react";
import { BackendProvider } from "@/ambient/use-backend";
import { Toaster } from "@/components/ui/sonner";
import { AppShell } from "@/components/AppShell";
import { FindHome } from "@/pages/FindHome";
import { FindResult } from "@/pages/FindResult";
import { FindHistory } from "@/pages/FindHistory";
import { Objects } from "@/pages/Objects";
import { ObjectPhotos } from "@/pages/ObjectPhotos";
import { Dashboard } from "@/pages/Dashboard";
import { Catalog } from "@/pages/Catalog";
import { Diary } from "@/pages/Diary";
import { Zones } from "@/pages/Zones";
import { Hotzones } from "@/pages/Hotzones";
import { Corrections } from "@/pages/Corrections";

export function App() {
  useEffect(() => {
    const updateRoute = () => {
      const pathname = window.location.pathname;
      const routeName = pathname === "/" || pathname.startsWith("/find") ? "find" : pathname.split("/")[1] || "find";
      document.documentElement.dataset.route = routeName;
    };
    updateRoute();
    const handlePop = () => updateRoute();
    window.addEventListener("popstate", handlePop);
    return () => window.removeEventListener("popstate", handlePop);
  }, []);
  return (
    <BrowserRouter>
      <BackendProvider>
        <Toaster
          position="top-right"
          className="toast"
          toastOptions={{
            classNames: {
              toast: "toast",
            },
          }}
        />
        <Routes>
          <Route element={<AppShell />} path="/">
            <Route index element={<FindHome />} />
            <Route path="find/:label" element={<FindResult />} />
            <Route path="find/:label/history" element={<FindHistory />} />
            <Route path="objects" element={<Objects />} />
            <Route path="photos/:label" element={<ObjectPhotos />} />
            <Route path="live" element={<Dashboard />} />
            <Route path="catalog" element={<Catalog />} />
            <Route path="appearances" element={<Diary />} />
            <Route path="zones" element={<Zones />} />
            <Route path="hotzones" element={<Hotzones />} />
            <Route path="corrections" element={<Corrections />} />
          </Route>
        </Routes>
      </BackendProvider>
    </BrowserRouter>
  );
}