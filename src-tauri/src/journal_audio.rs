use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use crate::app_storage;
use crate::media_storage::{decode_bounded_base64, write_media_file, MAX_AUDIO_OBJECT_BYTES};

const JOURNAL_AUDIO_DIR: &str = "journal/audio";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedJournalVoiceAudio {
    pub path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalVoiceAudio {
    pub audio_base64: String,
    pub mime_type: String,
}

// @nimi-authority: rule.parentos.jour.r007
#[tauri::command]
pub fn read_journal_voice_audio(
    child_id: String,
    entry_id: String,
) -> Result<JournalVoiceAudio, String> {
    let conn = crate::sqlite::get_conn()?.lock()?;
    read_voice_audio_at(&resolve_audio_root()?, &conn, &child_id, &entry_id)
}

fn read_voice_audio_at(
    root: &Path,
    conn: &Connection,
    child_id: &str,
    entry_id: &str,
) -> Result<JournalVoiceAudio, String> {
    let child_id = sanitize_segment(child_id, "child_id")?;
    let voice_path: String = conn.query_row(
        "SELECT voicePath FROM journal_entries WHERE childId = ?1 AND entryId = ?2 AND voicePath IS NOT NULL",
        params![child_id, entry_id], |row| row.get(0),
    ).map_err(|error| format!("journal recording not found: {error}"))?;
    let root = root
        .canonicalize()
        .map_err(|error| format!("audio root unavailable: {error}"))?;
    let child_root = root.join(&child_id);
    let path = Path::new(&voice_path)
        .canonicalize()
        .map_err(|error| format!("recording unavailable: {error}"))?;
    if path.parent() != Some(child_root.as_path()) {
        return Err("recording is outside the child's audio storage".to_string());
    }
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    let mime_type = match extension.to_ascii_lowercase().as_str() {
        "webm" => "audio/webm",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "m4a" | "mp4" => "audio/mp4",
        "aac" => "audio/aac",
        "mp3" => "audio/mpeg",
        _ => return Err("unsupported journal audio format".to_string()),
    };
    let file = fs::File::open(&path).map_err(|error| format!("recording unreadable: {error}"))?;
    let mut bytes = Vec::new();
    file.take((MAX_AUDIO_OBJECT_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("recording read failed: {error}"))?;
    if bytes.is_empty() || bytes.len() > MAX_AUDIO_OBJECT_BYTES {
        return Err("recording is empty or exceeds the audio size limit".to_string());
    }
    Ok(JournalVoiceAudio {
        audio_base64: BASE64_STANDARD.encode(bytes),
        mime_type: mime_type.to_string(),
    })
}

fn resolve_audio_root() -> Result<PathBuf, String> {
    let root = app_storage::data_child_path(JOURNAL_AUDIO_DIR)?;
    fs::create_dir_all(&root).map_err(|error| {
        format!(
            "failed to create journal audio dir ({}): {error}",
            root.display()
        )
    })?;
    Ok(root)
}

fn sanitize_segment(value: &str, label: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("{label} must not be empty"));
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains(['/', '\\', ':']) {
        return Err(format!("{label} must not contain path separators"));
    }
    Ok(trimmed.to_string())
}

fn delete_child_dir_at(root: &Path, child_id: &str) -> Result<(), String> {
    let child_id = sanitize_segment(child_id, "child_id")?;
    let dir = root.join(child_id);
    match fs::remove_dir_all(&dir) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!(
            "failed to delete child journal audio dir ({}): {error}",
            dir.display()
        )),
    }
}

fn extension_for_mime_type(mime_type: &str) -> Result<&'static str, String> {
    match mime_type.trim().to_ascii_lowercase().as_str() {
        "audio/webm" | "audio/webm;codecs=opus" => Ok("webm"),
        "audio/ogg" | "audio/ogg;codecs=opus" => Ok("ogg"),
        "audio/wav" | "audio/wave" | "audio/x-wav" => Ok("wav"),
        "audio/mp4" | "audio/aac" | "audio/x-m4a" => Ok("m4a"),
        "audio/mpeg" => Ok("mp3"),
        unsupported => Err(format!(
            "unsupported journal voice mime type: {unsupported}"
        )),
    }
}

fn ensure_audio_path_is_owned(path: &Path) -> Result<(), String> {
    let root = resolve_audio_root()?;
    if path.exists() {
        let canonical_root = root
            .canonicalize()
            .map_err(|error| format!("failed to canonicalize journal audio root: {error}"))?;
        let canonical_path = path
            .canonicalize()
            .map_err(|error| format!("failed to canonicalize journal audio path: {error}"))?;
        if canonical_path.starts_with(&canonical_root) {
            return Ok(());
        }
    } else if path.starts_with(&root) {
        return Ok(());
    }
    Err(format!(
        "journal voice path is outside owned storage root: {}",
        path.display()
    ))
}

