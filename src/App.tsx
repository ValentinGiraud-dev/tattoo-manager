import { Fragment, useEffect } from "react";
import { AppShell } from "./components/app-shell";
import { ConfirmProvider } from "./components/confirm-dialog";
import { Toaster } from "./components/toaster";
import { UpdateNotice } from "./components/update-notice";
import ClientsPage from "./features/clients/clients-page";
import DashboardPage from "./features/dashboard/dashboard-page";
import PlanningPage from "./features/planning/planning-page";
import ProductsPage from "./features/products/products-page";
import ReportsPage from "./features/reports/reports-page";
import JournalPage from "./features/journal/journal-page";
import { SyncNotice } from "./features/sync/sync-notice";
import SessionsPage from "./features/sessions/sessions-page";
import SettingsPage from "./features/settings/settings-page";
import { DATA_RESET_NOTICE } from "./stores/security-store";
import { SYNC_LOADED_NOTICE } from "./stores/sync-store";
import { useSettingsStore } from "./stores/settings-store";
import { toast } from "./stores/toast-store";
import { useUIStore } from "./stores/ui-store";

function App() {
  const { error, load } = useSettingsStore();
  const page = useUIStore((state) => state.page);
  // Un clic dans le menu remonte l'écran : il repart de sa liste.
  const visit = useUIStore((state) => state.visit);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DATA_RESET_NOTICE) !== "1") return;
      sessionStorage.removeItem(DATA_RESET_NOTICE);
    } catch {
      return;
    }
    toast.success("Données réinitialisées");
  }, []);

  useEffect(() => {
    try {
      const notice = sessionStorage.getItem(SYNC_LOADED_NOTICE);
      if (!notice) return;
      sessionStorage.removeItem(SYNC_LOADED_NOTICE);
      toast.success("Données de l’autre Mac chargées");
      if (notice === "secrets") {
        toast.info("Le mot de passe ou la clé de secours a changé sur l’autre Mac");
      }
    } catch {
      // Pas de message : les données sont chargées quand même.
    }
  }, []);

  // Fournisseur propre à l'app : ses dialogues restent masqués avec elle quand l'app est verrouillée.
  return (
    <ConfirmProvider>
      <AppShell>
        <UpdateNotice />
        <SyncNotice />
        {error && (
          <div className="border-b border-line bg-surface px-8 py-3 text-[13px] text-danger">
            {error}
          </div>
        )}
        <Fragment key={`${page}-${visit}`}>
          {page === "dashboard" && <DashboardPage />}
          {page === "planning" && <PlanningPage />}
          {page === "clients" && <ClientsPage />}
          {page === "sessions" && <SessionsPage />}
          {page === "products" && <ProductsPage />}
          {page === "reports" && <ReportsPage />}
          {page === "journal" && <JournalPage />}
          {page === "settings" && <SettingsPage />}
        </Fragment>
      </AppShell>
      <Toaster />
    </ConfirmProvider>
  );
}

export default App;
