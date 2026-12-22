import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage, type SecurityStatus } from "./security-store";
import { useUIStore } from "./ui-store";

export type SyncPhase =
  | "OFF"
  | "UP_TO_DATE"
  | "TO_PUBLISH"
  | "NEWER"
  | "CONFLICT"
  | "JOIN"
  | "PENDING"
  | "UPDATE_REQUIRED"
  | "ERROR";

export type SyncVersion = {
  id: string;
  deviceName: string;
  createdAt: string;
  documents: number;
  /** Changements depuis la dernière version commune. */
  changes: number | null;
};

export type SyncStatus = {
  state: SyncPhase;
  folder: string | null;
  icloudFolder: string | null;
  deviceName: string;
  lastSyncAt: string | null;
  error: string | null;
  incoming: SyncVersion[];
  localChanges: number | null;
  setAsideFolder: string | null;
};

export type LoadOutcome = { result: "LOADED" | "PASSWORD_REQUIRED"; secretsChanged: boolean };

/** Drapeau de session, sans donnée client : le toast après rechargement. */
export const SYNC_LOADED_NOTICE = "tracink:sync-loaded";

type SyncState = {
  status: SyncStatus | null;
  busy: boolean;
  /** Vrai quand l'app est affichée : une version reçue n'est plus chargée sans demander. */
  opened: boolean;
  open: () => void;
  /** À l'ouverture : version qui demande le mot de passe de l'autre Mac. */
  passwordFor: string | null;
  /** À l'ouverture : la version n'a pas pu être chargée. */
  openingError: string | null;
  /**
   * Au déverrouillage : charge seule une version plus récente quand rien n'a
   * changé ici, attend iCloud ou un choix, sinon laisse l'app s'ouvrir.
   */
  checkOnUnlock: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Envoie les changements, ou signale ce qu'il y a à charger. */
  run: () => Promise<SyncStatus | null>;
  setFolder: (folder: string | null) => Promise<void>;
  /** Recharge l'app si la version a été chargée ; sinon le mot de passe est demandé. */
  loadVersion: (id: string, password?: string) => Promise<LoadOutcome>;
  keepLocal: () => Promise<void>;
  join: (folder: string, password: string) => Promise<void>;
};

export const useSyncStore = create<SyncState>((set, get) => {
  // Un seul passage à la fois : les demandes simultanées partagent le même résultat.
  let running: Promise<SyncStatus | null> | null = null;
  let checking = false;

  async function busy<T>(work: () => Promise<T>): Promise<T> {
    set({ busy: true });
    try {
      return await work();
    } finally {
      set({ busy: false });
    }
  }

  return {
    status: null,
    busy: false,
    opened: false,
    open: () => set({ opened: true }),
    passwordFor: null,
    openingError: null,
    checkOnUnlock: async () => {
      if (checking) return;
      checking = true;
      set({ openingError: null });
      try {
        const status = await get().run();
        if (status?.state === "NEWER") {
          // App restée ouverte derrière le verrouillage : une saisie en cours passe
          // d'abord, le bandeau propose de charger.
          if (useUIStore.getState().unsavedChanges) return;
          const [version] = status.incoming;
          const outcome = await get().loadVersion(version.id);
          if (outcome.result === "PASSWORD_REQUIRED") set({ passwordFor: version.id });
          return;
        }
        const waits = status && ["PENDING", "CONFLICT", "JOIN"].includes(status.state);
        if (!waits) set({ opened: true });
      } catch (error) {
        set({ openingError: errorMessage(error) });
      } finally {
        checking = false;
      }
    },
    refresh: async () => {
      try {
        set({ status: await invoke<SyncStatus>("get_sync_status") });
      } catch {
        // Verrouillé entre-temps : l'état est relu au déverrouillage.
      }
    },
    run: () => {
      if (running) return running;
      if (get().busy) return Promise.resolve(get().status);
      running = busy(async () => {
        try {
          const status = await invoke<SyncStatus>("run_sync");
          set({ status });
          return status;
        } catch {
          // Verrouillé entre-temps : l'état est relu au déverrouillage.
          return null;
        }
      }).finally(() => {
        running = null;
      });
      return running;
    },
    setFolder: (folder) =>
      busy(async () => {
        set({ status: await invoke<SyncStatus>("set_sync_folder", { folder }) });
      }),
    loadVersion: (id, password) =>
      busy(async () => {
        const outcome = await invoke<LoadOutcome>("load_sync_version", {
          id,
          password: password ?? null,
        });
        if (outcome.result === "LOADED") {
          try {
            sessionStorage.setItem(SYNC_LOADED_NOTICE, outcome.secretsChanged ? "secrets" : "1");
          } catch {
            // Le rechargement affiche quand même les nouvelles données.
          }
          window.location.reload();
        }
        return outcome;
      }),
    keepLocal: () =>
      busy(async () => {
        set({ status: await invoke<SyncStatus>("keep_local_version") });
      }),
    join: (folder, password) =>
      busy(async () => {
        await invoke<SecurityStatus>("join_sync", { folder, password });
      }),
  };
});
