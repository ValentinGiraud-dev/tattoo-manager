//! Synchronisation entre plusieurs Macs d'une même personne, par un dossier
//! partagé (iCloud Drive). Aucun serveur, aucun compte.
//!
//! `Tracink-synchro/` contient :
//! - `versions/<id>/` : `database.sqlite` (copie chiffrée), `vault.json`, `manifest.json` ;
//! - `fichiers/<empreinte>` : documents et photos déjà chiffrés, partagés entre versions.
//!
//! Principe : un Mac publie une version complète, l'autre la charge. Rien n'est
//! jamais fusionné. Chaque version connaît ses ancêtres :
//! - la version reçue descend de la nôtre et rien n'a changé ici : on la charge ;
//! - des changements existent des deux côtés : conflit, l'utilisatrice choisit, et
//!   ce qui n'est pas gardé va dans `versions-ecartees/` (sauvegarde ordinaire).
//!
//! iCloud livre les fichiers dans le désordre : une version n'est utilisable que
//! si tous ses fichiers sont là, avec la taille et l'empreinte annoncées.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use blake2::{Blake2b, Digest};
use chacha20poly1305::aead::rand_core::RngCore;
use chacha20poly1305::aead::OsRng;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::SqlitePool;
use zeroize::Zeroizing;

use crate::config::{self, AppPaths};
use crate::database::{self, Db, OpenError, Unlocked};
use crate::external_backup;
use crate::security::vault::{write_atomic, MasterKey, Vault, VaultError};
use crate::security::{biometry, files};
use crate::services::audit::{self, event};

pub const DIR_NAME: &str = "Tracink-synchro";
const FORMAT: u32 = 1;
const KEEP_VERSIONS: usize = 10;
const MAX_ANCESTORS: usize = 500;
/// Un fichier que plus aucune version ne cite est gardé au moins ce temps : une
/// version de l'autre Mac, pas encore arrivée, peut le citer.
const KEEP_ORPHANS: Duration = Duration::from_secs(30 * 24 * 3600);
/// Au-delà, un dossier de version sans manifeste est un reste, pas une arrivée.
const ARRIVAL_LIMIT: Duration = Duration::from_secs(24 * 3600);

/// Entrées du journal propres à un Mac : elles ne comptent pas comme un changement
/// à envoyer (activer Touch ID ici ne doit pas créer un conflit).
const LOCAL_EVENTS: [&str; 7] = [
    event::BACKUP_CREATED,
    event::BACKUP_FOLDER_CHANGED,
    event::TOUCH_ID_CHANGED,
    event::AUTO_LOCK_CHANGED,
    event::SYNC_FOLDER_CHANGED,
    event::SYNC_LOADED,
    event::SYNC_KEPT_LOCAL,
];

const NOT_CONFIGURED: &str = "La synchronisation n'est pas activée sur ce Mac.";
const VERSION_GONE: &str = "Cette version n'est plus disponible. Relance la synchronisation.";
const UPDATE_FIRST: &str =
    "Cette version vient d'une version plus récente de Tracink. Mets l'app à jour sur ce Mac.";
const NOT_ARRIVED: &str =
    "Cette version n'est pas encore entièrement arrivée d'iCloud. Attends un peu, puis réessaie.";
const DAMAGED: &str = "Cette version est abîmée ou incomplète : elle n'a pas été chargée.";

// ---------------------------------------------------------------------------
// Fichiers
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct FileRef {
    /// Chemin relatif : `documents/<séance>/<fichier>` ou `photos/…`.
    path: String,
    hash: String,
    size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    app: String,
    format: u32,
    app_version: String,
    id: String,
    /// Toujours plus grand que celui de ses ancêtres : ne dépend pas des horloges.
    generation: u64,
    ancestors: Vec<String>,
    device_id: String,
    device_name: String,
    created_at: String,
    migration: i64,
    fingerprint: String,
    /// Nombre d'écritures métier au journal, pour dire combien de changements séparent deux versions.
    entries: i64,
    database: FileRef,
    vault: FileRef,
    files: Vec<FileRef>,
}

/// Dernière version commune à ce Mac et au dossier partagé.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Base {
    id: String,
    generation: u64,
    ancestors: Vec<String>,
    fingerprint: String,
    vault_hash: String,
    entries: i64,
}

/// `sync.json`, propre à ce Mac. Absent : synchronisation arrêtée.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SyncState {
    folder: String,
    device_id: String,
    device_name: String,
    base: Option<Base>,
    last_sync_at: Option<String>,
    last_error: Option<String>,
}

fn state_path(paths: &AppPaths) -> PathBuf {
    paths.root.join("sync.json")
}

fn load_state(paths: &AppPaths) -> Result<Option<SyncState>, String> {
    let text = match fs::read_to_string(state_path(paths)) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(file_error(error)),
    };
    serde_json::from_str(&text).map(Some).map_err(|_| {
        "Les réglages de synchronisation sont illisibles. Arrête puis réactive la synchronisation."
            .to_string()
    })
}

fn save_state(paths: &AppPaths, state: &SyncState) -> Result<(), String> {
    let text = serde_json::to_string_pretty(state).map_err(|_| DAMAGED.to_string())?;
    write_atomic(&state_path(paths), text.as_bytes()).map_err(file_error)
}

/// Arrête la synchronisation sur ce Mac. Le dossier partagé n'est pas touché.
pub fn disconnect(paths: &AppPaths) -> Result<(), String> {
    match fs::remove_file(state_path(paths)) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(file_error(error)),
        _ => Ok(()),
    }
}

pub fn is_configured(paths: &AppPaths) -> bool {
    state_path(paths).exists()
}

fn file_error(error: io::Error) -> String {
    eprintln!("synchronisation : fichier ({})", error.kind());
    match error.kind() {
        io::ErrorKind::PermissionDenied => {
            "Tracink n'a pas le droit d'accéder au dossier de synchronisation.".to_string()
        }
        io::ErrorKind::StorageFull => "Il n'y a plus assez de place pour synchroniser.".to_string(),
        _ => "Le dossier de synchronisation n'a pas pu être lu ou écrit. Réessaie.".to_string(),
    }
}

