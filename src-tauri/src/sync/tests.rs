//! Deux Macs (deux dossiers de données) et un dossier partagé : rien ne se perd,
//! rien ne se remplace sans que ce soit sûr ou choisi.

use super::*;
use crate::security::vault::KdfParams;

const PASSWORD: &str = "atelier secret";
const VERSION: &str = "test";

struct TempDir(PathBuf);

impl TempDir {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("tracink-sync-{name}-{}", random_hex(8)));
        fs::create_dir_all(dir.join("icloud")).unwrap();
        Self(dir)
    }

    fn icloud(&self) -> PathBuf {
        self.0.join("icloud")
    }

    fn shared(&self) -> Shared {
        Shared::at(&self.icloud()).unwrap()
    }

    fn empty_mac(&self, name: &str) -> Mac {
        let paths = AppPaths::under(self.0.join(name), self.0.join(format!("{name}-ouverts")));
        for dir in [&paths.root, &paths.documents, &paths.photos, &paths.backups] {
            fs::create_dir_all(dir).unwrap();
        }
        Mac {
            paths,
            db: Db::default(),
        }
    }

    /// Mac avec un coffre et une base vide.
    async fn new_mac(&self, name: &str) -> Mac {
        let mac = self.empty_mac(name);
        let (vault, key, _) = Vault::create(PASSWORD, KdfParams::FAST).unwrap();
        vault.save(&mac.paths.vault).unwrap();
        mac.open(key).await;
        mac
    }

    /// Un premier Mac synchronisé, et un second qui a récupéré ses données.
    async fn pair(&self) -> (Mac, Mac) {
        let a = self.new_mac("a").await;
        a.add_client("c0", "Alice").await;
        let status = a.connect(self).await;
        assert_eq!(status.state, SyncPhase::UpToDate);
        let b = self.empty_mac("b");
        join(
            &b.db,
            &b.paths,
            VERSION,
            &self.icloud(),
            Zeroizing::new(PASSWORD.into()),
        )
        .await
        .unwrap();
        (a, b)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

struct Mac {
    paths: AppPaths,
    db: Db,
}

impl Mac {
    async fn open(&self, key: MasterKey) {
        let pool = database::open(&self.paths, &key, VERSION).await.unwrap();
        self.db.set(Unlocked { pool, key });
    }

    async fn connect(&self, dir: &TempDir) -> SyncStatus {
        connect(
            &self.db.pool().unwrap(),
            &self.db.key().unwrap(),
            &self.paths,
            VERSION,
            &dir.icloud(),
        )
        .await
        .unwrap()
    }

    async fn run(&self) -> SyncStatus {
        run(
            &self.db.pool().unwrap(),
            &self.db.key().unwrap(),
            &self.paths,
            VERSION,
        )
        .await
    }

    async fn load(&self, id: &str) -> Result<LoadOutcome, String> {
        load(&self.db, &self.paths, VERSION, id, None).await
    }

    async fn keep_local(&self) -> SyncStatus {
        keep_local(
            &self.db.pool().unwrap(),
            &self.db.key().unwrap(),
            &self.paths,
            VERSION,
        )
        .await
        .unwrap()
    }

    async fn add_client(&self, id: &str, name: &str) {
        sqlx::query(
            "INSERT INTO clients (id, first_name, last_name, created_at, updated_at)
             VALUES (?, ?, 'Test', '2026-01-01', '2026-01-01')",
        )
        .bind(id)
        .bind(name)
        .execute(&self.db.pool().unwrap())
        .await
        .unwrap();
    }

    async fn clients(&self) -> Vec<String> {
        sqlx::query_scalar("SELECT first_name FROM clients ORDER BY id")
            .fetch_all(&self.db.pool().unwrap())
            .await
            .unwrap()
    }

    fn add_document(&self, name: &str, content: &[u8]) {
        let dir = self.paths.documents.join("s1");
        fs::create_dir_all(&dir).unwrap();
        let sealed = files::encrypt_bytes(&self.db.key().unwrap(), content).unwrap();
        fs::write(dir.join(name), sealed).unwrap();
    }

    fn read_document(&self, name: &str) -> Vec<u8> {
        files::decrypt_file(
            &self.db.key().unwrap(),
            &self.paths.documents.join("s1").join(name),
        )
        .unwrap()
    }

    /// Noms des clientes de chaque version écartée.
    async fn set_aside(&self) -> Vec<Vec<String>> {
        let folder = set_aside_root(&self.paths);
        if !folder.exists() {
            return Vec::new();
        }
        let mut found = Vec::new();
        for entry in external_backup::list(&folder).unwrap() {
            assert!(entry.readable);
            // Elle se restaure comme une sauvegarde ordinaire.
            let verified = external_backup::verify(
                &folder,
                &entry.name,
                external_backup::Secret::Password(PASSWORD),
            )
            .await
            .unwrap();
            let path = folder
                .join(external_backup::DIR_NAME)
                .join(&entry.name)
                .join("database.sqlite");
            let pool = database::connect_encrypted(&path, &verified.key, false)
                .await
                .unwrap();
            found.push(
                sqlx::query_scalar("SELECT first_name FROM clients ORDER BY id")
                    .fetch_all(&pool)
                    .await
                    .unwrap(),
            );
            pool.close().await;
        }
        found.sort();
        found
    }
}

fn edit_manifest(dir: &TempDir, id: &str, change: impl FnOnce(&mut Manifest)) {
    let path = dir.shared().version_dir(id).join("manifest.json");
    let mut manifest: Manifest = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    change(&mut manifest);
    fs::write(&path, serde_json::to_string(&manifest).unwrap()).unwrap();
}

#[tokio::test]
async fn a_new_mac_receives_everything() {
    let dir = TempDir::new("join");
    let a = dir.new_mac("a").await;
    a.add_client("c0", "Alice").await;
    a.add_document("scan.pdf", b"consentement");
    a.connect(&dir).await;

    let b = dir.empty_mac("b");
    let wrong = join(
        &b.db,
        &b.paths,
        VERSION,
        &dir.icloud(),
        Zeroizing::new("mauvais mot de passe".into()),
    )
    .await;
    assert!(wrong.unwrap_err().contains("incorrect"));
    assert!(
        !b.paths.vault.exists(),
        "un échec ne laisse rien derrière lui"
    );
    assert!(!is_configured(&b.paths));

    join(
        &b.db,
        &b.paths,
        VERSION,
        &dir.icloud(),
        Zeroizing::new(PASSWORD.into()),
    )
    .await
    .unwrap();
    assert_eq!(b.clients().await, ["Alice"]);
    assert_eq!(b.read_document("scan.pdf"), b"consentement");
    assert_eq!(b.run().await.state, SyncPhase::UpToDate);
}

#[tokio::test]
async fn joining_is_refused_when_the_mac_has_data() {
    let dir = TempDir::new("join-refused");
    let a = dir.new_mac("a").await;
    a.connect(&dir).await;
    let b = dir.new_mac("b").await;
    b.add_client("c9", "Zoé").await;
    let refused = join(
        &b.db,
        &b.paths,
        VERSION,
        &dir.icloud(),
        Zeroizing::new(PASSWORD.into()),
    )
    .await;
    assert!(refused.is_err());
    assert_eq!(b.clients().await, ["Zoé"]);
}

#[tokio::test]
async fn changes_travel_both_ways_without_conflict() {
    let dir = TempDir::new("alternate");
    let (a, b) = dir.pair().await;

    a.add_client("c1", "Bruno").await;
    a.add_document("a.pdf", b"un");
    assert_eq!(a.run().await.state, SyncPhase::UpToDate);
    let status = b.run().await;
    assert_eq!(status.state, SyncPhase::Newer);
    assert_eq!(status.incoming[0].changes, Some(1));
    let outcome = b.load(&status.incoming[0].id).await.unwrap();
    assert_eq!(outcome.result, LoadResult::Loaded);
    assert!(!outcome.secrets_changed);
    assert_eq!(b.clients().await, ["Alice", "Bruno"]);
    assert_eq!(b.read_document("a.pdf"), b"un");
    assert_eq!(b.run().await.state, SyncPhase::UpToDate);

    b.add_client("c2", "Chloé").await;
    assert_eq!(b.run().await.state, SyncPhase::UpToDate);
    let status = a.run().await;
    assert_eq!(status.state, SyncPhase::Newer);
    a.load(&status.incoming[0].id).await.unwrap();
    assert_eq!(a.clients().await, ["Alice", "Bruno", "Chloé"]);

    // Un chargement sans conflit ne laisse pas de copie des données remplacées.
    assert!(a.set_aside().await.is_empty());
    let leftovers = fs::read_dir(&a.paths.root)
        .unwrap()
        .flatten()
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            name.starts_with("avant-") || name.starts_with("synchro-")
        })
        .count();
    assert_eq!(leftovers, 0);
}