#[tauri::command]
pub fn save_journal_voice_audio(
    child_id: String,
    entry_id: String,
    mime_type: String,
    audio_base64: String,
) -> Result<SavedJournalVoiceAudio, String> {
    let child_id = sanitize_segment(&child_id, "child_id")?;
    let entry_id = sanitize_segment(&entry_id, "entry_id")?;
    let extension = extension_for_mime_type(&mime_type)?;
    let audio_bytes =
        decode_bounded_base64(&audio_base64, "journal voice", MAX_AUDIO_OBJECT_BYTES)?;

    let child_dir = resolve_audio_root()?.join(&child_id);
    fs::create_dir_all(&child_dir).map_err(|error| {
        format!(
            "failed to create child journal audio dir ({}): {error}",
            child_dir.display()
        )
    })?;

    let file_path = child_dir.join(format!("{entry_id}.{extension}"));
    write_media_file(
        &app_storage::data_root()?,
        &file_path,
        &audio_bytes,
        "journal voice audio",
        MAX_AUDIO_OBJECT_BYTES,
    )?;

    Ok(SavedJournalVoiceAudio {
        path: file_path.display().to_string(),
    })
}

#[tauri::command]
pub fn delete_journal_voice_audio(path: String) -> Result<(), String> {
    let candidate = PathBuf::from(path.trim());
    if !candidate.is_absolute() {
        return Err("journal voice delete path must be absolute".to_string());
    }
    ensure_audio_path_is_owned(&candidate)?;
    if !candidate.exists() {
        return Ok(());
    }
    fs::remove_file(&candidate).map_err(|error| {
        format!(
            "failed to delete journal voice audio ({}): {error}",
            candidate.display()
        )
    })
}

pub fn delete_child_dir(child_id: &str) -> Result<(), String> {
    let root = resolve_audio_root()?;
    delete_child_dir_at(&root, child_id)
}

#[cfg(test)]
mod tests {
    use super::{
        delete_child_dir_at, delete_journal_voice_audio, read_voice_audio_at,
        save_journal_voice_audio,
    };
    use base64::{engine::general_purpose::STANDARD, Engine};
    use rusqlite::{params, Connection};
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn reads_only_the_persisted_recordings_owned_by_the_requested_child() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().join("audio");
        fs::create_dir_all(root.join("child-A")).unwrap();
        fs::create_dir_all(root.join("child-B")).unwrap();
        let audio = root.join("child-A/note.webm");
        fs::write(&audio, b"recorded audio bytes").unwrap();
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE journal_entries (entryId TEXT, childId TEXT, voicePath TEXT);",
        )
        .unwrap();
        conn.execute(
            "INSERT INTO journal_entries VALUES (?1, ?2, ?3)",
            params!["note", "child-A", audio.to_str().unwrap()],
        )
        .unwrap();
        let result = read_voice_audio_at(&root, &conn, "child-A", "note").unwrap();
        assert_eq!(result.mime_type, "audio/webm");
        assert_eq!(
            STANDARD.decode(result.audio_base64).unwrap(),
            b"recorded audio bytes"
        );
        assert!(read_voice_audio_at(&root, &conn, "child-B", "note").is_err());
        let outside = tmp.path().join("outside.webm");
        fs::write(&outside, b"outside").unwrap();
        conn.execute(
            "UPDATE journal_entries SET voicePath = ?1",
            [outside.to_str().unwrap()],
        )
        .unwrap();
        assert!(read_voice_audio_at(&root, &conn, "child-A", "note").is_err());
        let other_child = root.join("child-B/other.webm");
        fs::write(&other_child, b"other child").unwrap();
        conn.execute(
            "UPDATE journal_entries SET voicePath = ?1",
            [other_child.to_str().unwrap()],
        )
        .unwrap();
        assert!(read_voice_audio_at(&root, &conn, "child-A", "note").is_err());
        conn.execute(
            "UPDATE journal_entries SET voicePath = ?1",
            [audio.to_str().unwrap()],
        )
        .unwrap();
        fs::remove_file(&audio).unwrap();
        assert!(read_voice_audio_at(&root, &conn, "child-A", "note").is_err());
    }

    #[test]
    fn rejects_unsupported_mime_types() {
        let result = save_journal_voice_audio(
            "child-1".to_string(),
            "entry-1".to_string(),
            "audio/unknown".to_string(),
            "YQ==".to_string(),
        );
        assert!(result.is_err());
    }

    #[test]
    fn delete_requires_absolute_path() {
        let result = delete_journal_voice_audio("relative/file.webm".to_string());
        assert!(result.is_err());
    }

    #[test]
    fn delete_child_dir_purges_only_that_child() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("child-A")).unwrap();
        fs::create_dir_all(root.join("child-B")).unwrap();
        fs::write(root.join("child-A").join("entry-1.webm"), b"a").unwrap();
        fs::write(root.join("child-B").join("entry-2.webm"), b"b").unwrap();

        delete_child_dir_at(root, "child-A").expect("delete child A");

        assert!(!root.join("child-A").exists());
        assert!(root.join("child-B").join("entry-2.webm").exists());
        delete_child_dir_at(root, "child-A").expect("second delete is idempotent");
    }
}