fn database_error(error: impl std::fmt::Display) -> String {
    eprintln!("synchronisation : base ({error})");
    "La base n'a pas pu être lue pour la synchronisation.".to_string()
}

fn random_hex(bytes: usize) -> String {
    let mut buffer = vec![0_u8; bytes];
    OsRng.fill_bytes(&mut buffer);
    hex(&buffer)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn hash_file(path: &Path) -> io::Result<String> {
    let mut hasher = Blake2b::<blake2::digest::consts::U32>::new();
    io::copy(&mut fs::File::open(path)?, &mut hasher)?;
    Ok(hex(&hasher.finalize()))
}

fn file_ref(path: &Path, relative: &str) -> io::Result<FileRef> {
    Ok(FileRef {
        path: relative.to_string(),
        hash: hash_file(path)?,
        size: fs::metadata(path)?.len(),
    })
}

fn is_hex(text: &str, len: usize) -> bool {
    text.len() == len && text.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// `<génération sur 8 chiffres>-<16 caractères hexadécimaux>`.
fn valid_id(id: &str) -> bool {
    id.split_once('-').is_some_and(|(generation, random)| {
        generation.len() == 8
            && generation.bytes().all(|byte| byte.is_ascii_digit())
            && is_hex(random, 16)
    })
}

/// Le manifeste vient d'un dossier partagé : un chemin ne doit jamais en sortir.
fn valid_relative(path: &str) -> bool {
    let mut parts = Path::new(path).components();
    let rooted = matches!(parts.next(), Some(Component::Normal(first))
        if first == "documents" || first == "photos");
    let rest: Vec<_> = parts.collect();
    rooted && !rest.is_empty() && rest.iter().all(|part| matches!(part, Component::Normal(_)))
}

impl Manifest {
    fn is_valid(&self, id: &str) -> bool {
        self.app == "Tracink"
            && self.id == id
            && is_hex(&self.database.hash, 64)
            && is_hex(&self.vault.hash, 64)
            && self
                .files
                .iter()
                .all(|file| is_hex(&file.hash, 64) && valid_relative(&file.path))
    }

    fn too_new(&self) -> bool {
        self.format > FORMAT || self.migration > database::latest_known_migration()
    }
}

// ---------------------------------------------------------------------------
// iCloud
// ---------------------------------------------------------------------------

/// Contenu resté dans iCloud (« Optimiser le stockage ») : le lire bloquerait
/// jusqu'au téléchargement, ou échouerait hors ligne.
#[cfg(target_os = "macos")]
fn is_dataless(metadata: &fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    const SF_DATALESS: u32 = 0x4000_0000;
    metadata.st_flags() & SF_DATALESS != 0
}

#[cfg(not(target_os = "macos"))]
fn is_dataless(_metadata: &fs::Metadata) -> bool {
    false
}

/// Avant macOS 14, un fichier non téléchargé s'appelle `.<nom>.icloud`.
fn placeholder(path: &Path) -> Option<PathBuf> {
    let name = path.file_name()?.to_str()?;
    Some(path.with_file_name(format!(".{name}.icloud")))
}

static DOWNLOADS: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);

/// Demande à iCloud de télécharger un fichier, sans attendre.
fn request_download(path: &Path) {
    let path = path.to_path_buf();
    {
        let Ok(mut guard) = DOWNLOADS.lock() else {
            return;
        };
        if !guard.get_or_insert_with(HashSet::new).insert(path.clone()) {
            return;
        }
    }
    std::thread::spawn(move || {
        let asked = std::process::Command::new("/usr/bin/brctl")
            .arg("download")
            .arg(&path)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok_and(|status| status.success());
        if !asked {
            // Lire un octet déclenche aussi le téléchargement.
            if let Ok(mut file) = fs::File::open(&path) {
                let _ = io::Read::read(&mut file, &mut [0_u8; 1]);
            }
        }
        if let Ok(mut guard) = DOWNLOADS.lock() {
            if let Some(active) = guard.as_mut() {
                active.remove(&path);
            }
        }
    });
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Presence {
    Here,
    InCloud,
    Missing,
}

fn presence(path: &Path) -> Presence {
    match fs::metadata(path) {
        Ok(metadata) if is_dataless(&metadata) => Presence::InCloud,
        Ok(_) => Presence::Here,
        Err(_) if placeholder(path).is_some_and(|path| path.exists()) => Presence::InCloud,
        Err(_) => Presence::Missing,
    }
}

/// Vrai si le fichier est là en entier ; sinon son téléchargement est demandé.
fn ready(path: &Path, size: u64) -> bool {
    match presence(path) {
        Presence::Here => fs::metadata(path).is_ok_and(|metadata| metadata.len() == size),
        Presence::InCloud => {
            request_download(path);
            false
        }
        Presence::Missing => false,
    }
}

// ---------------------------------------------------------------------------
// Dossier partagé
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
struct Shared {
    versions: PathBuf,
    files: PathBuf,
}

/// Dossier à enregistrer : le parent si `Tracink-synchro` lui-même a été choisi.
fn normalize_folder(folder: &Path) -> PathBuf {
    match (folder.file_name(), folder.parent()) {
        (Some(name), Some(parent)) if name == DIR_NAME => parent.to_path_buf(),
        _ => folder.to_path_buf(),
    }
}

impl Shared {
    fn at(folder: &Path) -> Result<Self, String> {
        if !folder.is_dir() {
            return Err(
                "Le dossier de synchronisation est introuvable. iCloud Drive est-il activé sur ce Mac ?"
                    .to_string(),
            );
        }
        let root = folder.join(DIR_NAME);
        Ok(Self {
            versions: root.join("versions"),
            files: root.join("fichiers"),
        })
    }

    fn version_dir(&self, id: &str) -> PathBuf {
        self.versions.join(id)
    }

    fn scan(&self) -> Result<Remote, String> {
        let mut remote = Remote::default();
        if !self.versions.exists() {
            return Ok(remote);
        }
        for entry in fs::read_dir(&self.versions).map_err(file_error)? {
            let entry = entry.map_err(file_error)?;
            let id = entry.file_name().to_string_lossy().to_string();
            if !valid_id(&id) || !entry.path().is_dir() {
                continue;
            }
            let manifest = entry.path().join("manifest.json");
            match presence(&manifest) {
                Presence::Here => {
                    let parsed = fs::read_to_string(&manifest)
                        .ok()
                        .and_then(|text| serde_json::from_str::<Manifest>(&text).ok())
                        .filter(|manifest| manifest.is_valid(&id));
                    match parsed {
                        Some(manifest) => remote.versions.push(manifest),
                        None => remote.unreadable = true,
                    }
                }
                Presence::InCloud => {
                    request_download(&manifest);
                    remote.arriving = true;
                    remote.unreadable = true;
                }
                Presence::Missing => {
                    remote.unreadable = true;
                    let recent = entry
                        .metadata()
                        .and_then(|metadata| metadata.modified())
                        .is_ok_and(|time| time.elapsed().unwrap_or_default() < ARRIVAL_LIMIT);
                    remote.arriving |= recent;
                }
            }
        }
        remote
            .versions
            .sort_by(|a, b| (a.generation, &a.id).cmp(&(b.generation, &b.id)));
        Ok(remote)
    }

    /// Fichier du même chemin déjà sur ce Mac avec le même contenu : inutile de le
    /// redemander à iCloud.
    fn local_match(paths: &AppPaths, file: &FileRef) -> Option<PathBuf> {
        let path = paths.root.join(&file.path);
        let same = fs::metadata(&path).is_ok_and(|metadata| metadata.len() == file.size)
            && hash_file(&path).is_ok_and(|hash| hash == file.hash);
        same.then_some(path)
    }

    fn is_ready(&self, paths: &AppPaths, manifest: &Manifest) -> bool {
        let dir = self.version_dir(&manifest.id);
        // Tout est parcouru : chaque fichier manquant est demandé dès le premier passage.
        let mut complete = ready(&dir.join("database.sqlite"), manifest.database.size);
        complete &= ready(&dir.join("vault.json"), manifest.vault.size);
        for file in &manifest.files {
            complete &= ready(&self.files.join(&file.hash), file.size)
                || Self::local_match(paths, file).is_some();
        }
        complete
    }

    /// Copie une version dans `target` (même forme qu'une sauvegarde) et vérifie
    /// l'empreinte de chaque fichier.
    fn assemble(&self, paths: &AppPaths, manifest: &Manifest, target: &Path) -> Result<(), String> {
        if target.exists() {
            fs::remove_dir_all(target).map_err(file_error)?;
        }
        fs::create_dir_all(target).map_err(file_error)?;
        let dir = self.version_dir(&manifest.id);
        let copy = |source: &Path, destination: &Path, expected: &str| -> Result<(), String> {
            if let Some(parent) = destination.parent() {
                fs::create_dir_all(parent).map_err(file_error)?;
            }
            fs::copy(source, destination).map_err(file_error)?;
            if hash_file(destination).map_err(file_error)? != expected {
                return Err(DAMAGED.to_string());
            }
            Ok(())
        };
        copy(
            &dir.join("database.sqlite"),
            &target.join("database.sqlite"),
            &manifest.database.hash,
        )?;
        copy(
            &dir.join("vault.json"),
            &target.join("vault.json"),
            &manifest.vault.hash,
        )?;
        for file in &manifest.files {
            let source =
                Self::local_match(paths, file).unwrap_or_else(|| self.files.join(&file.hash));
            copy(&source, &target.join(&file.path), &file.hash)?;
        }
        Ok(())
    }

    fn store_file(&self, source: &Path, file: &FileRef) -> Result<(), String> {
        let target = self.files.join(&file.hash);
        let known = match presence(&target) {
            Presence::Here => {
                fs::metadata(&target).is_ok_and(|metadata| metadata.len() == file.size)
            }
            Presence::InCloud => true,
            Presence::Missing => false,
        };
        if known {
            return Ok(());
        }
        let partial = self.files.join(format!(".{}.partial", file.hash));
        fs::copy(source, &partial).map_err(file_error)?;
        // Sur macOS la copie garde la date d'origine : l'âge doit être celui du dépôt.
        fs::OpenOptions::new()
            .write(true)
            .open(&partial)
            .and_then(|copy| copy.set_modified(SystemTime::now()))
            .map_err(file_error)?;
        fs::rename(&partial, &target).map_err(file_error)
    }

    /// Ne garde que les dernières versions, jamais aux dépens d'une version non
    /// reprise par une autre, puis efface les fichiers que plus rien ne cite.
    fn prune(&self) -> Result<(), String> {
        let remote = self.scan()?;
        let heads: HashSet<String> = remote.heads().into_iter().map(|head| head.id).collect();
        let mut kept = remote.versions.clone();
        let mut excess = kept.len().saturating_sub(KEEP_VERSIONS);
        // Triées par génération : un ancêtre part toujours avant ses descendants.
        for version in &remote.versions {
            if excess == 0 {
                break;
            }
            if heads.contains(&version.id) {
                continue;
            }
            fs::remove_dir_all(self.version_dir(&version.id)).map_err(file_error)?;
            kept.retain(|other| other.id != version.id);
            excess -= 1;
        }
        if remote.unreadable {
            return Ok(());
        }
        let cited: HashSet<&str> = kept
            .iter()
            .flat_map(|version| version.files.iter().map(|file| file.hash.as_str()))
            .collect();
        for entry in fs::read_dir(&self.files).map_err(file_error)?.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let old = entry
                .metadata()
                .and_then(|metadata| metadata.modified())
                .is_ok_and(|time| time.elapsed().unwrap_or_default() > KEEP_ORPHANS);
            if is_hex(&name, 64) && old && !cited.contains(name.as_str()) {
                fs::remove_file(entry.path()).map_err(file_error)?;
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Default)]
struct Remote {
    versions: Vec<Manifest>,
    /// Une version est annoncée mais son manifeste n'est pas encore là.
    arriving: bool,
    /// Au moins une version n'a pas pu être lue : ne rien effacer sur cette base.
    unreadable: bool,
}

impl Remote {
    /// Versions qu'aucune autre ne reprend. Plusieurs : les Macs ont divergé.
    fn heads(&self) -> Vec<Manifest> {
        let replaced: HashSet<&str> = self
            .versions
            .iter()
            .flat_map(|version| version.ancestors.iter().map(String::as_str))
            .collect();
        self.versions
            .iter()
            .filter(|version| !replaced.contains(version.id.as_str()))
            .cloned()
            .collect()
    }

    /// Têtes que ce Mac n'a pas encore prises en compte.
    fn incoming(&self, base: Option<&Base>) -> Vec<Manifest> {
        self.heads()
            .into_iter()
            .filter(|head| {
                base.is_none_or(|base| head.id != base.id && !base.ancestors.contains(&head.id))
            })
            .collect()
    }
}

// ---------------------------------------------------------------------------
// Comparaison
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SyncPhase {
    Off,
    UpToDate,
    /// Changements ici, à envoyer.
    ToPublish,
    /// Version plus récente, à charger sans risque.
    Newer,
    /// Changements des deux côtés.
    Conflict,
    /// Première connexion : ce Mac et le dossier ont chacun des données.
    Join,
    /// Des fichiers sont encore en route depuis iCloud.
    Pending,
    /// L'autre Mac a une version plus récente de l'app.
    UpdateRequired,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Local {
    fingerprint: String,
    vault_hash: String,
    entries: i64,
}

async fn read_local(pool: &SqlitePool, vault: &Path) -> Result<Local, String> {
    Ok(Local {
        fingerprint: external_backup::fingerprint_ignoring(pool, &LOCAL_EVENTS)
            .await
            .map_err(database_error)?,
        vault_hash: hash_file(vault).map_err(file_error)?,
        entries: sqlx::query_scalar("SELECT count(*) FROM audit_log WHERE entity != 'app'")
            .fetch_one(pool)
            .await
            .map_err(database_error)?,
    })
}

impl Local {
    fn changed_since(&self, base: &Base) -> bool {
        self.fingerprint != base.fingerprint || self.vault_hash != base.vault_hash
    }
}

fn compare(
    local: &Local,
    base: Option<&Base>,
    remote: &Remote,
    incoming: &[Manifest],
    is_ready: impl Fn(&Manifest) -> bool,
) -> SyncPhase {
    if incoming.iter().any(Manifest::too_new) {
        return SyncPhase::UpdateRequired;
    }
    // Sans court-circuit : chaque fichier manquant doit être demandé.
    let missing = incoming.iter().filter(|version| !is_ready(version)).count();
    if missing > 0 || remote.arriving {
        return SyncPhase::Pending;
    }
    let Some(base) = base else {
        return if incoming.is_empty() {
            SyncPhase::ToPublish
        } else {
            SyncPhase::Join
        };
    };
    let changed = local.changed_since(base);
    match incoming {
        [] if changed || remote.versions.is_empty() => SyncPhase::ToPublish,
        [] => SyncPhase::UpToDate,
        [only] if !changed && only.ancestors.contains(&base.id) => SyncPhase::Newer,
        _ => SyncPhase::Conflict,
    }
}

struct Check {
    state: SyncState,
    shared: Shared,
    remote: Remote,
    local: Local,
    incoming: Vec<Manifest>,
    phase: SyncPhase,
}

async fn check(pool: &SqlitePool, paths: &AppPaths) -> Result<Check, String> {
    let mut state = load_state(paths)?.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let shared = Shared::at(Path::new(&state.folder))?;
    let remote = shared.scan()?;
    let local = read_local(pool, &paths.vault).await?;
    // Première connexion avec un contenu identique : rien à choisir.
    if state.base.is_none() {
        if let [only] = remote.heads().as_slice() {
            if only.fingerprint == local.fingerprint && only.vault.hash == local.vault_hash {
                state.base = Some(base_from(only, &local));
                save_state(paths, &state)?;
            }
        }
    }
    let incoming = remote.incoming(state.base.as_ref());
    let phase = compare(&local, state.base.as_ref(), &remote, &incoming, |version| {
        shared.is_ready(paths, version)
    });
    Ok(Check {
        state,
        shared,
        remote,
        local,
        incoming,
        phase,
    })
}

fn base_from(manifest: &Manifest, local: &Local) -> Base {
    Base {
        id: manifest.id.clone(),
        generation: manifest.generation,
        ancestors: manifest.ancestors.clone(),
        fingerprint: local.fingerprint.clone(),
        vault_hash: local.vault_hash.clone(),
        entries: local.entries,
    }
}

// ---------------------------------------------------------------------------
// Publier
// ---------------------------------------------------------------------------

fn now() -> String {
    chrono::Local::now().to_rfc3339()
}

/// Publie l'état de ce Mac. `replaces` : versions des autres Macs que celle-ci
/// remplace, en plus de la base commune (résolution d'un conflit).
async fn publish(
    pool: &SqlitePool,
    key: &MasterKey,
    paths: &AppPaths,
    app_version: &str,
    state: &mut SyncState,
    replaces: &[Manifest],
) -> Result<(), String> {
    let shared = Shared::at(Path::new(&state.folder))?;
    fs::create_dir_all(&shared.versions).map_err(file_error)?;
    fs::create_dir_all(&shared.files).map_err(file_error)?;

    let mut ancestors: Vec<String> = Vec::new();
    let mut generation = 0;
    if let Some(base) = &state.base {
        ancestors.push(base.id.clone());
        generation = base.generation;
    }
    for other in replaces {
        ancestors.push(other.id.clone());
        generation = generation.max(other.generation);
    }
    for list in state
        .base
        .iter()
        .map(|base| &base.ancestors)
        .chain(replaces.iter().map(|other| &other.ancestors))
    {
        ancestors.extend(list.iter().cloned());
    }
    // Les plus récents d'abord : l'identifiant commence par la génération.
    ancestors.sort_unstable_by(|a, b| b.cmp(a));
    ancestors.dedup();
    ancestors.truncate(MAX_ANCESTORS);
    let generation = generation + 1;
    let id = format!("{generation:08}-{}", random_hex(8));

    // La copie est préparée hors du dossier partagé : iCloud ne voit que du fini.
    let staging = paths.root.join("synchro-envoi");
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(file_error)?;
    }
    fs::create_dir_all(&staging).map_err(file_error)?;
    let partial = shared.versions.join(format!(".{id}.partial"));

    let result = async {
        let copy = staging.join("database.sqlite");
        let target = copy.to_str().ok_or_else(|| DAMAGED.to_string())?;
        sqlx::query("VACUUM INTO ?")
            .bind(target)
            .execute(pool)
            .await
            .map_err(database_error)?;
        database::inspect_encrypted(&copy, key)
            .await
            .map_err(database_error)?;
        fs::copy(&paths.vault, staging.join("vault.json")).map_err(file_error)?;

        // L'empreinte est celle de la copie, pas de la base ouverte : une écriture
        // faite pendant l'envoi reste ainsi vue comme un changement à envoyer.
        let copied = database::connect_encrypted(&copy, key, false)
            .await
            .map_err(database_error)?;
        let local = read_local(&copied, &staging.join("vault.json")).await;
        let migration = database::applied_migrations(&copied)
            .await
            .into_iter()
            .max()
            .unwrap_or(0);
        copied.close().await;
        let local = local?;

        let mut listed = Vec::new();
        for (name, dir) in [("documents", &paths.documents), ("photos", &paths.photos)] {
            for source in files::list_files(dir).map_err(file_error)? {
                if !files::is_encrypted_file(&source).map_err(file_error)? {
                    // Ne devrait pas arriver (tout est chiffré au déverrouillage).
                    files::encrypt_in_place(key, &source).map_err(file_error)?;
                }
                let relative = source
                    .strip_prefix(dir)
                    .ok()
                    .and_then(Path::to_str)
                    .ok_or_else(|| DAMAGED.to_string())?;
                let file = file_ref(&source, &format!("{name}/{relative}")).map_err(file_error)?;
                shared.store_file(&source, &file)?;
                listed.push(file);
            }
        }
        listed.sort_by(|a, b| a.path.cmp(&b.path));

        let manifest = Manifest {
            app: "Tracink".into(),
            format: FORMAT,
            app_version: app_version.into(),
            id: id.clone(),
            generation,
            ancestors,
            device_id: state.device_id.clone(),
            device_name: state.device_name.clone(),
            created_at: now(),
            migration,
            fingerprint: local.fingerprint.clone(),
            entries: local.entries,
            database: file_ref(&copy, "database.sqlite").map_err(file_error)?,
            vault: file_ref(&staging.join("vault.json"), "vault.json").map_err(file_error)?,
            files: listed,
        };
        let text = serde_json::to_string(&manifest).map_err(|_| DAMAGED.to_string())?;

        fs::create_dir_all(&partial).map_err(file_error)?;
        for name in ["database.sqlite", "vault.json"] {
            fs::copy(staging.join(name), partial.join(name)).map_err(file_error)?;
        }
        fs::write(partial.join("manifest.json"), text).map_err(file_error)?;
        fs::rename(&partial, shared.version_dir(&id)).map_err(file_error)?;
        Ok::<_, String>(base_from(&manifest, &local))
    }
    .await;

    let _ = fs::remove_dir_all(&staging);
    if result.is_err() {
        let _ = fs::remove_dir_all(&partial);
    }
    state.base = Some(result?);
    state.last_sync_at = Some(now());
    state.last_error = None;
    save_state(paths, state)?;
    // Le ménage peut attendre la prochaine fois : la version est déjà publiée.
    if let Err(error) = shared.prune() {
        eprintln!("synchronisation : ménage reporté ({error})");
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// État montré à l'écran
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionInfo {
    pub id: String,
    pub device_name: String,
    pub created_at: String,
    pub documents: usize,
    /// Changements depuis la dernière version commune. Absent à la première connexion.
    pub changes: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub state: SyncPhase,
    pub folder: Option<String>,
    /// iCloud Drive de ce Mac, s'il est activé.
    pub icloud_folder: Option<String>,
    pub device_name: String,
    pub last_sync_at: Option<String>,
    pub error: Option<String>,
    pub incoming: Vec<VersionInfo>,
    /// Changements faits sur ce Mac et pas encore envoyés.
    pub local_changes: Option<i64>,
    /// Versions non gardées lors d'un conflit, s'il y en a.
    pub set_aside_folder: Option<String>,
}

fn icloud_folder() -> Option<String> {
    let home = std::env::var_os("HOME")?;
    let path = Path::new(&home).join("Library/Mobile Documents/com~apple~CloudDocs");
    path.is_dir().then(|| path.display().to_string())
}

#[cfg(target_os = "macos")]
fn device_name() -> String {
    std::process::Command::new("/usr/sbin/scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "Mac".to_string())
}

#[cfg(not(target_os = "macos"))]
fn device_name() -> String {
    "Mac".to_string()
}

fn set_aside_root(paths: &AppPaths) -> PathBuf {
    paths.root.join("versions-ecartees")
}

fn status_of(paths: &AppPaths, state: Option<&SyncState>) -> SyncStatus {
    let aside = set_aside_root(paths);
    SyncStatus {
        state: SyncPhase::Off,
        folder: state.map(|state| state.folder.clone()),
        icloud_folder: icloud_folder(),
        device_name: state.map_or_else(device_name, |state| state.device_name.clone()),
        last_sync_at: state.and_then(|state| state.last_sync_at.clone()),
        error: state.and_then(|state| state.last_error.clone()),
        incoming: Vec::new(),
        local_changes: None,
        set_aside_folder: aside.is_dir().then(|| aside.display().to_string()),
    }
}

/// État affiché quand la synchronisation est arrêtée.
pub fn off_status(paths: &AppPaths) -> SyncStatus {
    status_of(paths, None)
}

fn describe(paths: &AppPaths, check: &Check) -> SyncStatus {
    let base = check.state.base.as_ref();
    SyncStatus {
        state: check.phase,
        incoming: check
            .incoming
            .iter()
            .map(|version| VersionInfo {
                id: version.id.clone(),
                device_name: version.device_name.clone(),
                created_at: version.created_at.clone(),
                documents: version.files.len(),
                changes: base.map(|base| (version.entries - base.entries).max(0)),
            })
            .collect(),
        local_changes: base
            .filter(|base| check.local.changed_since(base))
            .map(|base| (check.local.entries - base.entries).max(0)),
        ..status_of(paths, Some(&check.state))
    }
}

fn failure(paths: &AppPaths, message: String) -> SyncStatus {
    let state = load_state(paths).ok().flatten().map(|mut state| {
        state.last_error = Some(message.clone());
        let _ = save_state(paths, &state);
        state
    });
    SyncStatus {
        state: SyncPhase::Error,
        error: Some(message),
        ..status_of(paths, state.as_ref())
    }
}

/// Compare ce Mac au dossier partagé, sans rien écrire dans le dossier.
pub async fn status(pool: &SqlitePool, paths: &AppPaths) -> SyncStatus {
    if !is_configured(paths) {
        return off_status(paths);
    }
    match check(pool, paths).await {
        Ok(check) => describe(paths, &check),
        Err(message) => failure(paths, message),
    }
}

async fn try_run(
    pool: &SqlitePool,
    key: &MasterKey,
    paths: &AppPaths,
    app_version: &str,
) -> Result<SyncStatus, String> {
    let mut check = check(pool, paths).await?;
    match check.phase {
        SyncPhase::ToPublish => {
            publish(pool, key, paths, app_version, &mut check.state, &[]).await?;
            Ok(SyncStatus {
                state: SyncPhase::UpToDate,
                ..status_of(paths, Some(&check.state))
            })
        }
        phase => {
            if phase == SyncPhase::UpToDate {
                check.state.last_sync_at = Some(now());
            }
            check.state.last_error = None;
            save_state(paths, &check.state)?;
            Ok(describe(paths, &check))
        }
    }
}

/// Envoie les changements de ce Mac s'il n'y a rien de plus récent à charger.
pub async fn run(
    pool: &SqlitePool,
    key: &MasterKey,
    paths: &AppPaths,
    app_version: &str,
) -> SyncStatus {
    if !is_configured(paths) {
        return off_status(paths);
    }
    match try_run(pool, key, paths, app_version).await {
        Ok(status) => status,
        Err(message) => failure(paths, message),
    }
}

/// Active la synchronisation dans un dossier. Rien n'est remplacé : si le dossier
/// a déjà des données, l'état renvoyé demande de choisir (`Join`).
pub async fn connect(
    pool: &SqlitePool,
    key: &MasterKey,
    paths: &AppPaths,
    app_version: &str,
    folder: &Path,
) -> Result<SyncStatus, String> {
    let folder = normalize_folder(folder);
    check_folder(paths, &folder)?;
    save_state(paths, &new_state(&folder))?;
    audit::record_event_after(
        pool,
        event::SYNC_FOLDER_CHANGED,
        json!({ "folder": folder.display().to_string() }),
    )
    .await;
    Ok(run(pool, key, paths, app_version).await)
}

fn check_folder(paths: &AppPaths, folder: &Path) -> Result<(), String> {
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("Ce dossier est introuvable.".to_string());
    }
    if folder.starts_with(&paths.root) {
        return Err(
            "Choisis un dossier en dehors des données de Tracink, dans iCloud Drive.".to_string(),
        );
    }
    Ok(())
}

fn new_state(folder: &Path) -> SyncState {
    SyncState {
        folder: folder.display().to_string(),
        device_id: random_hex(8),
        device_name: device_name(),
        base: None,
        last_sync_at: None,
        last_error: None,
    }
}

// ---------------------------------------------------------------------------
// Charger
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LoadResult {
    Loaded,
    /// La clé des données a changé sur l'autre Mac : il faut son mot de passe.
    PasswordRequired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadOutcome {
    pub result: LoadResult,
    /// Le mot de passe ou la clé de secours a changé sur l'autre Mac.
    pub secrets_changed: bool,
}

async fn unlock_with(vault: &Path, password: Zeroizing<String>) -> Result<MasterKey, String> {
    let vault = Vault::load(vault).map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || vault.unlock_with_password(&password))
        .await
        .map_err(|_| "Opération interrompue.".to_string())?
        .map_err(|error| match error {
            VaultError::WrongSecret => {
                "Mot de passe incorrect. C'est celui utilisé sur l'autre Mac.".to_string()
            }
            other => other.to_string(),
        })
}

/// Clé qui ouvre la version reçue : la clé actuelle, sinon celle du mot de passe.
async fn key_for(
    staging: &Path,
    current: Option<&MasterKey>,
    password: Option<Zeroizing<String>>,
) -> Result<Option<MasterKey>, String> {
    let database = staging.join("database.sqlite");
    if let Some(current) = current {
        match database::inspect_encrypted(&database, current).await {
            Ok(_) => return Ok(Some(current.clone())),
            Err(OpenError::WrongKey) => {}
            Err(error) => return Err(database_error(error)),
        }
    }
    let Some(password) = password else {
        return Ok(None);
    };
    let key = unlock_with(&staging.join("vault.json"), password).await?;
    database::inspect_encrypted(&database, &key)
        .await
        .map_err(|_| DAMAGED.to_string())?;
    Ok(Some(key))
}

fn check_documents(staging: &Path, key: &MasterKey) -> Result<(), String> {
    for name in ["documents", "photos"] {
        for file in files::list_files(&staging.join(name)).map_err(file_error)? {
            files::decrypt_file(key, &file).map_err(|_| DAMAGED.to_string())?;
        }
    }
    Ok(())
}

/// Met de côté la version d'un autre Mac, sous la forme d'une sauvegarde ordinaire.
fn set_aside_remote(
    shared: &Shared,
    paths: &AppPaths,
    versions: &[Manifest],
) -> Result<(), String> {
    let folder = set_aside_root(paths);
    fs::create_dir_all(&folder).map_err(file_error)?;
    for version in versions {
        let staging = paths.root.join("synchro-ecartee");
        shared.assemble(paths, version, &staging)?;
        external_backup::store_assembled(
            &folder,
            &staging,
            version.app_version.clone(),
            version.created_at.clone(),
            version.fingerprint.clone(),
            version.migration,
        )
        .map_err(|error| error.to_string())?;
    }
    Ok(())
}

async fn set_aside_local(
    pool: &SqlitePool,
    key: &MasterKey,
    paths: &AppPaths,
    app_version: &str,
    local: &Local,
) -> Result<(), String> {
    let folder = set_aside_root(paths);
    fs::create_dir_all(&folder).map_err(file_error)?;
    external_backup::create(
        pool,
        key,
        paths,
        &folder,
        app_version,
        local.fingerprint.clone(),
    )
    .await
    .map(|_| ())
    .map_err(|error| error.to_string())
}

/// Remplace les données de ce Mac par la version `id` d'un autre Mac.
///
/// Sans changement ici, le remplacement est direct. Sinon les données de ce Mac
/// (et les autres versions en conflit) sont d'abord mises de côté.
pub async fn load(
    db: &Db,
    paths: &AppPaths,
    app_version: &str,
    id: &str,
    password: Option<Zeroizing<String>>,
) -> Result<LoadOutcome, String> {
    let (pool, key) = (db.pool()?, db.key()?);
    let check = check(&pool, paths).await?;
    let target = check
        .incoming
        .iter()
        .find(|version| version.id == id)
        .cloned()
        .ok_or_else(|| VERSION_GONE.to_string())?;
    match check.phase {
        SyncPhase::UpdateRequired => return Err(UPDATE_FIRST.to_string()),
        SyncPhase::Pending => return Err(NOT_ARRIVED.to_string()),
        _ => {}
    }

    let staging = paths.root.join("synchro-reception");
    let result = load_checked(
        db,
        paths,
        app_version,
        check,
        &target,
        (&pool, &key),
        password,
        &staging,
    )
    .await;
    let _ = fs::remove_dir_all(&staging);
    result
}

#[allow(clippy::too_many_arguments)]
async fn load_checked(
    db: &Db,
    paths: &AppPaths,
    app_version: &str,
    check: Check,
    target: &Manifest,
    (pool, key): (&SqlitePool, &MasterKey),
    password: Option<Zeroizing<String>>,
    staging: &Path,
) -> Result<LoadOutcome, String> {
    let secrets_changed = target.vault.hash != check.local.vault_hash;
    check.shared.assemble(paths, target, staging)?;
    let Some(new_key) = key_for(staging, Some(key), password).await? else {
        return Ok(LoadOutcome {
            result: LoadResult::PasswordRequired,
            secrets_changed: true,
        });
    };
    check_documents(staging, &new_key)?;

    let conflict = check.phase != SyncPhase::Newer;
    if conflict {
        set_aside_local(pool, key, paths, app_version, &check.local).await?;
        let others: Vec<Manifest> = check
            .incoming
            .iter()
            .filter(|version| version.id != target.id)
            .cloned()
            .collect();
        set_aside_remote(&check.shared, paths, &others)?;
    }

    // À partir d'ici la base est fermée : une écriture est refusée, pas perdue.
    if let Some(unlocked) = db.take() {
        unlocked.pool.close().await;
    }
    let result = swap(
        db,
        paths,
        app_version,
        &check,
        target,
        key,
        new_key,
        staging,
    )
    .await;
    if !db.is_unlocked() {
        // Échec après remise en place : l'app retrouve ses données d'avant.
        if let Ok(pool) = database::connect_encrypted(&paths.database, key, false).await {
            db.set(Unlocked {
                pool,
                key: key.clone(),
            });
        }
    }
    result.map(|()| LoadOutcome {
        result: LoadResult::Loaded,
        secrets_changed,
    })
}

#[allow(clippy::too_many_arguments)]
async fn swap(
    db: &Db,
    paths: &AppPaths,
    app_version: &str,
    check: &Check,
    target: &Manifest,
    old_key: &MasterKey,
    new_key: MasterKey,
    staging: &Path,
) -> Result<(), String> {
    // Une écriture a pu passer entre la comparaison et la fermeture.
    let pool = database::connect_encrypted(&paths.database, old_key, false)
        .await
        .map_err(database_error)?;
    let latest = read_local(&pool, &paths.vault).await;
    pool.close().await;
    if latest? != check.local {
        return Err("Des données viennent de changer sur ce Mac. Réessaie.".to_string());
    }

    config::clear_opened(paths);
    let aside = external_backup::replace_data_from(paths, staging, "avant-synchro")
        .map_err(|error| error.to_string())?;
    let mut state = check.state.clone();
    let pool = match install(paths, app_version, &new_key, target, &mut state).await {
        Ok(pool) => pool,
        Err(message) => {
            external_backup::put_back(paths, &aside);
            let _ = fs::remove_dir_all(&aside);
            return Err(message);
        }
    };
    audit::record_event_after(
        &pool,
        event::SYNC_LOADED,
        json!({ "device": target.device_name, "conflict": check.phase != SyncPhase::Newer }),
    )
    .await;

    if new_key.as_bytes() != old_key.as_bytes() {
        let touch_id = config::load_settings(paths)
            .map(|settings| settings.security.touch_id)
            .unwrap_or(false);
        if touch_id && biometry::store_key(&new_key).is_err() {
            let _ = config::modify_settings(paths, |settings| settings.security.touch_id = false);
        }
    }

    // Les autres têtes sont écartées pour de bon : une version les remplace toutes,
    // sinon l'autre Mac verrait encore le conflit.
    let others: Vec<Manifest> = check
        .remote
        .heads()
        .into_iter()
        .filter(|head| head.id != target.id)
        .collect();
    if !others.is_empty() {
        if let Err(message) =
            publish(&pool, &new_key, paths, app_version, &mut state, &others).await
        {
            // Les données sont chargées : le conflit réapparaîtra, sans perte.
            eprintln!("synchronisation : résolution non publiée ({message})");
        }
    }
    db.set(Unlocked { pool, key: new_key });
    // Contenu déjà dans le dossier partagé, ou dans `versions-ecartees/`.
    let _ = fs::remove_dir_all(&aside);
    Ok(())
}

/// Ouvre les données qui viennent d'être posées et note la nouvelle base commune.
async fn install(
    paths: &AppPaths,
    app_version: &str,
    key: &MasterKey,
    target: &Manifest,
    state: &mut SyncState,
) -> Result<SqlitePool, String> {
    let pool = database::open(paths, key, app_version)
        .await
        .map_err(|error| error.to_string())?;
    let local = match read_local(&pool, &paths.vault).await {
        Ok(local) => local,
        Err(message) => {
            pool.close().await;
            return Err(message);
        }
    };
    state.base = Some(base_from(target, &local));
    state.last_sync_at = Some(now());
    state.last_error = None;
    if let Err(message) = save_state(paths, state) {
        pool.close().await;
        return Err(message);
    }
    Ok(pool)
}

/// Conflit : garde les données de ce Mac. Celles des autres sont mises de côté,
/// puis remplacées dans le dossier partagé.
pub async fn keep_local(
    pool: &SqlitePool,
    key: &MasterKey,
    paths: &AppPaths,
    app_version: &str,
) -> Result<SyncStatus, String> {
    let mut check = check(pool, paths).await?;
    match check.phase {
        SyncPhase::Conflict | SyncPhase::Join => {}
        SyncPhase::UpdateRequired => return Err(UPDATE_FIRST.to_string()),
        SyncPhase::Pending => return Err(NOT_ARRIVED.to_string()),
        _ => return Ok(describe(paths, &check)),
    }
    set_aside_remote(&check.shared, paths, &check.incoming)?;
    audit::record_event_after(
        pool,
        event::SYNC_KEPT_LOCAL,
        json!({ "replaced": check.incoming.len() }),
    )
    .await;
    let incoming = check.incoming.clone();
    publish(pool, key, paths, app_version, &mut check.state, &incoming).await?;
    Ok(status(pool, paths).await)
}

/// Mac neuf : récupère les données du dossier partagé avec le mot de passe de l'autre Mac.
pub async fn join(
    db: &Db,
    paths: &AppPaths,
    app_version: &str,
    folder: &Path,
    password: Zeroizing<String>,
) -> Result<(), String> {
    if paths.vault.exists() || paths.database.exists() {
        return Err(
            "Ce Mac a déjà des données Tracink. Active la synchronisation dans Paramètres."
                .to_string(),
        );
    }
    let folder = normalize_folder(folder);
    check_folder(paths, &folder)?;
    let shared = Shared::at(&folder)?;
    let remote = shared.scan()?;
    let heads = remote.heads();
    let target = match heads.as_slice() {
        [] if remote.arriving => return Err(NOT_ARRIVED.to_string()),
        [] => {
            return Err(
                "Aucune donnée Tracink dans ce dossier. Active d'abord la synchronisation sur l'autre Mac, puis laisse iCloud finir l'envoi."
                    .to_string(),
            )
        }
        [only] => only,
        _ => {
            return Err(
                "Un conflit est en attente. Règle-le d'abord sur l'autre Mac.".to_string(),
            )
        }
    };
    if target.too_new() {
        return Err(UPDATE_FIRST.to_string());
    }
    if remote.arriving || !shared.is_ready(paths, target) {
        return Err(NOT_ARRIVED.to_string());
    }

    let staging = paths.root.join("synchro-reception");
    let result = async {
        shared.assemble(paths, target, &staging)?;
        let key = key_for(&staging, None, Some(password))
            .await?
            .ok_or_else(|| DAMAGED.to_string())?;
        check_documents(&staging, &key)?;
        let aside = external_backup::replace_data_from(paths, &staging, "avant-synchro")
            .map_err(|error| error.to_string())?;
        let mut state = new_state(&folder);
        let opened = install(paths, app_version, &key, target, &mut state).await;
        if opened.is_err() {
            external_backup::put_back(paths, &aside);
            let _ = disconnect(paths);
        }
        let _ = fs::remove_dir_all(&aside);
        let pool = opened?;
        audit::record_event_after(
            &pool,
            event::SYNC_LOADED,
            json!({ "device": target.device_name, "conflict": false }),
        )
        .await;
        db.set(Unlocked { pool, key });
        Ok(())
    }
    .await;
    let _ = fs::remove_dir_all(&staging);
    result
}

// ---------------------------------------------------------------------------
// Mise à jour de l'app
// ---------------------------------------------------------------------------

/// Avant l'ouverture : vrai si une migration va modifier une base identique à la
/// dernière version commune. Sans cela, deux Macs mis à jour chacun de leur côté
/// verraient un conflit alors que personne n'a rien saisi.
pub async fn unchanged_before_migration(paths: &AppPaths, key: &MasterKey) -> bool {
    let Ok(Some(SyncState {
        base: Some(base), ..
    })) = load_state(paths)
    else {
        return false;
    };
    let Ok(pool) = database::connect_encrypted(&paths.database, key, false).await else {
        return false;
    };
    let unchanged = database::has_pending_migrations(&pool).await
        && read_local(&pool, &paths.vault)
            .await
            .is_ok_and(|local| !local.changed_since(&base));
    pool.close().await;
    unchanged
}

/// Après la migration : l'état migré devient la référence, sans rien envoyer.
pub async fn accept_migration(pool: &SqlitePool, paths: &AppPaths) {
    let Ok(Some(mut state)) = load_state(paths) else {
        return;
    };
    let Ok(local) = read_local(pool, &paths.vault).await else {
        return;
    };
    if let Some(base) = &mut state.base {
        base.fingerprint = local.fingerprint;
        base.vault_hash = local.vault_hash;
        base.entries = local.entries;
        let _ = save_state(paths, &state);
    }
}

#[cfg(test)]
mod tests;