#[tokio::test]
async fn an_unchanged_mac_publishes_nothing() {
    let dir = TempDir::new("quiet");
    let (a, _b) = dir.pair().await;
    // Réglage propre à ce Mac : journalisé, mais pas envoyé.
    audit::record_event_after(
        &a.db.pool().unwrap(),
        event::TOUCH_ID_CHANGED,
        json!({ "enabled": true }),
    )
    .await;
    a.run().await;
    a.run().await;
    assert_eq!(dir.shared().scan().unwrap().versions.len(), 1);
}

#[tokio::test]
async fn unsent_changes_are_never_overwritten() {
    let dir = TempDir::new("conflict");
    let (a, b) = dir.pair().await;
    a.add_client("c1", "Bruno").await;
    a.run().await;
    b.add_client("c2", "Chloé").await;

    let status = b.run().await;
    assert_eq!(status.state, SyncPhase::Conflict);
    assert_eq!(status.local_changes, Some(1));
    // Rien n'est chargé ni envoyé tant que rien n'est choisi.
    assert_eq!(b.clients().await, ["Alice", "Chloé"]);
    assert_eq!(dir.shared().scan().unwrap().versions.len(), 2);

    // Garder la version reçue : celle de ce Mac est mise de côté.
    b.load(&status.incoming[0].id).await.unwrap();
    assert_eq!(b.clients().await, ["Alice", "Bruno"]);
    assert_eq!(b.set_aside().await, [["Alice", "Chloé"]]);
    assert_eq!(b.run().await.state, SyncPhase::UpToDate);
    assert_eq!(a.run().await.state, SyncPhase::UpToDate);
}

