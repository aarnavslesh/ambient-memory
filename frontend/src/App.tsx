import { BrowserRouter, Routes, Route } from "react-router";
import { BackendProvider } from "@/ambient/use-backend";
import { Toaster } from "@/components/ui/sonner";
import { AppShell } from "@/components/AppShell";
import { Dashboard } from "@/pages/Dashboard";
import { Catalog } from "@/pages/Catalog";
import { Diary } from "@/pages/Diary";
import { Zones } from "@/pages/Zones";
import { Hotzones } from "@/pages/Hotzones";

export function App() {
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
            <Route index element={<Dashboard />} />
            <Route path="catalog" element={<Catalog />} />
            <Route path="appearances" element={<Diary />} />
            <Route path="zones" element={<Zones />} />
            <Route path="hotzones" element={<Hotzones />} />
          </Route>
        </Routes>
      </BackendProvider>
    </BrowserRouter>
  );
}