#[tokio::test]
async fn keeping_this_mac_sets_the_other_version_aside() {
    let dir = TempDir::new("keep");
    let (a, b) = dir.pair().await;
    a.add_client("c1", "Bruno").await;
    a.run().await;
    b.add_client("c2", "Chloé").await;
    assert_eq!(b.run().await.state, SyncPhase::Conflict);

    assert_eq!(b.keep_local().await.state, SyncPhase::UpToDate);
    assert_eq!(b.clients().await, ["Alice", "Chloé"]);
    assert_eq!(b.set_aside().await, [["Alice", "Bruno"]]);

    // L'autre Mac reçoit le choix sans nouveau conflit.
    let status = a.run().await;
    assert_eq!(status.state, SyncPhase::Newer);
    a.load(&status.incoming[0].id).await.unwrap();
    assert_eq!(a.clients().await, ["Alice", "Chloé"]);
}

/// Les deux Macs ont envoyé avant qu'iCloud ne livre la version de l'autre.
#[tokio::test]
async fn versions_published_in_parallel_are_a_conflict_on_both_macs() {
    let dir = TempDir::new("parallel");
    let (a, b) = dir.pair().await;
    a.add_client("c1", "Bruno").await;
    a.run().await;
    let versions = dir.shared().versions.clone();
    let from_a = dir.shared().scan().unwrap().heads()[0].id.clone();
    let hidden = dir.0.join("en-route");
    fs::rename(versions.join(&from_a), &hidden).unwrap();
    b.add_client("c2", "Chloé").await;
    assert_eq!(b.run().await.state, SyncPhase::UpToDate);
    fs::rename(&hidden, versions.join(&from_a)).unwrap();

    assert_eq!(a.run().await.state, SyncPhase::Conflict);
    let status = b.run().await;
    assert_eq!(status.state, SyncPhase::Conflict);
    assert_eq!(status.incoming.len(), 1);
    b.load(&from_a).await.unwrap();
    assert_eq!(b.clients().await, ["Alice", "Bruno"]);
    assert_eq!(b.set_aside().await, [["Alice", "Chloé"]]);
    assert_eq!(b.run().await.state, SyncPhase::UpToDate);

    // La résolution est publiée : l'autre Mac la charge sans avoir à choisir.
    let status = a.run().await;
    assert_eq!(status.state, SyncPhase::Newer);
    a.load(&status.incoming[0].id).await.unwrap();
    assert_eq!(a.clients().await, ["Alice", "Bruno"]);
    assert_eq!(a.run().await.state, SyncPhase::UpToDate);
}

#[tokio::test]
async fn two_macs_with_their_own_data_must_choose() {
    let dir = TempDir::new("both-data");
    let a = dir.new_mac("a").await;
    a.add_client("c0", "Alice").await;
    a.connect(&dir).await;
    let b = dir.new_mac("b").await;
    b.add_client("c9", "Zoé").await;

    let status = b.connect(&dir).await;
    assert_eq!(status.state, SyncPhase::Join);
    let id = status.incoming[0].id.clone();
    // Autre clé maître : le mot de passe de l'autre Mac est demandé.
    assert_eq!(
        b.load(&id).await.unwrap().result,
        LoadResult::PasswordRequired
    );
    assert_eq!(b.clients().await, ["Zoé"]);
    load(
        &b.db,
        &b.paths,
        VERSION,
        &id,
        Some(Zeroizing::new(PASSWORD.into())),
    )
    .await
    .unwrap();
    assert_eq!(b.clients().await, ["Alice"]);
    assert_eq!(b.set_aside().await, [["Zoé"]]);
}

#[tokio::test]
async fn an_incomplete_version_waits() {
    let dir = TempDir::new("partial");
    let (a, b) = dir.pair().await;
    a.add_client("c1", "Bruno").await;
    a.add_document("a.pdf", b"un");
    a.run().await;
    let shared = dir.shared();
    let head = shared.scan().unwrap().heads()[0].clone();
    let hidden = dir.0.join("en-route");

    for missing in [
        shared.version_dir(&head.id).join("manifest.json"),
        shared.version_dir(&head.id).join("database.sqlite"),
        shared.files.join(&head.files[0].hash),
    ] {
        fs::rename(&missing, &hidden).unwrap();
        assert_eq!(b.run().await.state, SyncPhase::Pending);
        assert!(b.load(&head.id).await.is_err());
        assert_eq!(b.clients().await, ["Alice"]);
        fs::rename(&hidden, &missing).unwrap();
    }
    assert_eq!(b.run().await.state, SyncPhase::Newer);
}

#[tokio::test]
async fn a_damaged_version_is_refused_and_data_stay() {
    let dir = TempDir::new("damaged");
    let (a, b) = dir.pair().await;
    a.add_client("c1", "Bruno").await;
    a.run().await;
    let head = dir.shared().scan().unwrap().heads()[0].clone();
    let database = dir.shared().version_dir(&head.id).join("database.sqlite");
    let mut bytes = fs::read(&database).unwrap();
    let middle = bytes.len() / 2;
    bytes[middle] ^= 0xff;
    fs::write(&database, bytes).unwrap();

    assert_eq!(b.load(&head.id).await.unwrap_err(), DAMAGED);
    assert_eq!(b.clients().await, ["Alice"]);
    b.add_client("c5", "Emma").await;
}

/// La version est intègre mais l'app n'arrive pas à l'ouvrir après l'échange.
#[tokio::test]
async fn a_failed_opening_puts_the_data_back() {
    let dir = TempDir::new("rollback");
    let (a, b) = dir.pair().await;
    a.add_client("c1", "Bruno").await;
    sqlx::query("UPDATE _sqlx_migrations SET checksum = x'00' WHERE version = 1")
        .execute(&a.db.pool().unwrap())
        .await
        .unwrap();
    a.run().await;
    b.add_document("local.pdf", b"garde");
    let id = b.run().await.incoming[0].id.clone();

    assert!(b.load(&id).await.is_err());
    assert_eq!(b.clients().await, ["Alice"]);
    assert_eq!(b.read_document("local.pdf"), b"garde");
    assert_eq!(b.run().await.state, SyncPhase::Newer);
}

#[tokio::test]
async fn a_version_from_a_newer_app_is_refused() {
    let dir = TempDir::new("newer-app");
    let (a, b) = dir.pair().await;
    a.add_client("c1", "Bruno").await;
    a.run().await;
    let id = dir.shared().scan().unwrap().heads()[0].id.clone();
    edit_manifest(&dir, &id, |manifest| manifest.migration += 1);

    b.add_client("c2", "Chloé").await;
    assert_eq!(b.run().await.state, SyncPhase::UpdateRequired);
    assert_eq!(b.load(&id).await.unwrap_err(), UPDATE_FIRST);
    assert_eq!(dir.shared().scan().unwrap().versions.len(), 2);
}

#[tokio::test]
async fn a_new_password_travels_with_the_data() {
    let dir = TempDir::new("password");
    let (a, b) = dir.pair().await;
    let mut vault = Vault::load(&a.paths.vault).unwrap();
    vault
        .set_password(&a.db.key().unwrap(), "nouveau secret")
        .unwrap();
    vault.save(&a.paths.vault).unwrap();
    a.run().await;

    let status = b.run().await;
    assert_eq!(status.state, SyncPhase::Newer);
    let outcome = b.load(&status.incoming[0].id).await.unwrap();
    assert!(outcome.secrets_changed);
    let vault = Vault::load(&b.paths.vault).unwrap();
    assert!(vault.unlock_with_password("nouveau secret").is_ok());
    assert!(vault.unlock_with_password(PASSWORD).is_err());
}

#[tokio::test]
async fn a_rotated_key_asks_for_the_new_password() {
    let dir = TempDir::new("rotation");
    let (a, b) = dir.pair().await;
    a.add_document("a.pdf", b"un");
    a.add_client("c1", "Bruno").await;
    a.run().await;
    let id = b.run().await.incoming[0].id.clone();
    b.load(&id).await.unwrap();

    let old = a.db.key().unwrap();
    let new = MasterKey::generate();
    let (vault, _) = Vault::create_with_key("nouveau secret", KdfParams::FAST, &new).unwrap();
    a.db.take().unwrap().pool.close().await;
    crate::security::rotation::start(&a.paths, &old, &new, vault)
        .await
        .unwrap();
    let key = crate::security::rotation::resume(&a.paths, old)
        .await
        .unwrap();
    a.open(key).await;
    assert_eq!(a.run().await.state, SyncPhase::UpToDate);

    let id = b.run().await.incoming[0].id.clone();
    assert_eq!(
        b.load(&id).await.unwrap().result,
        LoadResult::PasswordRequired
    );
    let wrong = load(
        &b.db,
        &b.paths,
        VERSION,
        &id,
        Some(Zeroizing::new(PASSWORD.into())),
    )
    .await;
    assert!(wrong.is_err());
    load(
        &b.db,
        &b.paths,
        VERSION,
        &id,
        Some(Zeroizing::new("nouveau secret".into())),
    )
    .await
    .unwrap();
    assert_eq!(b.read_document("a.pdf"), b"un");
    assert_eq!(b.clients().await, ["Alice", "Bruno"]);
}

/// Chaque Mac met l'app à jour : la migration seule ne doit pas créer de conflit.
#[tokio::test]
async fn updating_the_app_on_both_macs_is_not_a_conflict() {
    let dir = TempDir::new("migration");
    let (a, _b) = dir.pair().await;
    let key = a.db.key().unwrap();
    let pool = a.db.pool().unwrap();
    // Base d'avant la dernière migration, telle que publiée par l'ancienne version.
    sqlx::query(
        "DELETE FROM _sqlx_migrations WHERE version = (SELECT max(version) FROM _sqlx_migrations)",
    )
    .execute(&pool)
    .await
    .unwrap();
    accept_migration(&pool, &a.paths).await;
    a.db.take().unwrap().pool.close().await;

    assert!(unchanged_before_migration(&a.paths, &key).await);
    let pool = database::connect_encrypted(&a.paths.database, &key, false)
        .await
        .unwrap();
    // Ce que la migration change (ici : sa ligne dans la table de suivi).
    sqlx::query(
        "INSERT INTO _sqlx_migrations
            (version, description, installed_on, success, checksum, execution_time)
         VALUES (?, 'x', '2026-01-01', 1, x'00', 1)",
    )
    .bind(database::latest_known_migration())
    .execute(&pool)
    .await
    .unwrap();
    accept_migration(&pool, &a.paths).await;
    a.db.set(Unlocked { pool, key });
    assert_eq!(a.run().await.state, SyncPhase::UpToDate);
    assert_eq!(dir.shared().scan().unwrap().versions.len(), 1);
}

#[tokio::test]
async fn old_versions_are_pruned_but_never_an_unresolved_one() {
    let dir = TempDir::new("prune");
    let (a, b) = dir.pair().await;
    // B envoie une version que A ne voit pas encore.
    b.add_client("z1", "Zoé").await;
    b.run().await;
    let shared = dir.shared();
    let from_b = shared.scan().unwrap().heads()[0].id.clone();
    let hidden = dir.0.join("en-route");
    fs::rename(shared.version_dir(&from_b), &hidden).unwrap();
    for index in 0..KEEP_VERSIONS + 3 {
        a.add_client(&format!("n{index:02}"), "Nina").await;
        assert_eq!(a.run().await.state, SyncPhase::UpToDate);
    }
    assert_eq!(shared.scan().unwrap().versions.len(), KEEP_VERSIONS);

    fs::rename(&hidden, shared.version_dir(&from_b)).unwrap();
    shared.prune().unwrap();
    let ids: Vec<String> = shared
        .scan()
        .unwrap()
        .versions
        .into_iter()
        .map(|version| version.id)
        .collect();
    assert!(ids.contains(&from_b));
    // B a des semaines de retard : sa base a été effacée du dossier, mais le lien
    // de parenté est connu, donc c'est bien un conflit et pas une perte.
    assert_eq!(b.run().await.state, SyncPhase::Conflict);
}

#[tokio::test]
async fn a_document_is_stored_once_and_orphans_wait() {
    let dir = TempDir::new("files");
    let (a, _b) = dir.pair().await;
    a.add_document("a.pdf", b"un");
    a.add_client("c1", "Bruno").await;
    a.run().await;
    a.add_client("c2", "Chloé").await;
    a.run().await;
    let shared = dir.shared();
    let count = || fs::read_dir(&shared.files).unwrap().count();
    assert_eq!(count(), 1);

    let orphan = |age: Duration| {
        let path = shared.files.join(random_hex(32));
        fs::write(&path, b"x").unwrap();
        fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(SystemTime::now() - age)
            .unwrap();
        path
    };
    let recent = orphan(Duration::from_secs(3600));
    let old = orphan(KEEP_ORPHANS + Duration::from_secs(3600));
    shared.prune().unwrap();
    assert!(recent.exists());
    assert!(!old.exists());
    assert_eq!(count(), 2);
}

#[tokio::test]
async fn resetting_a_mac_stops_its_sync_instead_of_emptying_the_other() {
    let dir = TempDir::new("reset");
    let (a, b) = dir.pair().await;
    let proof = serde_json::from_value(json!({
        "method": "password", "password": PASSWORD, "scope": "data"
    }))
    .unwrap();
    crate::security::reset::run(&a.db, &a.paths, proof)
        .await
        .unwrap();
    assert!(a.clients().await.is_empty());
    assert_eq!(a.run().await.state, SyncPhase::Off);
    assert_eq!(b.run().await.state, SyncPhase::UpToDate);
    assert_eq!(b.clients().await, ["Alice"]);
}

#[tokio::test]
async fn reconnecting_the_same_data_asks_nothing() {
    let dir = TempDir::new("reconnect");
    let (a, _b) = dir.pair().await;
    disconnect(&a.paths).unwrap();
    assert_eq!(a.connect(&dir).await.state, SyncPhase::UpToDate);
    assert_eq!(dir.shared().scan().unwrap().versions.len(), 1);
}

#[tokio::test]
async fn a_missing_folder_is_an_error_not_a_loss() {
    let dir = TempDir::new("missing");
    let (a, _b) = dir.pair().await;
    fs::rename(dir.icloud(), dir.0.join("ailleurs")).unwrap();
    a.add_client("c1", "Bruno").await;
    let status = a.run().await;
    assert_eq!(status.state, SyncPhase::Error);
    assert!(status.error.unwrap().contains("introuvable"));
    fs::rename(dir.0.join("ailleurs"), dir.icloud()).unwrap();
    let status = a.run().await;
    assert_eq!(status.state, SyncPhase::UpToDate);
    assert!(status.error.is_none());
}

#[tokio::test]
async fn nothing_readable_is_written_in_the_shared_folder() {
    let dir = TempDir::new("secret");
    let (a, _b) = dir.pair().await;
    a.add_client("c1", "Prénom-très-reconnaissable").await;
    a.add_document("a.pdf", b"contenu-reconnaissable");
    a.run().await;
    for file in files::list_files(&dir.icloud()).unwrap() {
        let bytes = fs::read(&file).unwrap();
        for needle in ["reconnaissable".as_bytes(), b"Alice"] {
            assert!(!bytes.windows(needle.len()).any(|window| window == needle));
        }
    }
}

#[test]
fn shared_paths_cannot_escape() {
    assert!(valid_relative("documents/s1/a.pdf"));
    assert!(valid_relative("photos/a.jpg"));
    for path in [
        "documents",
        "documents/../vault.json",
        "/etc/passwd",
        "../documents/a",
        "vault.json",
        "",
    ] {
        assert!(!valid_relative(path), "{path}");
    }
    assert!(valid_id("00000001-0123456789abcdef"));
    assert!(!valid_id("00000001-0123456789abcdef 2"));
    assert!(!valid_id(".00000001-0123456789abcdef.partial"));
    assert!(!valid_id("../../etc"));
}
